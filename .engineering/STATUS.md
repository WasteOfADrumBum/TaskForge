<!-- generated from .engineering/state.json (revision 5); edit state.json through a checkpoint, not this file -->

# taskforge: development status

All values are **agent-reported**, not independently verified. Check GitHub before relying on them.

- Milestone: TaskForge 1.0.0 live; One Small suite adoption phase 1 done
- Active task: none recorded
- Branch: `main`
- Recorded commit: `a535d69` on `main`
- Last checkpoint: 2026-12-28T20:53:37Z by Claude Code (Claude Duet)

## Next action

Phase 2 starts on a new branch from main after the next @onesmall/ui npm release (npm latest is still 0.6.0, checked 2026-12-28): upgrade it, swap the remaining icons plus BotOffIcon, LinkButton to Button as RouterLink, local SVG brand logos, regenerate onesmall-theme.css.

## Completed

- PR #101 (phase 1: OneSmallUI icons and components, ModsPack guards) merged 2026-12-20
- PRs #93 to #96 and #102 (2026-12-23): dependency majors and grouped updates
- PR #103 (2026-12-26): product, design and threat model docs plus a verify skill
- PR #105 (2026-12-28): AI provenance adopted: agents sign commits (AI-Agent trailers), fill the PR Provenance section and append .engineering/PROVENANCE.md; advisory Provenance check added
- PR #111 (2026-12-28): backup scripts' mongodb driver 8.0 and bson 8 move together (each alone throws BSONVersionError); Dependabot groups them from now on; supersedes #108 and #109

## In progress

_none recorded_

## Tests (agent-reported)

- `eslint scripts; node --test scripts/*.test.mjs (25 pass, 1 needs a mongod download blocked in this sandbox, same on mai…`: pass, 2026-12-28T20:53:37Z

## Unverified changes

- Local runs used Node 22.23 with npm 11; CI uses Node 24
- Integration, e2e and browser a11y suites not run (MongoDB and Playwright downloads blocked); CI runs them
- Visual check of icon sizes and compact empty states not done by a person
