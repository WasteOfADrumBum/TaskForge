# Provenance ledger: TaskForge

Who made each merged change, and why. Append-only: the agent that makes a pull request adds one line in the same PR, and nobody edits or removes earlier lines. On a merge conflict, keep every line from both sides, in date order. Reviews, approvals and merges are recorded in each PR's Provenance section.

Rules: `.ai/shared/provenance.md` (One Small AI Engineering Standards). Agent ids: `claude-duet`, `claude-code`, `chatgpt-codex`, `chatgpt`, `grok-bulma`, `copilot`, `gemini`, `joshua`.

One line per pull request, oldest first: `- <date, UTC> | <#PR or branch> | <agent>: <role> | <why>`.

- 2026-12-28 | #105 | claude-duet: made | adopt AI provenance (ai-standards 1.3.0): agent instructions, PR template, this ledger and an advisory check
- 2026-12-28 | #111 | claude-duet: made | move the backup scripts to mongodb driver 8 and bson 8 together, and have Dependabot group them, since either one alone fails
- 2026-12-28 | #114 | claude-duet: made | type-check with TypeScript 7 via an alias and TS 7 config overlays while tools that need 5.9 keep it, so Dependabot stops opening TS 7 PRs that cannot install
- 2026-12-28 | #116 | claude-duet: made | move to TypeScript 6.0.3 and make the real configs valid on both 6 and 7, retiring the TS 7 overlays
- 2026-12-30 | #117 | claude-duet: made | prevention: Dependabot auto-merge for non-major updates once required checks pass;CodeQL scanning (JavaScript/TypeScript and workflows)
