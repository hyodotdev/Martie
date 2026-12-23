# Ledger

Keep identifiers, addresses, secrets and open security holes out: this file is
public. Tell the owner about those directly.

## Runs

| Date | Model | From | PR | Passes | Fixed | Left |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-23 | Opus 5.6 | `b35addb` | `bugfix/repo-wide-audit` | 3 | No P0. Listed by area in the PR | The two sections below |

## Accepted On Purpose

Do not report these again unless the reason stopped being true.

- League groups are filled with bots and the app does not say so.
- One streak freeze covers a gap of any length.
- `submitReview` trusts the client about a correct answer: it earns nothing
  another player can see.
- `getMyRank` reads every better rank. Fine at the current size; needs a counter
  or an aggregate before the player count grows a lot.
- One player may sit in two battle rooms.
- Texts that only test payment builds show are English (mock checkout, payment
  test banner).
- Naver and Toss payments exist for tests only; `ALLOW_TEST_BULB_GRANTS` must
  never be set on production.
- The recorder inside `expo-audio` is unused, but the App Store refuses a build
  without a microphone text, so the text stays.
- A rematch splits into two rooms when the first host was away for over 45
  seconds.
- Premium and the badge of the device's store account show for whoever is signed
  in on that device.
- A quiz timer stays stopped after another screen covered it; the player can
  still answer.

## Waiting For The Owner

Remove a line when it is done or declined.

- A renewal reaches another platform only after the app opened on the platform
  that sold it. Needs store server notifications.
- Refunds: no store refund takes premium, badges or bulbs back.
- `hyo.dev/martie` links do not open the app: the association files on that
  site are missing. They live outside this repo.
- The Korean terms promise deletion two weeks after withdrawal, but accounts are
  only marked deleted. Needs a purge job or a different text.
- The Japanese app name on the device is マティ, while every text says マーティ.
- The old quiz import (`scripts/quizzesOrganizer.ts`, `scripts/locales`,
  `quizzes/*.md`) no longer runs but still holds content.
- `main` has no branch protection.
- `.claude/settings.json` in this public repo switches permission prompts off.
- `$commit` forbids attribution footers, but its pull request template has one.
- Expo reports packages behind the SDK's expected versions, and `bun audit`
  lists advisories in build tools. Upgrades need a store build and a device run.
