# Audit Areas

Every tracked file belongs to one area. An area too big for one reviewer is
split, never skimmed.

## Brief For A Reviewer

> Audit <area> of the Martie repo at <path>, commit <sha>. Read `AGENTS.md`
> first, then read these files completely: <files>. Follow calls into other
> areas when a behaviour crosses them. Report only defects you can prove from
> the code or a safe local check: file:line, who hits it and what they see,
> evidence, severity P0–P3, confidence, smallest fix. Also list what you read,
> what you could not check, and unused code you proved unused. Do not edit
> files, deploy, use devices, or print secret values. The machine may be busy:
> no full test runs.

## Areas

### 1. Accounts, sign-in and personal data

`convex/{auth*,emailAuth,http,actions,internals}.ts`, `convex/{user,referral,analytics}/`,
`convex/utils/`, `convex/schema/`, `app/sign-in*`, `app/login-info.tsx`,
`src/hooks/useAfterSignIn*`, `src/utils/{auth,analytics,storage}*`.

- Every public function checks who is calling and that they own the row.
- Codes, links and mails are rate limited; admin comes only from `ADMIN_EMAILS`.
- Deleting an account ends its sessions and hides its name everywhere.
- No email, name or token in analytics, logs, URLs or this repo.
- Sign-out clears the last person's data from the device.

### 2. Purchases and ads

`convex/{iap,apple,applePurchases,amazon,toss,naverpay,adReward}.ts`,
`convex/purchase/`, `app/purchase.tsx`, `app/*checkout.tsx`,
`src/hooks/useStorePurchaseRecovery.ts`, `src/stores/userStore.ts`,
`src/utils/{iap*,ads/,payment*,alternativeBilling*}`, `src/features/adReward/`.

- The server verifies every grant, once per transaction, for the right account.
- Sandbox or test payments never grant on production.
- Paid but interrupted purchases recover; renewals, expiry, pending, refund and
  account change are handled on all four stores.
- Premium players see no ads or ad offers. Guests never credit an old account.
- Each store build links only to its own store.

### 3. Game rules and backend

`convex/{battle,league,dailyChallenge,quiz,quizResult,quizSubmission,rank,reviewQueue,feather}/`,
and everything else in `convex/` that areas 1 and 2 do not name.

- Admin-only and internal functions are not public; public ones check input.
- Scores, streaks, levels, XP, bulbs and ranks add up; none can be created or
  counted twice, and the server decides them.
- Day and week changes at 00:00 UTC while a screen is open or a quiz is under
  way, also in the released app versions.
- Queries re-run when time matters: a result that depends only on the clock does
  not refresh by itself.
- Races: two joins, two answers, leaving, reconnecting, both rematching.
- Indexed, bounded reads; no table scan on a growing table.

### 4. Screens

`app/**` except purchases and sign-in.

- Cold start from every deep link has a way out; "home" does not stack screens.
- Loading, empty, error, offline, `null` and signed-out states of each screen.
- Double taps, back, background and foreground, leaving during a request.
- Every control has a role, a translated label and a state for screen readers.
- Phone and tablet versions behave the same.
- A full-width element with side margins overflows its parent.

### 5. Shared client code

`src/**` not listed above, `assets/langs/`.

- Timers, listeners and subscriptions are cleaned up; nothing runs twice.
- Notifications fire before the 00:00 UTC deadline or after the new quiz exists,
  in every time zone, and respect permission changes.
- Texts promise what the code does: times, limits, button names, store names.
- Text follows a language change; nothing is hard-coded; all 9 languages are
  translated and keep their placeholders.
- Unused files, exports, assets, keys and packages.

### 6. Build, CI, docs and skills

Root configs, `.github/`, `.agents/`, `scripts/`, `docs/`, `apps/`, `programs/`,
`plugins/`, `bun-patches/`, `website/`, `test/`, and every other
tracked file no area names.

- CI installs with a frozen lockfile and minimal token rights, and each check
  can really fail.
- Requested permissions, native modules and entitlements all have a feature.
- Documented commands work as written and hit the deployment they name.
- Versions agree across app, Vega manifest and docs. No identifiers or secrets.

## Mechanical Checks

Run from the repo root; each line prints suspects, not verdicts.

```bash
npx -y bun@1.3.13 lint:all
npx tsc --noEmit --noUnusedLocals --noUnusedParameters | grep -v "'React'"
git grep -nE ": any\b|as any\b|<any>" -- '*.ts' '*.tsx'
git grep -nE "Alert\.alert\(\s*'[A-Z]|toast[a-z.]*\('[A-Z]" -- app src
git grep -nE "TODO|FIXME|HACK|XXX" -- app src convex scripts
git grep -n "\.collect()" -- convex
npx -y bun@1.3.13 audit
npx expo install --check
```

Translation completeness and unused keys are covered by
`test/src/utils/translations.test.ts`, public identifiers in docs by
`scripts/stores/records.test.mjs`.
