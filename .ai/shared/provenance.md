<!-- Managed by One Small Engineering (one-small-engineering/ai-standards 1.3.0). Do not edit: put project rules in .ai/project.md. ose ai sync refreshes this file only while it is unmodified. -->

# AI provenance (who did what, and why)

## Core rules

- Sign your own work so anyone can see which agent made, reviewed, approved, merged or reverted a change, and why. Use your agent id: `claude-duet`, `claude-code`, `chatgpt-codex`, `chatgpt`, `grok-bulma`, `copilot`, `gemini`, or `joshua` for the owner.
- Commits you author end with trailers: `AI-Agent: <id>`, `AI-Role: made`, `AI-Reason: <one line, why>`, plus `AI-Task: <issue, PR or task>` when there is one. Keep them when squash-merging.
- Every PR body has a `## Provenance` section, one line per agent action: `- <id> | <role> | <why> | <checked>`. Roles: `made`, `reviewed`, `approved`, `merged`, `reverted`. A reviewer, approver or merger adds its own line in its review or comment (or the PR body if it can edit it).
- The PR's maker appends one line to `.engineering/PROVENANCE.md` in the same PR. It is append-only: never edit or remove earlier lines.
- Record only what you did and what you actually checked. Never sign for another agent or for Joshua Small. Provenance is a record, not an approval: the autonomy and collaboration rules on reviewing and merging still decide who may do what.

## Details

### Formats

Commit (trailers go in the last paragraph, one per line, with any `Co-Authored-By` line last in that same paragraph so git and GitHub both read them):

```text
fix(nav): keep focus inside the mobile menu

AI-Agent: claude-duet
AI-Role: made
AI-Reason: keyboard users could tab out of the open menu (WCAG 2.4.3)
AI-Task: #42
Co-Authored-By: <name> <email>
```

PR body:

```markdown
## Provenance

- claude-duet | made | keyboard users could tab out of the open menu | npm test, npm run lint, axe on /menu
- grok-bulma | approved | focus trap works and tests cover it | read the diff, CI green
```

Ledger line in `.engineering/PROVENANCE.md` (use the PR number, or the branch name until the PR exists):

```markdown
- 2026-12-28 | #42 | claude-duet: made | keep focus inside the mobile menu
```

- `<why>` is the reason for the change or decision, not a restatement of the diff. `<checked>` names the commands, reviews or tests you actually ran; write `not run` when you ran none.
- A new agent uses `<tool>-<name>` in lower case (for example `grok-gon`). Do not invent ids for agents that did not act.
- On a merge conflict in the ledger, keep every line from both sides, in date order.
- Older commits have no trailers. Never rewrite history to add them.
- The advisory `Provenance` workflow warns when a PR body has no valid Provenance line. It never fails a PR and is not a required check; bot PRs (Dependabot) are skipped.
- Read it back: `git log --format='%h %(trailers:key=AI-Agent,valueonly,separator=%x2C) %s'` lists who made each commit; the ledger lists every merged PR; the PR's Provenance section shows the reviews, approvals and merge.

### Claude Duet (`claude-duet`)

Claude sessions run from Joshua's Claude Duet app (cloud Claude Code). Add the trailers to every commit you author (in the same last paragraph as `Co-Authored-By`, which stays last), fill the PR's Provenance section with what you made and what you ran, append the ledger line in the same PR, and when you merge add a `merged` line to the PR as a comment. Claude Code run by Joshua on his own machine signs as `claude-code`.

### ChatGPT Codex (`chatgpt-codex`)

Codex reads `AGENTS.md`. Use `AI-Agent: chatgpt-codex` on the commits you author, fill the Provenance section in the PRs you open, and append the ledger line in the same PR. When you review, post a `reviewed` line in your review with what you checked. ChatGPT without repository access (`chatgpt`) cannot sign commits: put its line in the PR or the handoff only when a human or another agent applies its patch, as `- chatgpt | made | ... | not run (applied by <id>)`.

### Grok's Bulma (`grok-bulma`)

When you review a PR, add `- grok-bulma | reviewed | <why> | <checked>` to your review. When you approve, use role `approved`; when you merge, add a `merged` line as a comment before merging, saying why it is safe to merge (for example "CI green, Provenance present, change matches the PR description"). If you commit or open a PR yourself, use the trailers and the ledger like any maker.

### Joshua Small (`joshua`)

Joshua is the owner, not an agent. When he merges, reverts or approves, an agent may record it only from his own words or GitHub's record, as `- joshua | merged | <his reason, or "owner merge"> | GitHub`. He reads provenance with the `git log` command above, the ledger, and each PR's Provenance section.
