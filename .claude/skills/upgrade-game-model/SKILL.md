---
name: upgrade-game-model
description: Re-audit and improve the whole Martie repository with the current AI model; review every area in repeated passes, fix verified defects with tests until a full pass finds nothing new, and open one PR with CI checked. Use when the user runs `/upgrade-game-model` or `$upgrade-game-model`, says a new AI model came out, or asks for a full review and improvement of the entire app, backend and repo.
---

# Upgrade Game Model (Claude Code)

Canonical definition: `.agents/skills/upgrade-game-model/SKILL.md`.

Read that file — and every reference it points to — and follow it as
written. It is agent-neutral, so no section of it is written for another
agent. Relative paths inside it resolve under
`.agents/skills/upgrade-game-model/`.

## Claude Code Notes

- Sibling skills written as `$name` in the canonical file are Claude Code
  skills; invoke them as `/name` or through the Skill tool.
- Use the Agent tool (`Explore`) for read-only fan-out when the canonical file
  asks for independent review lenses.
- For any interval or recurring step, use `ScheduleWakeup` or `/loop`. Never
  emulate it with `sleep`, `while true`, or a detached background process.
