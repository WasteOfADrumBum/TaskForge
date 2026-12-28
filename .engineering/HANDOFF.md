<!-- generated from .engineering/state.json (revision 3) -->

# Handoff: taskforge

Read this, then **verify against GitHub** (branch head, open PRs, CI) before continuing. Nothing below is independently verified.

- Checkpoint: revision 3, `handoff-refresh-2026-12-28`, 2026-12-28T16:14:09Z by Claude Code (claude-opus-5-5)
- Written by: a local edit that the agent then pushed; confirm the branch head matches
- Uncommitted work outside this checkpoint: **none**

## Continue with

Trust GitHub over this file. Context docs: docs/PRODUCT.md, docs/DESIGN.md, docs/SECURITY.md (threat model), .claude/skills/verify/SKILL.md. The Atlassian Jira site closed on 2026-12-16 by Joshua Small's choice, so KAN ids in docs are historical references. Do not merge without passing CI.

## Unfinished

- Owner: GEMINI_API_KEY and AI_KEY_ENCRYPTION_KEY on Render, then a live AI provider test
- Owner: Google and GitHub OAuth apps plus their Render variables to turn on social sign-in
- Owner: real production export and verify with the KAN-53 backup tool
- Owner: Phase 3 acceptance (KAN-27) and Phase 8 safeguards decision
- Owner: Protect main ruleset (none on this repo, checked 2026-12-28)

## Blockers

- Phase 2 waits on the next @onesmall/ui release (owner publishes)

## Decisions

- [human] Ship phase 1 as one PR now; phase 2 (remaining icons, router links, theme generator) after the next @onesmall/ui release. (Claude chat with Joshua Small, 2026-12-19: multiple-choice answer "PR now, rest after 0.6.1")
- [human] Install ModsPack for Claude Code, Codex and Gemini. (Claude chat with Joshua Small, 2026-12-19: multiple-choice answer)
- [human] Add BotOffIcon to OneSmallUI (one-small-ui#85); keep the GitHub, Google and LinkedIn logos as local SVGs in TaskForge. (Claude chat with Joshua Small, 2026-12-19: multiple-choice answer)
- [agent] Keep react-icons LuLoaderCircle for the static in-progress status: OneSmallUI LoaderIcon spins.
- [agent] Dismiss two ModsPack findings as false positives by fingerprint: client/.env.test (only a local VITE_API_URL) and the workflow concurrency key flagged as script injection.
- [agent] Keep the release check in advisory mode as merged in PR #98; switching to enforce is left to Joshua Small.

## Constraints

- $0 extra cost: free tiers only
- Release approval belongs to Joshua Small
- One Small UI stays pinned exactly until phase 2 upgrades it

## Unresolved decisions

- Switch ModsPack from advisory to enforce?
- Seven icons have no OneSmallUI glyph: draw them before its next release, or keep react-icons for them
- Phase 8 repo access and safeguards (owner)
