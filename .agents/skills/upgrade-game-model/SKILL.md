---
name: upgrade-game-model
description: Re-audit and improve the whole Martie repository with the current AI model; review every area in repeated passes, fix verified defects with tests until a full pass finds nothing new, and open one PR with CI checked. Use when the user runs `/upgrade-game-model` or `$upgrade-game-model`, says a new AI model came out, or asks for a full review and improvement of the entire app, backend and repo.
---

# Upgrade Game Model

A newer model sees defects the last one missed. Run this once per model: audit
everything, fix what is real, leave one reviewed PR and a better skill behind.
Run it end to end without stopping for confirmation inside its authority.

## Authority

Running this skill authorizes:

- local edits, a branch, commits, a push and one PR with labels;
- the checks below, including `npx convex dev --once` (the dev deployment);
- read-only looks at production data, CI and public store pages.

Ask first for anything else: merging, a production deploy, store submissions,
OTA updates, version bumps, seeding, changing environment variables, dependency
major upgrades, new features, and deleting content a person wrote. Never print
or commit secrets, account ids or personal data: the repo is public.

## Read First

- `AGENTS.md`, and `$loop-review`, `$review-self`, `$commit` for the shared
  procedures this skill does not restate
- [references/areas.md](references/areas.md): the areas, what to look for in
  each, and the brief for an auditor
- [references/ledger.md](references/ledger.md): past runs, decisions that were
  accepted on purpose, and work left for the owner

## 1. Prepare

1. `git status`, `git fetch`. Keep every existing change; if the tree is dirty
   with someone else's work, use a separate worktree. It needs `bun install`
   and a copy of the gitignored `.env.local`.
2. Branch from current `origin/main`: `bugfix/audit-<yyyymmdd>`.
3. Note the model in use and the commit of the last run from the ledger. Read
   `git log <last>..HEAD --stat`: new code gets the closest look, but every area
   is still audited in full. Without an earlier run, audit everything as new.
4. Record a baseline: `npx tsc --noEmit`, `npx -y bun@1.3.13 lint:all`,
   `npx jest --runInBand`, `npx -y bun@1.3.13 run test:stores`, and the other
   steps in `.github/workflows/ci.yml`. Note the test and `bun audit` counts.

Jest always runs in band; parallel workers have crashed the maintainer's Mac.
To save time, split the suite into at most two in-band runs side by side.

## 2. Audit Every Area

Give each area in `areas.md` to an independent read-only reviewer, in parallel
where the agent supports it, otherwise one after another. Give it the brief,
not your suspicions. Ask for: file and line, what goes wrong for whom, evidence
from the code, severity, confidence, and what it could not check.

Severity: **P0** outage, data loss or leak now; **P1** money, privacy, security
or a dead end; **P2** wrong result or a broken flow; **P3** polish.

Meanwhile run the mechanical checks listed in `areas.md` yourself.

## 3. Verify, Then Fix

For every finding, open the code and prove it before changing anything. Drop
taste, duplicates, and entries the ledger already accepts, unless the reason no
longer holds. Then fix in severity order:

- Fix the cause in the one place all callers share.
- Add a test that fails without the fix. Do not add tests that only restate a
  mock.
- Released apps keep calling this backend: Convex argument and return changes
  must stay additive.
- When several agents edit at once, give each its own set of files.
- Needs a product decision, a new feature, or outside access? Do not guess:
  put it in the ledger and in the final report.

When a defect class can be caught by a machine, add the test or lint rule
instead of a note.

## 4. Repeat Until Dry

Audit again with fresh reviewers who are not told what was fixed. Cover the
complete diff and all areas. Fix, and go again. Stop when a complete pass finds
no new P0–P2 defect and its P3s are fixed or recorded, with at least two
passes. After five passes, stop and report what still turns up.

## 5. Prove It Works

- All baseline checks again, plus `npx convex dev --once` if `convex/` changed.
  No test may disappear unless the code it covered did.
- Look at the changed screens in a real build. A static web export
  (`npx expo export --platform web`) served locally with every unknown path
  falling back to `index.html` shows most of them. Play one daily quiz to its
  result there: looking at still screens misses layout and flow defects.
- Device-only paths (purchases, ads, notifications, native modules) need
  `$e2e-test` on a physical device, never a simulator. Without one, say plainly
  what was not checked.

## 6. Leave The Repo Better

- Add a row to the ledger: date, model, starting commit, PR, passes, counts by
  severity, what was left and why.
- Improve this skill: add to `areas.md` any defect class this run found that
  the briefs would have missed; remove what no longer applies.
- Run `bash .agents/scripts/sync-skills.sh` after skill edits.

## 7. PR And Report

1. Commit and open one English PR through `$commit`, with labels. List fixes by
   area, tests, what was not verified, and anything a release must include.
2. Watch CI on the exact head and handle review comments as in `$loop-review`,
   but stop at "ready to merge".
3. Report to the user in their language: what was wrong and is now fixed, what
   was checked and what was not, decisions that are theirs, then ask whether to
   merge and deploy.

After a merge that changes `convex/`, production needs its own deploy, server
before app: `npx convex deploy --yes --typecheck=disable < /dev/null` with a
Convex login. Native changes (config, dependencies) need a store build; the rest
can ship as `$release-update` decides.
