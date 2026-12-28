# Provenance ledger: TaskForge

Who made each merged change, and why. Append-only: the agent that makes a pull request adds one line in the same PR, and nobody edits or removes earlier lines. On a merge conflict, keep every line from both sides, in date order. Reviews, approvals and merges are recorded in each PR's Provenance section.

Rules: `.ai/shared/provenance.md` (One Small AI Engineering Standards). Agent ids: `claude-duet`, `claude-code`, `chatgpt-codex`, `chatgpt`, `grok-bulma`, `copilot`, `gemini`, `joshua`.

One line per pull request, oldest first: `- <date, UTC> | <#PR or branch> | <agent>: <role> | <why>`.

- 2026-12-28 | #105 | claude-duet: made | adopt AI provenance (ai-standards 1.3.0): agent instructions, PR template, this ledger and an advisory check
- 2026-12-28 | #111 | claude-duet: made | move the backup scripts to mongodb driver 8 and bson 8 together, and have Dependabot group them, since either one alone fails
