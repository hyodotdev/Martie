# Store rules

Durable facts about the five stores Martie ships to and the pipeline that feeds
them, learned from real releases. This file is the one place for them: the
release-update skill and the scripts link here instead of repeating them.
What happened in a given release (dates, review outcomes, what is still
pending) belongs in [`releases/<version>.md`](releases/), not here.

Add a fact only when a release or an official document proved it. Name the
error code or message where there is one, and keep account ids, build ids and
console links out (`bun run test:stores` checks this file).

## Version numbers

- One EAS remote Android versionCode serves Google Play, Amazon Fire OS and
  Meta Horizon for a release, and Vega uses it as the VPKG build number.
  `android-production` bumps it; the other workflows read it without bumping.
- Every store accepts a given code once, so a rehearsal or a resubmission
  consumes a code. Record every change in that version's release record, and
  never set the remote code back.
- The iOS build number is separate (EAS remote iOS build number).

## Release notes

- Each store caps the text (Google Play at 500 characters per language), so
  `release-notes/<version>.json` keeps every language at 500 or fewer.
- App Store metadata may not name other platforms (App Review Guideline
  2.3.10). Put a fix only some stores ship under the file's `stores` section,
  for example a Fire OS or Quest fix that the App Store and Play notes leave
  out.

## App Store

- What's New is per App Store version and locale (`en-US`, `ko`, `ja`). A new
  version starts with the previous version's text, so set it explicitly.
- Builds declare `ITSAppUsesNonExemptEncryption: false` (`app.config.ts`), so
  export compliance needs no answer per build.
- The app name, subtitle and keywords change only with a new version. Creating
  that version adds a second app info record in `PREPARE_FOR_SUBMISSION`; set
  the name and subtitle there, not on the live one.
- `app-store-submit.mjs --submit` creates a missing version and submits it in
  the same run. To change the listing, create the version first, edit it, then
  run the script.

## Google Play

- The publishing API reports a production release as `completed` while it is
  still in review. Only the public listing proves which version users get.
- A track holds one pending production release: sending a new one while a
  release is in review replaces it, and the review starts over for the new
  build. Wait until the public listing serves the previous version.

## Amazon Fire OS

- The App Submission API takes APKs only. It refuses to replace an app bundle
  that was uploaded in the console (`error_invalid_asset_id`); deleting that
  binary from the edit and uploading the APK works, and the device targeting
  has to be set again.
- Amazon takes each versionCode once (`error_apk_version_already_uploaded`).
- The APK must carry the app's public key (`AppstoreAuthenticationKey.pem`,
  "View public key" on the version page). Without it the Appstore SDK logs
  `DATA_AUTH_KEY_LOAD_FAILURE: CERT_NOT_FOUND` and the app cannot connect to
  the store, so nothing can be bought. The
  EAS production environment holds it as `AMAZON_APPSTORE_KEY_BASE64`, and
  `amazon-production` fails when the APK lacks it. Builds up to 2.9.1 shipped
  without it.
- Every write returns `412 Precondition Failed` while a version is in review,
  so ship the next Fire OS version only after the previous one is live.
- A rejected upcoming version stays open as "Pending Action", and the API
  cannot change it (reading its targeting fails). Fix it in the Developer
  Console, or delete it there so the next upload starts a new edit.
- The Vega OS release track shares the edit: the API lists the live Vega
  VPKG among the edit's binaries, and its targeting request returns 400.
  Leave that binary alone.
- A listing update needs `recentChanges`, and the edit does not validate until
  release notes are set. Committing the edit is the review submission.
- Martie targets Fire tablets only. A Fire OS binary cannot run on Vega OS
  devices: the console marks them "incompatible with this device due to
  different device OS".
- The content-policy review scans binaries for SDKs that its children's
  (COPPA) policy prohibits in apps directed at children. Class-name references
  inside ad mediation code (Tapjoy, Inneractive) are enough to fail it, even
  when the functionality review passes on every device.

## Ads

- `ads.config.js` picks the ad SDK per store (AdMob or LevelPlay) and holds
  every app id and ad unit id. A store's binary links only the SDKs its store
  uses, so a change ships with that store's next native build, not an update.
  Switching an existing local `android/` folder to another store needs
  `expo prebuild --clean`; CI builds start from a fresh checkout.
- Only Martie's own reward units (`ads.config.js`) can credit bulbs through
  `/admob/reward`: Google signs every publisher's callbacks with the same keys.
- Fire OS uses AdMob: LevelPlay's mediation code fails Amazon's COPPA review.
  Fire tablets have no Google Play services, so AdMob fills fewer requests
  there; a rewarded ad that does not fill falls back to a free recharge.
- Rewarded ads credit bulbs through server callbacks to Convex:
  `/levelplay/reward` and `/admob/reward` (AdMob server-side verification, set
  on each rewarded ad unit). Each runs in shadow mode, verifying and logging
  only, until `LEVELPLAY_S2S_MODE=grant` or `ADMOB_SSV_MODE=grant` is set.
- AdMob builds send `adProvider` with each recharge claim, so deploy Convex
  before an AdMob build or update reaches users.
- Vega and the web build have no ad SDK and grant a limited free recharge.

## Amazon Vega OS

- Vega shares the Fire OS listing but has its own release track, binary
  (VPKG) and review. A VPKG runs only on Vega OS Fire TV devices. Martie's
  Vega builds take the shared versionCode as build number, and Vega accepts
  each build number once.
- The App Submission API does not accept VPKGs; upload them in the Developer
  Console. Builds need Vega SDK 0.20 or newer.
- To fix a rejected Vega release, upload a new build number on that release's
  own page. Uploading under a new upcoming version instead fails with a
  "No binary found with encryptedBinaryId" error. Delete the rejected build's
  file on that page, then select the Vega Fire TV models for the new file; a
  new file starts with no devices selected.
- Check **Testing instructions** right before submitting. A draft made with
  "Add Upcoming Version" can hold Amazon's own "Certification completed
  successfully" instead of the review account, and the reviewer then cannot
  get past the sign-in code screen (2.9.1 was rejected for this). Copy the
  text from the Fire OS version page, where the first text field holds the
  release notes and the second one the testing instructions.
- Reload the page and check that the testing instructions are still there. A
  draft reopened from a rejected version can refuse to save them without
  showing an error (seen with 2.9.2). "Delete Upcoming Version" followed by
  "Add Upcoming Version" makes a draft that saves, and it accepts the same
  build number if that build was never submitted.
- The Vega WebView leaves DOM storage off unless `domStorageEnabled` is set.
  Without it `localStorage` is null and the web app renders a blank screen.
- Amazon's Cloud App Program streams Fire TV apps that Amazon selects to Vega
  devices; there is no open enrollment, so a Fire OS release does not reach
  Vega users.

## Meta Horizon

- `ovr-platform-util upload-quest-build` needs `--age-group`; without it the
  upload silently becomes a draft.
- A store-channel upload of a published app goes live to every user with no
  new review, so `horizon-production` uploads with `--draft` by default.
- While an app's first submission is in review, Meta refuses any store-channel
  upload, drafts included ("The build on the STORE channel may not be
  modified while the app is undergoing initial review").
- Meta has no API to submit a build for review; that happens in the dashboard.
- A versionCode can be uploaded once. After an `alpha` upload, move that build
  to another channel in the dashboard instead of uploading it again.
- Horizon builds need targetSdk 34, arm64-v8a only, and no
  `READ_PHONE_STATE`.
- Store screenshots must show the app as it runs in the headset; emulator
  mockups and images with a QR code fail VRC.Quest.Asset.5.
- Meta's app policy (2.1) and VRC.Quest.Ads.1 allow ads only in apps that
  are a window into an existing service or social media apps, unless Meta
  agrees in writing. The ads answer is part of each submission's build.
- Quest has no Google Play services. LevelPlay rewarded ads did not fill on
  a Quest 3, so Horizon moved to AdMob. AdMob banner and rewarded ads filled
  on a Quest 3 (2026-12-18).

## Codemagic

- Workflow inputs reach scripts Python-style: booleans as `True`/`False`, so
  compare with `[[ ... == [Tt]rue ]]`.
- `CM_TAG` is set only for tag webhooks. Builds that `android-production`
  starts through the API find their tag with `git tag --points-at HEAD`.
- A `v*` tag starts both `ios-production` and `android-production`, and the
  Android one sends Fire OS to review. For an App Store only release, start
  `ios-production` by hand from `main` without a tag.
- The team runs one build at a time, so a store release queues behind open
  pull request checks.
