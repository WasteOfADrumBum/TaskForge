<!-- Managed by One Small Engineering (one-small-engineering/ai-standards 1.1.0). Do not edit: put project rules in .ai/project.md. ose ai sync refreshes this file only while it is unmodified. -->

# Project context docs and verification

## Core rules

- Read the project's context docs before working in their area: `docs/PRODUCT.md` before changing behavior, scope or copy; `docs/DESIGN.md` before UI work; `docs/SECURITY.md` (the threat model) before touching auth, data, secrets, input handling, CI or dependencies.
- Calibrate security work to `docs/SECURITY.md`: never weaken a control it lists, and do not add friction for a threat it marks accepted or out of scope. A change that adds an asset, entry point or trust boundary updates the threat model in the same PR.
- Before reporting a change as done, follow `.claude/skills/verify/SKILL.md` (any agent can read it) and report each step as passed, failed or not run.
- In public repositories these docs are public: no secrets, environment values, internal hostnames or step-by-step details of an unfixed weakness. Report those privately instead.
- If a doc is still a starter, is missing, or contradicts the code, say so, follow the code and the owner's instructions, and propose the doc fix.

## Details

- `ose ai sync` creates these four files once from starters when they are missing and never changes them afterwards: they belong to the project, like `.ai/project.md`.
- `docs/PRODUCT.md`: who the product is for, ranked principles that settle trade-offs, scope, the quality bar and decisions not to reopen.
- `docs/DESIGN.md`: visual language, the design system or tokens to reuse, interaction patterns, content voice and the accessibility bar (at least WCAG 2.2 AA, including screen reader support).
- `docs/SECURITY.md`: what is protected, from whom, entry points and trust boundaries, controls with where they are enforced, accepted risks and out-of-scope threats. The root `SECURITY.md`, where it exists, stays the GitHub vulnerability reporting policy; the threat model links to it.
- `.claude/skills/verify/SKILL.md`: the exact commands this project runs (lint, types, tests, build, end-to-end, accessibility) and how to check the live deployment. Claude Code loads it as a skill; other agents read it as a checklist.
- A threat model is an engineering tool, not a compliance artifact: keep it short, true to the code, and dated.
