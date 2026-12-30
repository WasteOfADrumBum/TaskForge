<!-- generated from .engineering/state.json (revision 8); edit state.json through a checkpoint, not this file -->

# taskforge: development status

All values are **agent-reported**, not independently verified. Check GitHub before relying on them.

- Milestone: TaskForge 1.0.0 live; One Small suite adoption phase 1 done
- Active task: none recorded
- Branch: `claude/prevention`
- Recorded commit: `624c9b3` on `claude/prevention`
- Last checkpoint: 2026-12-30T18:14:35Z by Claude Code (Claude Duet)

## Next action

Phase 2 starts on a new branch from main after the next @onesmall/ui npm release (npm latest is still 0.6.0, checked 2026-12-28): upgrade it, swap the remaining icons plus BotOffIcon, LinkButton to Button as RouterLink, local SVG brand logos, regenerate onesmall-theme.css.

## Completed

- PR #101 (phase 1: OneSmallUI icons and components, ModsPack guards) merged 2026-12-20
- PRs #93 to #96 and #102 (2026-12-23): dependency majors and grouped updates
- PR #103 (2026-12-26): product, design and threat model docs plus a verify skill
- PR #105 (2026-12-28): AI provenance adopted: agents sign commits (AI-Agent trailers), fill the PR Provenance section and append .engineering/PROVENANCE.md; advisory Provenance check added
- PR #111 (2026-12-28): backup scripts' mongodb driver 8.0 and bson 8 move together (each alone throws BSONVersionError); Dependabot groups them from now on; supersedes #108 and #109
- PR #114 (2026-12-28): client, server and QA also type-checked with TypeScript 7.1.2 via a typescript7 alias and tsconfig.ts7.json overlays; 5.9 stays for typescript-eslint, ts-node, tsup and the build; TS 5.9 calls name their copy (docs/typescript-7.md); supersedes Dependabot #112
- PR #116 (2026-12-28): typescript 6.0.3; configs list types and use Bundler resolution so they pass on TS 6 and TS 7, so the tsconfig.ts7.json overlays are gone; npm run dev (ts-node) not exercised; supersedes Dependabot #115
- PR #117 (2026-12-30): Dependabot auto-merge for non-major updates once required checks pass;CodeQL scanning (JavaScript/TypeScript and workflows) (One Small Engineering docs/pr-watch.md)

## In progress

_none recorded_

## Tests (agent-reported)

- `npm run format:check && lint && typecheck && typecheck:ts7 && npm test && npm run build`: pass, 2026-12-28T21:39:58Z

## Unverified changes

- Local runs used Node 22.23 with npm 11; CI uses Node 24
- Integration, e2e and browser a11y suites not run (MongoDB and Playwright downloads blocked); CI runs them
- Visual check of icon sizes and compact empty states not done by a person
