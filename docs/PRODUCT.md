# Product principles: TaskForge

What this product is for and how to decide when goals compete. Agents read this before changing behavior, scope or copy.

## Purpose

- TaskForge is a private task workspace (tasks, projects, a daily Command Center) that is growing into a personal AI orchestration platform: an Agent Registry, owner-reviewed AI drafts, private knowledge and cited answers.
- Audience: Joshua Small first (it runs his own work), then visitors and hiring managers who use the live demo at https://taskforge-alpha-six.vercel.app or read the public repo as a portfolio piece.
- The job it does: keep each user's work private and organized, and let AI help only through drafts a person approves.

## Principles

Ranked: when two conflict, the higher one wins.

1. **Owner data stays private.** Every resource query is scoped to the signed-in owner, and a foreign record gets the same response as a missing one. No feature, demo shortcut or AI context may cross that line.
2. **A human approves every AI result.** Drafts never run on their own, assignment executes nothing, and approving a draft records a decision without changing tasks. This beats convenience and automation.
3. **$0 extra recurring cost.** Free tiers only (Vercel, Render, MongoDB Atlas, GitHub Actions, Gemini free tier, local Ollama). Cold starts and limits are designed around, not paid away. New cost needs the owner's explicit approval.
4. **Docs never overstate.** `docs/roadmap.md` is the source of truth; a feature is COMPLETE only when implemented and validated. Rule-based output is labelled "Rule based", simulation is labelled as using no model.
5. **Accessible for everyone.** WCAG 2.2 AA minimum with screen reader support, AAA text contrast in the theme (see `docs/DESIGN.md`).
6. **Provider-neutral AI.** All AI goes through the provider abstraction (`server/src/ai/provider.ts`); never hard-wire one paid provider. Hosted providers are US companies only by design.

## Scope

- In scope:
  - Accounts: email and password, Google and GitHub sign-in on TaskForge's own server, password reset by email, short-lived demo accounts.
  - Tasks, projects, search, filters, Command Center metrics and rule-based recommendations.
  - Agent Registry, task assignment, owned runs with permissions, audit, handoffs, owner approval.
  - AI modes chosen per run: simulation, hosted Gemini free tier, the user's own provider key (saved encrypted or tab-only), or a local Ollama model reached from the browser.
  - Phase 3 knowledge (private storage, keyword and local semantic retrieval, cited Ask TaskForge answers); Phases 4 to 7 work as listed in `docs/roadmap.md`.
- Out of scope (and why):
  - Phase 8 self-development (TaskForge editing its own code): PLANNED in `docs/roadmap.md` and not approved.
  - Autonomous execution, scheduled runs or agents changing tasks without approval: conflicts with principle 2.
  - Paid infrastructure, keepalives or paid APIs on the site's account: conflicts with principle 3.
  - Non-US AI providers: owner decision.

## Quality bar

- CI (`.github/workflows/ci.yml`) green on the exact head: format, lint, typecheck, unit tests, build, audit gate, fixture safety, real database integration, backup drill, Chromium smoke and the axe sweep.
- New behavior has tests next to the code; owner-boundary changes have negative tests (foreign ids, forged or expired tokens).
- `docs/roadmap.md`, `docs/project-status.md` and `CHANGELOG.md` (Unreleased) are updated when behavior changes.
- After merge, the live client `/release.json` and API `/release` serve the merged commit.

## Decisions already made

- Own auth instead of a hosted identity vendor (owner prefers building in-house); OAuth runs on TaskForge's server and ends in the same JWT.
- JWT in `localStorage`, 7-day lifetime, stateless logout; password reset bumps the account's token version to sign out older sessions.
- Production real inference on the site key is limited to the Gemini free tier (10 runs per account per hour, one at a time site-wide); everything else is the user's own key or local.
- Product UI follows Jira tickets and existing TaskForge patterns; no Figma or design-generation workflow for this repo (owner direction, 2026-10-06, in `CLAUDE.md`).
- UI is OneSmallUI (`@onesmall/ui`, pinned exactly); no second UI framework.
- Audit exceptions only for dated, owner-approved, development-only entries in `.github/audit-exceptions.json`.

## Open questions

- Phase 3 closure: owner acceptance in KAN-27 is still pending (`docs/project-status.md`).
- Delivery docs reference Jira project KAN as the tracker. Is Jira still the tracker, or should `docs/delivery.md` point elsewhere?
- Phase 8: what repo access and safeguards would the owner accept, if any?
- A real production export and verify with the KAN-53 backup tool is an owner step and is not yet recorded (`docs/project-status.md`).
