# <version>

<!--
Copy to docs/releases/<version>.md in the version bump PR, before the store
tag: the Release workflow refuses a store tag without it. Fill in what is known
and mark the rest `pending`. Update it in one more docs(release) PR once every
store has settled (live, rejected, blocked or withdrawn).

Public repository: write outcomes in our own words. Keep out account and app
ids, build ids, console links, emails and reviewer correspondence; those stay
in the private maintenance kit. `bun run test:stores` checks this.

Status words: pending, submitted, in review, rejected, live, blocked, withdrawn.
Durable store rules learned here go to docs/STORES.md, not this file.
-->

Tag `v<version>` on YYYY-MM-DD from #<PR>.
Release notes: [`release-notes/<version>.json`](../../release-notes/<version>.json).

## Changes

- #<PR>: one line on what users get.

## Stores

| Store          | Version   | Code / build | Submitted  | Status  |
| -------------- | --------- | ------------ | ---------- | ------- |
| App Store      | <version> | build <n>    | YYYY-MM-DD | pending |
| Google Play    | <version> | <code>       | YYYY-MM-DD | pending |
| Amazon Fire OS | <version> | <code>       | YYYY-MM-DD | pending |
| Amazon Vega OS | <version> | build <code> | YYYY-MM-DD | pending |
| Meta Horizon   | <version> | <code>       | YYYY-MM-DD | pending |

## Reviews

One entry per rejection, block or withdrawal: the date, the reason in our own
words, and the PR or decision that resolved it.

## Version codes

Every change to the EAS remote Android versionCode during this release, and
why. The next release ships <code + 1>.
