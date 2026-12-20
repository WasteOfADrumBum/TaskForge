<!-- generated from .engineering/state.json (revision 1) -->

# Handoff: taskforge

Read this, then **verify against GitHub** (branch head, open PRs, CI) before continuing. Nothing below is independently verified.

- Checkpoint: revision 1, `onesmall-phase1-042ca8a`, 2026-12-20T13:05:31Z by claude-chat (claude-opus-5-5)
- Written by: a local edit that the agent then pushed; confirm the branch head matches
- Uncommitted work outside this checkpoint: **none**

## Continue with

Phase 1 is on PR #101 (not merged). Read the PR description for checks and manual checks. Do not merge without Joshua Small. For phase 2, branch from main after the release, then follow the PR description phase 2 list.

## Unfinished

- Phase 2: upgrade @onesmall/ui after its next release, swap 24 icons it adds plus BotOffIcon, LinkButton to Button as={RouterLink}, local SVG brand logos, regenerate onesmall-theme.css with the theme generator

## Blockers

- Phase 2 waits on the next @onesmall/ui npm release (maintainer publishes manually)

## Decisions

- [human] Ship phase 1 as one PR now; phase 2 (remaining icons, router links, theme generator) after the next @onesmall/ui release. (Claude chat with Joshua Small, 2026-12-19: multiple-choice answer "PR now, rest after 0.6.1")
- [human] Install ModsPack for Claude Code, Codex and Gemini. (Claude chat with Joshua Small, 2026-12-19: multiple-choice answer)
- [human] Add BotOffIcon to OneSmallUI (one-small-ui#85); keep the GitHub, Google and LinkedIn logos as local SVGs in TaskForge. (Claude chat with Joshua Small, 2026-12-19: multiple-choice answer)
- [agent] Keep react-icons LuLoaderCircle for the static in-progress status: OneSmallUI LoaderIcon spins.
- [agent] Dismiss the ModsPack tracked-env-file finding on client/.env.test (only a local VITE_API_URL) as a false positive by fingerprint, so the workflow can gate.

## Constraints

- $0 extra cost: free tiers only
- Release approval belongs to Joshua Small
- One Small UI stays pinned exactly until phase 2 upgrades it

## Unresolved decisions

- Seven icons have no OneSmallUI glyph (Circle, FolderX, ListTodo, static loader, Play, Signpost, UserRoundX): draw them in OneSmallUI before its next release, or keep react-icons for them.
