<!-- generated from .engineering/state.json (revision 1); edit state.json through a checkpoint, not this file -->

# taskforge: development status

All values are **agent-reported**, not independently verified. Check GitHub before relying on them.

- Milestone: One Small suite adoption (OneSmallUI + ModsPack)
- Active task: onesmall-phase1: OneSmallUI icons and components, ModsPack guards, green audit gate
- Branch: `claude/onesmallui-modspack-phase1` · PR #101
- Recorded commit: `042ca8a` on `claude/onesmallui-modspack-phase1`
- Last checkpoint: 2026-12-20T13:05:31Z by claude-chat

## Next action

Wait for CI and human review of PR #101. After the next @onesmall/ui release (0.6.1 or 0.7.0) is published, start phase 2 on a new branch from main.

## Completed

- Audit gate green: vite 8.4.4 (GHSA-p4f5-76q4-ffq7) and semver 7.8.6 (GHSA-rfgr-cjwv-66j6); 0 vulnerabilities in audit-gate.mjs
- 23 icons moved from react-icons to @onesmall/ui/icons (every 0.6.0 glyph that matches); tf-icon-inline for icons in running text
- EmptyState wraps OneSmallUI EmptyState (h3, compact); DemoBanner uses OneSmallUI Alert in the same landmark
- --os-sidebar-width and --os-shadow-md tokens replace hardcoded values; unused App.css removed
- ModsPack 2.0.0 installed for Claude Code, Codex and Gemini; design guard reads onesmall-theme.css; gating release-check workflow

## In progress

_none recorded_

## Tests (agent-reported)

- `npm run format:check`: pass at `042ca8a`, 2026-12-20T13:05:31Z
- `npm run lint`: pass at `042ca8a`, 2026-12-20T13:05:31Z
- `npm run typecheck`: pass at `042ca8a`, 2026-12-20T13:05:31Z
- `npm --workspace client run test (850 tests)`: pass at `042ca8a`, 2026-12-20T13:05:31Z
- `npm --workspace server run test (1290 tests)`: pass at `042ca8a`, 2026-12-20T13:05:31Z
- `npm run build`: pass at `042ca8a`, 2026-12-20T13:05:31Z
- `npm run audit:gate`: pass at `042ca8a`, 2026-12-20T13:05:31Z
- `npx --no-install modspack release-check (VERDICT: READY)`: pass at `042ca8a`, 2026-12-20T13:05:31Z
- `npx --no-install modspack doctor`: pass at `042ca8a`, 2026-12-20T13:05:31Z
- `npm run test:qa-safety (25 of 26; MongoDB download blocked in sandbox)`: fail at `042ca8a`, 2026-12-20T13:05:31Z
- `npm run test:integration`: not_run at `042ca8a`, 2026-12-20T13:05:31Z
- `npm run test:e2e`: not_run at `042ca8a`, 2026-12-20T13:05:31Z

## Unverified changes

- Local runs used Node 22.23 with npm 11; CI uses Node 24
- Integration, e2e and browser a11y suites not run (MongoDB and Playwright downloads blocked); CI runs them
- Visual check of icon sizes and compact empty states not done by a person
