# Design principles: TaskForge

How this product looks, reads and behaves. Agents read this before UI work.

## Principles

1. **Honest UI.** Every AI surface says what produced it: "Rule based" for Command Center suggestions, "Simulation" for canned output, the provider name on drafts, "reported by your browser" for local Ollama drafts. Rules out copy or visuals that imply AI where there is none.
2. **Reuse OneSmallUI first.** Build from `@onesmall/ui` components and tokens. Rules out a second component library, hand-rolled controls that duplicate OneSmallUI, and hex values in components.
3. **Dark-first command center.** Dark is the default color mode; light and system modes stay available in Settings. Rules out designs that only work in one mode.
4. **Calm, dense, readable.** Work views favor scannable lists, badges and metrics over decoration. Rules out ornamental animation and layout that hides task data.
5. **Follow Jira and existing patterns.** No Figma or design-generation workflow for this repo (`CLAUDE.md`, owner direction 2026-10-06).

## Visual language

- **Source of truth:** `client/src/assets/theme/onesmall-theme.css` maps TaskForge's palette to OneSmallUI `--os-*` tokens for light and dark: teal primary, orange secondary, violet accent, near-black dark surfaces. `onesmall-theme.test.ts` enforces 7:1 for every text pair and 3:1 for every boundary.
- **Components and utilities:** `@onesmall/ui` 0.6.0, pinned exactly in `client/package.json`; `os-*` utility classes (`os-text-muted`, `os-m-0`, `os-mb-*`).
- **App-wide classes:** `client/src/styles/app.css` (`tf-panel`, `tf-h1` to `tf-h3`, `tf-callout-danger`, `tf-quiet-link`, `tf-icon-inline`). Anything else goes in a co-located `Name.module.css` using `var(--os-*)`.
- **Type:** self-hosted Figtree (`client/public/fonts/`, OFL). OneSmallUI styles bare `h1` to `h6`, `p` and `a`, so headings get a `tf-h*` class plus spacing utilities.
- **Icons:** `@onesmall/ui/icons` (decorative unless given a `label`). `react-icons` remains only for icons not yet moved; GitHub, Google and LinkedIn logos are planned as local SVGs.
- **Motion:** minimal; components with transitions honor `prefers-reduced-motion` (for example `TaskCard.module.css`, `Landing.module.css`).
- **Guard:** ModsPack's design gate (`modspack.config.json`, `.claude/guardrail-mods/design-guardrail.json`) checks UI files against the theme; mark an intended literal with `guardrail-ignore (design)`.

## Components and patterns

- **Shell:** `components/layout/AppShell` owns `Sidebar` (a drawer below `lg`), `TopBar` and data loading. Pages read from Redux; they do not fetch on mount.
- **Navigation:** routes are lazy-loaded in `App.tsx`; `components/work/WorkTabs` switches Tasks and Projects. Use `LinkButton` and `RouterLink` from `components/ui/links.tsx` for client-side links.
- **Forms:** OneSmallUI `Field`, `Input`, `Select`, `Button`, `Dialog`. Destructive actions use `components/common/ConfirmDeleteButton.tsx`.
- **Feedback:** `toaster.create` from `components/ui/toaster.tsx`; request states via `components/ui/RequestFeedback.tsx` and `hooks/useDelayedRequest.ts`. Login, register and `AppShell` explain cold starts of the sleeping Render API.
- **Empty and error states:** OneSmallUI `EmptyState` and `Alert` (wrapped in `components/common/EmptyState.tsx`); `MetricCard` and `SectionHeader` for dashboards.
- **Session expiry:** a rejected token signs the user out and the login page explains why; never show `SessionExpiredError` as a normal error.
- **Logic stays out of components:** filtering, sorting and summaries in `utils/tasks.ts`; Command Center rules in `utils/commandCenter.ts`; due dates through `utils/dates.ts`.

## Content voice

- Plain, direct, second person ("your tasks"). Short labels, sentence case.
- Errors say what to fix (a model the key can't use, an account without credit, an answer cut off).
- Say "draft", "review", "approve"; avoid "autonomous", "smart" or "AI-powered" for rule-based features.
- Never promise availability the free tier can't give; say the API may take up to a minute to wake.

## Accessibility bar

- WCAG 2.2 AA minimum, including screen reader support: semantic landmarks and headings, keyboard operation, visible focus, 320 px reflow and 200% zoom, reduced motion.
- Stricter here: text contrast held to 7:1 (AAA) and boundaries to 3:1 by `client/src/assets/theme/onesmall-theme.test.ts`. OneSmallUI itself targets WCAG 2.2 AA with AAA color contrast.
- How it is checked:
  - `npm run test:e2e:a11y` runs `e2e/a11y.spec.ts` (axe-core with `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` tags) on every Phase 1 to 7 route, signed out and signed in, at 1280 px and 390 px, plus focus-order checks. Required in CI.
  - Component tests with Testing Library query by role and label.
  - Manual keyboard-only and screen reader passes on changed flows; axe passing is not full conformance (the spec says so).

## Non-goals

- A light-first or marketing-style redesign; decorative illustration or heavy motion.
- Figma mockups or generated designs as merge gates.
- Presenting rule-based or simulated output as AI.
