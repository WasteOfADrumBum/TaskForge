---
name: verify
description: Verifies a TaskForge change end to end (format, lint, types, unit, integration, browser and axe checks, build, manual accessibility, and the live Vercel and Render deploys); use after any code, content or config change and before opening or merging a pull request.
---

# Verify a change to TaskForge

Run the steps that apply to the change, from the repo root. Report each as passed, failed or not run (with the reason), quoting the command and its summary line. Never skip or weaken a check to get green. CI (`.github/workflows/ci.yml`, job `quality`) runs the automated parts of steps 1 to 5 on every PR and push to `main`.

1. **Install:** Node 24 and npm 11 (`.nvmrc`). Run `npm ci`.
2. **Static checks:**
   - `npm run format:check` (Prettier; CI fails on it, fix with `npm run format`)
   - `npm run lint` (ESLint for client, server, `scripts`, `e2e`)
   - `npm run typecheck` (client and QA config; the server is type checked inside its build)
3. **Tests:** add or update a test next to the changed code (`*.test.ts(x)`).
   - `npm test` (client Vitest, then server Jest)
   - `npm run test:qa-safety` (fixture ownership and startup guards)
   - `npm run test:integration` (real API against a loopback MongoDB the runner starts; never point it at another database)
   - `npm run test:backup-drill` (backup export and isolated restore drill)
   - `node scripts/audit-gate.mjs` (dependency audit; exceptions only in `.github/audit-exceptions.json`)
   - Single file: `npm --workspace client run test -- <path>` or `npm --workspace server run test -- <pattern>`
4. **UI and accessibility:**
   - `npx playwright install --with-deps chromium` once, then
   - `npm run test:e2e` (all `e2e/*.spec.ts` except the axe sweep, `playwright.config.ts`, guarded local API and client on 127.0.0.1:5174)
   - `npm run test:e2e:a11y` (`e2e/a11y.spec.ts` with `playwright.a11y.config.ts`: axe WCAG 2.2 A and AA tags on every route, signed out and in, desktop and phone)
   - Manual keyboard-only pass of the changed flow (Tab order, visible focus, Escape closes dialogs, no traps) and a screen reader pass (NVDA, VoiceOver or TalkBack: names, roles, live feedback). List them as not run if you could not do them.
   - Theme or color changes: `client/src/assets/theme/onesmall-theme.test.ts` must stay green (7:1 text, 3:1 boundaries).
5. **Build:** `npm run build` (client Vite build, server `tsc --noEmit && tsup`).
6. **Live deployment:**
   - Client: Vercel builds a preview for each PR branch (link in the PR's Vercel check or comment). A preview may talk to the production API; do not write data from it unless the ticket allows.
   - API: Render service `taskforge-api` (`render.yaml`) deploys from `main` after merge; there is no PR preview for the API.
   - After merge, watch the `CI` run on `main`, then check:
     - https://taskforge-alpha-six.vercel.app loads and `/release.json` shows the merge commit
     - https://taskforge-api-rp2m.onrender.com/health returns `{"status":"ok"}` (first call may take up to a minute)
     - https://taskforge-api-rp2m.onrender.com/ready returns `ready`
     - https://taskforge-api-rp2m.onrender.com/release shows the merge commit
   - Production checks are read-only unless an approved ticket says otherwise.

## Report format

```
Verify: TaskForge @ <short sha>
1 Install         passed | failed | not run (<reason>)  `npm ci`: <summary line>
2 Static checks   ...  `npm run format:check`, `npm run lint`, `npm run typecheck`: <summary>
3 Tests           ...  `npm test`: <N passed>; `npm run test:integration`: <summary>; audit: <summary>
4 UI and a11y     ...  `npm run test:e2e`: <summary>; `npm run test:e2e:a11y`: <summary>; keyboard: <result>; screen reader: <result>
5 Build           ...  `npm run build`: <summary>
6 Live            ...  preview <url or none>; /release.json <sha>; /health; /ready; /release <sha>
```
