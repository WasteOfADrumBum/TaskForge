<!-- generated from .engineering/state.json (revision 4); edit state.json through a checkpoint, not this file -->

# taskforge: development status

All values are **agent-reported**, not independently verified. Check GitHub before relying on them.

- Milestone: TaskForge 1.0.0 live; One Small suite adoption phase 1 done
- Active task: none recorded
- Branch: `main`
- Recorded commit: `6ce3524` on `main`
- Last checkpoint: 2026-12-28T17:36:37Z by Claude Code (Claude Duet)

## Next action

Phase 2 starts on a new branch from main after the next @onesmall/ui npm release (npm latest is still 0.6.0, checked 2026-12-28): upgrade it, swap the remaining icons plus BotOffIcon, LinkButton to Button as RouterLink, local SVG brand logos, regenerate onesmall-theme.css.

## Completed

- PR #101 (phase 1: OneSmallUI icons and components, ModsPack guards) merged 2026-12-20
- PRs #93 to #96 and #102 (2026-12-23): dependency majors and grouped updates
- PR #103 (2026-12-26): product, design and threat model docs plus a verify skill
- PR #105 (2026-12-28): AI provenance adopted: agents sign commits (AI-Agent trailers), fill the PR Provenance section and append .engineering/PROVENANCE.md; advisory Provenance check added

## In progress

_none recorded_

## Tests (agent-reported)

- `npm run format:check`: pass at `1267ffe`, 2026-12-20T13:24:41Z
- `npm run lint`: pass at `1267ffe`, 2026-12-20T13:24:41Z
- `npm run typecheck`: pass at `1267ffe`, 2026-12-20T13:24:41Z
- `npm --workspace client run test (850 tests)`: pass at `1267ffe`, 2026-12-20T13:24:41Z
- `npm --workspace server run test (1290 tests)`: pass at `1267ffe`, 2026-12-20T13:24:41Z
- `npm run build`: pass at `1267ffe`, 2026-12-20T13:24:41Z
- `npm run audit:gate`: pass at `1267ffe`, 2026-12-20T13:24:41Z
- `npx --no-install modspack release-check (VERDICT: READY)`: pass at `1267ffe`, 2026-12-20T13:24:41Z
- `npx --no-install modspack doctor`: pass at `1267ffe`, 2026-12-20T13:24:41Z
- `npm run test:qa-safety (25 of 26; MongoDB download blocked in sandbox)`: fail at `1267ffe`, 2026-12-20T13:24:41Z
- `npm run test:integration`: not_run at `1267ffe`, 2026-12-20T13:24:41Z
- `npm run test:e2e`: not_run at `1267ffe`, 2026-12-20T13:24:41Z

## Unverified changes

- Local runs used Node 22.23 with npm 11; CI uses Node 24
- Integration, e2e and browser a11y suites not run (MongoDB and Playwright downloads blocked); CI runs them
- Visual check of icon sizes and compact empty states not done by a person
