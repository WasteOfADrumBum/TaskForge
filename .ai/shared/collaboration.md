<!-- Managed by One Small Engineering (one-small-engineering/ai-standards 1.2.0). Do not edit: put project rules in .ai/project.md. ose ai sync refreshes this file only while it is unmodified. -->

# Multi-agent collaboration and handoffs

## Core rules

- Roles: Architect (assess, design, plan), Developer (build), QA (test, accessibility, regression), Reviewer (review, security, acceptance).
- Parallel agents only on independent work, never on the same files; use worktrees or branches where supported, otherwise run the roles in sequence with the same checks.
- No agent approves its own work. Hand off with done, remaining, branch and commit, checks and results, blockers and the next step; follow the project's continuity contract if it has one.
- Keep the handoff current: any PR with a meaningful change (feature, fix, decision, new blocker or owner step) also refreshes the project's checkpoint, `.engineering/state.json`, which regenerates `.engineering/HANDOFF.md` and `STATUS.md`. Start every session by reading `.engineering/HANDOFF.md`. A repository without `.engineering/` gets the continuity install first.

## Details

- The Architect's plan names files and owners per role before parallel work starts.
- Merge parallel results one at a time, re-running checks after each.
- A previous agent's notes are claims to check against the repository, not verified facts.
- The contract is `standards/agent-continuity.md` in this hub. Write checkpoints with `scripts/state/cli.mjs checkpoint`, or edit `state.json` by the schema, bump `revision` and regenerate both views. `HANDOFF.md` is for any tool: Codex, Copilot and Gemini read it from the repository; paste it into ChatGPT or Grok.
- A handoff lists the open owner steps (things only Joshua Small can do, with where to do them), what is next, who is on it, and known blockers. It never records an approval or verification on his behalf.
