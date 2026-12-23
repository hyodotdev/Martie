---
name: release-update
description: Build, verify, submit, and publish Martie releases through EAS Build, Codemagic Patch OTA updates, Google Play, App Store Connect, the Amazon Appstore (Fire OS, Vega OS), and the Meta Horizon Store. Use when the user runs `/release-update` or `$release-update`, asks to release or deploy Martie, upload IPA/AAB artifacts, submit store builds for review, add release notes, choose between a native build and OTA update, or finish a version rollout after review and E2E.
---

# Release Update

Ship Martie only after review, CI, and the requested E2E gates are complete.
Report upload, review, approval, and public release as separate states.

This skill holds the steps. Store rules (what each store accepts, refuses and
reviews for) live in [`docs/STORES.md`](../../../docs/STORES.md); read it before
a store release. Do not add store facts here: put them in `docs/STORES.md`.
Each release's outcomes live in `docs/releases/<version>.md`.

## Establish Release Inputs

1. Read `AGENTS.md`, `package.json` scripts, `eas.json`, Expo config, current
   branch/PR, and `$update-version`.
2. Confirm the semantic version, remote iOS build number, remote Android version
   code, target channels/tracks, and store application identifiers.
3. Build release notes from the actual PR diff and user-facing behavior, and
   commit them as `release-notes/<version>.json` before tagging (format in
   `release-notes/README.md`): `en` plus every store listing language (today
   ko and ja; the other `assets/langs` codes are welcome), at most 500
   characters each. Put a fix only some stores ship under `stores` (see
   `docs/STORES.md`).
   `bun run test:stores` validates the file. The Release workflow refuses a
   store tag without it.
4. In the same version bump PR, copy `docs/releases/_template.md` to
   `docs/releases/<version>.md` with the changes and `pending` stores. The
   Release workflow refuses a store tag while either file is missing. A
   GitHub Release published by hand skips that check and the record link, so
   check both files yourself before publishing one.
5. Preserve unrelated changes and existing credentials. Never print secrets.

## Choose Native Build Or OTA

Require new iOS and Android binaries when any of these changed:

- Expo SDK, React Native, native modules, plugins, entitlements, permissions,
  targets, manifests, Info.plist, Pod/Gradle inputs, billing, IAP, ads, or native
  assets;
- app version/build numbers or store compliance requirements;
- behavior that cannot run safely on the installed binary version.

Over-the-air updates ship through Codemagic Patch (apps `Martie-iOS` and
`Martie-Android` in the OpenIAP team at https://ota.codemagicpatch.dev), never
EAS Update. Use them only when changes are JavaScript/assets compatible with
the store binary of the same `package.json` version and no store binary or
compliance update is needed:

- Production (preferred): run the GitHub **Release** workflow (Actions → Release
  → Run workflow, kind `ota`, with the release note). It requires green CI on
  `main` and pushes the next `ota-<version>-<n>` tag. Pushing the tag by hand
  works the same, e.g.
  `git tag -a ota-2.5.0-1 -m "Fix quiz timer" && git push origin ota-2.5.0-1`.
  Codemagic's `ota-production` workflow runs lint, tsc and tests, regenerates
  the native projects and publishes both platforms; the tag message is the
  release note. Patch refuses a bundle whose native fingerprint differs from
  earlier releases for that binary version.
- Local: `OTA_CONFIRM_COMPATIBLE=1 OTA_MESSAGE="..." bun ota:release`
  (`ota:release:ios` / `ota:release:android` for one platform).
  `OTA_DEPLOYMENT=Staging` publishes to test builds; Production requires a
  clean `main` that matches `origin/main` with successful CI. Prefer the tag for
  Production so every release fingerprints in the same environment.

Binaries up to 2.4.0 still run Expo Updates and have no Patch client. Do not
publish EAS updates from a tree that imports `@codemagic/react-native-patch`;
those binaries reach new code only through a store build (plus force update).

Record the Patch release labels, deployment, binary version and messages
(`bunx @codemagic/patch-cli@0.10.0 release list --app Martie-iOS`).

## Verify Before Shipping

1. Require `$review-self` and `$review-pr` stability, successful CI, a clean
   worktree, and a mergeable approved target.
2. Run `bun lint:all`, `bun tsc --noEmit`, `bun run test` (jest in band),
   `npx expo-doctor`, and `git diff --check` when their fingerprints changed.
3. Use `$e2e-test` on a physical Android device and a physical iPhone; emulator
   and simulator runs do not count. Verify launch, daily quiz completion,
   purchase-screen transition, and Hall of Fame. Use `$purchase-e2e` for real
   store purchases with sandbox or tester accounts.
4. For native releases, build on Codemagic (OpenIAP team, app `Martie`) from the
   exact merged commit: run the GitHub **Release** workflow with kind `store`
   (it tags `v<package.json version>` and creates the GitHub Release), publish
   a GitHub Release for a new `v<version>` tag, push that tag yourself, or start
   the `ios-production` and `android-production` workflows by hand. Bump
   `package.json` first: the tag must match it. They run `eas build --local` with the EAS credentials,
   versions and `production` environment, check the bundle targets
   `martie-server.hyo.dev` (and the Play upload key), then upload to TestFlight
   and the Play internal track as a draft. They never submit for review.
   When the Play upload succeeds, `android-production` starts
   `amazon-production`, `horizon-production` and `vega-production` through the
   Codemagic API with the same tag and the versionCode it just uploaded (see
   "Fire OS, Horizon And Vega" below).
   The EAS cloud scripts (`bun eas:prod:android`, `bun eas:prod:ios`) remain a
   fallback only.
5. Inspect the build artifacts (Codemagic artifacts or EAS build metadata).
   Verify Android is a readable AAB with the expected package/version and iOS is
   an IPA archive with the expected bundle/version. A successful EAS status
   alone does not replace artifact inspection.

## Fire OS, Horizon And Vega

All three ship the EAS remote Android versionCode that `android-production`
bumped for Play (Vega as its build number); their EAS profiles
(`amazon-codemagic`, `horizon-codemagic`) read it without bumping. Each
workflow takes a `version_code` input: the chain passes the exact code; a
manual run with `0` uses the current remote code and any other value must
match it. Run them by hand only after `android-production` bumped the code
for this version. Why each step exists is in `docs/STORES.md`.

- `amazon-production`: builds the universal APK, checks the upload key and
  versionCode, then `scripts/stores/amazon-appstore.mjs upload` puts it in the
  edit with the previous binary's device targeting, sets each listing's notes
  and validates. From a `v*` tag, `android-production` starts it with `submit`
  on, so Fire OS goes to review once validation passes; manual runs leave it
  off. `rehearse` uploads, validates and deletes the edit; it consumes the
  code. `node scripts/stores/amazon-appstore.mjs plan` is read-only.
- `horizon-production`: builds and checks the arm64 APK and uploads it with
  `ovr-platform-util`. `release`: `draft` (default; publish it in the Meta
  dashboard), `alpha` (ALPHA test channel) or `live`, which needs the same
  go-ahead as a store submission.
- `vega-production`: builds `apps/vega/build/armv7-release/vega_armv7.vpkg`
  with the package.json version and the code as build number. Add it to the
  Vega OS release track in the Developer Console.
- `upload: false` builds and checks a binary without uploading (dry runs).
- `store-preflight` (by hand before tagging, a few minutes) checks the EAS,
  Codemagic API and Amazon credentials, the Horizon variables, the remote
  versionCode and the release-notes file without building. Its `amazon_probe`
  input creates an Amazon edit, prints what the API sees and deletes it.
- `martie_production` needs CODEMAGIC_API_TOKEN, AMAZON_CLIENT_ID,
  AMAZON_CLIENT_SECRET (App Submission API security profile), HORIZON_APP_ID
  and HORIZON_APP_SECRET besides EXPO_TOKEN.

Report each store's state separately: uploaded to an open edit / draft /
ALPHA, submitted, in review, live.

## Merge And Build From The Released Commit

1. Merge only after all required review and E2E gates pass and the user has
   authorized merging.
2. Record the merge commit SHA. Build or confirm the submitted artifacts were
   produced from that exact release state; rebuild when the source SHA differs.
3. Do not rewrite history or reuse an older artifact merely because its semantic
   version matches.

## Submit To Stores

Store API keys live outside the repository in the shared folder
`~/Desktop/Hyo Dev/스토어 인증`, whose README lists them. Never copy that folder
into the repository and never print its values. The scripts below read:

- Google Play: `GOOGLE_PLAY_SERVICE_ACCOUNT_FILE` set to
  `Google Play 인증/service-account.json` in that folder;
- App Store: `ASC_KEY_ID`, `ASC_ISSUER_ID` and `ASC_KEY_PATH` from
  `Apple 인증/asc.env` (`set -a; . "<folder>/Apple 인증/asc.env"; set +a`).

Before a store step, confirm access read-only with `asc check`, `asc inspect
--app-id <app id> --bundle-id dev.hyo.martie --version <v>`, `gplay check` and
`gplay inspect --package dev.hyo.martie`.

1. Store uploads come from the Codemagic tag workflows `android-production`
   and `ios-production`, which submit with the `codemagic` EAS profile: a Play
   internal draft and a TestFlight build. Never release with
   `eas submit --profile production` or `eas build --auto-submit`: that profile
   sends Android straight to the production track at 100%, without the
   localized notes and without the checks below.
2. If you ever submit an EAS build by hand, name its exact build ID; `--latest`
   can point to another commit.
3. Move the Android internal draft to production with the shared Play
   service account in `GOOGLE_PLAY_SERVICE_ACCOUNT_FILE`. First confirm on
   the public listing that the previous release is live (`docs/STORES.md`):
   the API reports a release still in review as completed, and promoting
   replaces it.

   ```bash
   node scripts/stores/google-play-release.mjs --version <v> \
     --version-code <code> --rollout <fraction>
   ```

   Without `--promote` it prints the release and its notes
   (`release-notes/<v>.json`) and changes nothing. `--rollout` is a fraction
   with no default: `1` is 100%, `0.1` is 10%. Choose it with the user, check
   the printed percentage, then rerun with `--promote`, which sends it to
   Google's review. Report whether the release is draft, in review, staged, or
   publicly available.

4. `ios-production` only uploads to TestFlight. Submit for App Review with
   `scripts/stores/app-store-submit.mjs --version <v> --build <n>`, run with
   the shared team key in `ASC_KEY_ID`, `ASC_ISSUER_ID` and
   `ASC_KEY_PATH`. Without `--submit` it prints the plan (create or reuse the
   version, attach the build, What's New per locale from
   `release-notes/<v>.json`, submit) and writes nothing; it refuses while any
   version is with Apple or the build is not processed. Show the plan, then
   rerun with `--submit` once the user approved the submission. `--release-type
MANUAL` holds the approved version for a manual release; `--phased` rolls
   it out over 7 days. Do not claim App Review submission from an upload alone.
5. Add release notes before requesting review. Never overwrite unrelated
   localized metadata. Amazon and Horizon get them on upload. For the others,
   with the shared credentials:
   - Google Play: `GOOGLE_PLAY_SERVICE_ACCOUNT_FILE=<shared service account>
node scripts/stores/google-play-notes.mjs apply --version-code <code>`
     (add `--dry-run` first). It sets each listing language's notes on the
     draft release that holds the code and refuses a release users can
     already see unless `--allow-live`.
   - App Store: `app-store-submit.mjs` sets What's New (step 4). To change
     it on a version without submitting, `node scripts/stores/release-notes.mjs
asc-changes` writes a change file for `asc prepare` and `asc apply
--approve <hash>`.
6. If credentials, agreements, compliance answers, 2FA, or a manual product
   choice blocks submission, stop at the exact boundary and preserve completed
   uploads.

## Record The Release

Update `docs/releases/<version>.md` in one `docs(release)` PR once every store
has settled (live, rejected, blocked or withdrawn): versions, codes, submit
dates, each review outcome in our own words and the PR or decision that
resolved it, and every EAS versionCode change with its reason. Keep account
and app ids, build ids, console links, emails and reviewer correspondence
out; those go to the maintenance kit's private records. Move any new durable
store rule into `docs/STORES.md`. `bun run test:stores` rejects leaked
identifiers. The Release workflow links the record from the GitHub Release.

## Completion Report

Include:

- version, merge SHA, EAS build IDs, source SHAs, and artifact links;
- AAB/IPA inspection results;
- E2E and verification summaries;
- Codemagic Patch release labels when OTA was used;
- per-store upload, review, approval, and release states;
- release-note text and any remaining manual action.

Never describe a build as released merely because it built or uploaded.
