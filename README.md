<p align="center">
  <img src="client/public/taskforge-logo.png" alt="TaskForge logo" width="320" />
</p>

<p align="center">
  <strong>A secure, full-stack task workspace — being built into a personal AI orchestration platform.</strong>
</p>

<p align="center">
  <a href="https://taskforge-alpha-six.vercel.app"><strong>Live demo</strong></a> ·
  <a href="docs/architecture.md">Architecture</a> ·
  <a href="docs/roadmap.md">Roadmap</a> ·
  <a href="docs/project-status.md">Status</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <a href="https://github.com/WasteOfADrumBum/TaskForge/actions/workflows/ci.yml"><img src="https://github.com/WasteOfADrumBum/TaskForge/actions/workflows/ci.yml/badge.svg?branch=main&event=push" alt="CI status" /></a>
</p>

---

## Overview

TaskForge is a production-deployed task management app built with React, TypeScript, Node.js, Express, and MongoDB. Users create an account, sign in, and manage their own private tasks with priorities, due dates, status tracking, search, and filters, starting each day from a task-driven Command Center.

It is also the foundation for a larger goal: a personal AI orchestration platform with agents, shared knowledge, and a daily command center. **Bounded Phase 2 drafts, review and explicit handoffs are built; shared knowledge/RAG and later automation remain planned.** See the [roadmap](docs/roadmap.md) for exactly what exists today.

> **Live demo:** https://taskforge-alpha-six.vercel.app
>
> The API runs on Render's free tier and sleeps when idle, so the first request after a quiet period can take up to a minute.

## Screenshots

Captured locally from the production-equivalent `3a8e3c5` release with synthetic tasks, projects, and agents. These are real application screens, not generated designs or production account data. Capture details are in [docs/images](docs/images/README.md).

**Command Center**: the daily brief, task metrics, today's priorities, and rule-based recommendations.

![Command Center](docs/images/command-center.png)

**Work**: create, filter, and move tasks through To Do, In Progress, and Done.

![Work page](docs/images/work.png)

| Landing page                                  | Sign in                           |
| --------------------------------------------- | --------------------------------- |
| ![Landing page](docs/images/landing-page.png) | ![Sign in](docs/images/login.png) |

| Projects                              | Workforce                                    |
| ------------------------------------- | -------------------------------------------- |
| ![Projects](docs/images/projects.png) | ![Agent Registry](docs/images/workforce.png) |

| Agent detail and assigned tasks               | Settings                              |
| --------------------------------------------- | ------------------------------------- |
| ![Agent detail](docs/images/agent-detail.png) | ![Settings](docs/images/settings.png) |

## Key features

- **Accounts and authentication.** Register and sign in with email and password. Passwords are hashed with bcrypt; sessions use signed JWTs.
- **Private, user-owned data.** Every task, project, and agent query on the server is scoped to the signed-in user. The API rejects cross-owner reads, edits, deletes, and task references; unit and real database tests cover these boundaries.
- **Task management.** Create, edit, and delete tasks with a title, description, status (to do / in progress / done), priority (low / medium / high), and due date.
- **Projects.** Group tasks into private projects (active / completed / archived). Each project has its own page with tasks, progress, and activity. Deleting a project keeps its tasks and simply unassigns them.
- **Search, filter, and sort.** Search by text, filter by status, priority, and assignee, and sort by created date, due date, or priority.
- **Command Center.** A daily brief with open, in-progress, completed, and overdue metrics, plus today's priorities, a completion summary, and recent task changes. Its "Recommended next" suggestions come from fixed rules over your tasks, are labeled "Rule based", and are not AI.
- **App shell.** A persistent sidebar and top bar (current section, date, refresh, New Task). On phones the sidebar becomes a drawer.
- **Session-expiration handling.** Expired or rejected sessions sign the user out cleanly and explain why (see below).
- **Dark-first theme.** A dark command-center look with teal, orange, and violet accents. Light and system modes are available on the Settings page.
- **Polished UI.** Landing page, auth pages, and workspace built with [OneSmallUI](https://github.com/WasteOfADrumBum/one-small-ui), my own accessible React component library (WCAG 2.2 AA, AAA color contrast); routes are lazy-loaded.
- **Agent Registry (Workforce).** Define private AI workers with a role, description, status (active / paused / disabled), skill tags, and permission identifiers, each with its own detail page. Task assignment shipped in PR #15, with matching client/API source identity verified under KAN-11. You can assign tasks to yourself or to an active agent, and see each agent's assigned and open tasks. Assignment records ownership and does not start a run. Owned run activity supports explicitly selected drafts, fixed context, lifecycle audit and manual handoffs; assignment alone executes nothing. KAN-19 adds owner draft approval/rejection on Agent Detail; approval records a decision without changing tasks.

## Tech stack

| Layer    | Technology                                                                              |
| -------- | --------------------------------------------------------------------------------------- |
| Frontend | React 19, TypeScript, Vite, OneSmallUI (`@onesmall/ui`), Redux Toolkit, React Router v7 |
| API      | Node.js 24, Express 5, TypeScript (ESM), Mongoose                                       |
| Database | MongoDB Atlas                                                                           |
| Auth     | bcrypt password hashing, JSON Web Tokens (`jsonwebtoken`)                               |
| Testing  | Vitest + Testing Library, Jest + supertest, Playwright + real MongoDB                   |
| Quality  | ESLint 9 (flat config), Prettier, TypeScript strict mode, `npm audit`                   |
| CI       | GitHub Actions                                                                          |
| Hosting  | Vercel (frontend), Render (API)                                                         |

## Architecture

```mermaid
flowchart LR
    User([User's browser]) --> Vercel["Vercel<br/>React SPA"]
    Vercel -- "REST + JWT" --> Render["Render<br/>Express API"]
    Render -- Mongoose --> Atlas[("MongoDB Atlas")]
```

- **Client** (`client/`): a React single-page app served by Vercel. It calls the API over HTTPS with `Authorization: Bearer <token>`.
- **API** (`server/`): an Express app layered as `routes → controllers → services → models`. Task, project, and agent routes require a valid JWT, and every resource query is filtered by owner.
- **Database:** MongoDB Atlas, accessed through Mongoose models for users, tasks, projects, and agents.

Full details, including the auth, deployment, and CI flows, are in [docs/architecture.md](docs/architecture.md).

## Authentication and sessions

1. On login, the API verifies the bcrypt password hash and returns a JWT signed with `JWT_SECRET`. Tokens expire after **7 days**.
2. The client stores the token in `localStorage` and sends it on every authenticated task, project, and agent request.
3. The API's `requireAuth` middleware rejects missing, malformed, wrongly signed, or expired tokens with `401`.
4. When an authenticated resource request gets a `401`, the client clears the token and all task, project, and agent data and returns to the login page with a "session expired" message.
5. A response that arrives after the user has logged out or logged in again is discarded, so an old request can never sign out a new session.
6. Protected pages also check the token's expiry before rendering. This is a UX check only; the server is always the authority.

Visitors can also press "Try the demo" on the home or sign-in page. The server creates a private, password-less account with sample tasks, projects, agents, goals and a made-up job search (skills, saved jobs, learning and a resume), and signs the visitor in for two hours. After that the session ends and a cleanup removes the account and everything in it, usually within half an hour. Nothing carries over to a real account. Demo sessions run simulation only (or a visitor's own key), cannot connect Google or GitHub, and are limited in how much they can write.

People can also sign in with Google or GitHub once the owner turns them on (see the [release runbook](docs/release-runbook.md#turn-on-google-and-github-sign-in)). That flow runs on TaskForge's own server and ends with the same JWT; an account made that way has no password until its owner sets one through "Forgot password?". Settings › Sign-in methods connects or disconnects them.

Logout is stateless: the client discards the token, and there is no refresh token. Completing a password reset signs out every earlier session: tokens carry the account's session version, and the server rejects one older than the account's current version.

## Testing and quality

The verified release has **875 unit tests, 3 fixture-safety tests, 16 real database/API cases, and 3 Chromium flows**, with a clean dependency audit. The [release evidence](docs/project-status.md#reproducible-critical-verification-kan-13-complete) links PR, CI, and live source checks.

```bash
npm test               # fast client (Vitest) + server (Jest) units
npm run test:qa-safety  # test fixture ownership/startup checks
npm run test:integration # isolated real MongoDB/API tests
npm run test:e2e        # local API + Chromium critical flows
npm run lint           # ESLint for both workspaces
npm run typecheck      # client + QA TypeScript; server types checked during build
npm run format:check   # Prettier
npm run build          # production builds for client and server
```

- Client tests cover task, project, and agent APIs, session expiration and stale requests, protected routes, resource utilities, and key components.
- Server tests cover auth, task, project, and agent routes, including input validation, owner boundaries, and rejection of missing, expired, forged, and malformed JWTs. Unit services are mocked, so the fast suite needs no database. Separate real MongoDB/API integration tests verify persisted round trips and ownership; Chromium smoke covers assignment, CRUD, sessions and mobile navigation using only fresh local data. See [isolated testing](docs/testing.md).
- [CI](.github/workflows/ci.yml) runs on every push and pull request to `main`: install → format check → lint → client/QA typecheck → unit tests → build (including server typecheck) → `npm audit` → fixture safety → real database integration → Chromium smoke. Main requires current PR CI and independent review before merge; see the [delivery policy](docs/delivery.md).

## Deployment

| Component | Platform      | Config                                     | Notes                                              |
| --------- | ------------- | ------------------------------------------ | -------------------------------------------------- |
| Frontend  | Vercel        | [`client/vercel.json`](client/vercel.json) | SPA rewrites; preview deployments on pull requests |
| API       | Render        | [`render.yaml`](render.yaml)               | Free web service; health check at `/health`        |
| Database  | MongoDB Atlas | `MONGO_URI` env var on Render              | Free tier                                          |

Production URLs:

- App: https://taskforge-alpha-six.vercel.app
- API: https://taskforge-api-rp2m.onrender.com
- API health: https://taskforge-api-rp2m.onrender.com/health
- Database readiness: https://taskforge-api-rp2m.onrender.com/ready

The [release walkthrough](docs/release-walkthrough.md) shows Jira → PR → tests/review → verified deployment. The [recovery runbook](docs/release-runbook.md) records source identity, cold starts, manual idle recovery, and backup limits. Free tiers do not guarantee unattended availability after months; no keepalive or paid service is added.

## Local development

**Prerequisites:** Node.js 24+ and npm 11+ (see [`.nvmrc`](.nvmrc)), and a MongoDB connection string (local MongoDB or a free Atlas cluster).

```powershell
git clone https://github.com/WasteOfADrumBum/TaskForge.git
cd TaskForge
npm install

Copy-Item server/.env.example server/.env   # then fill in MONGO_URI and JWT_SECRET
Copy-Item client/.env.example client/.env

npm run dev
```

`npm run dev` starts the client at http://localhost:5173 and the API at http://localhost:5000.

Optional demo data. This creates the demo user (or resets its password) and replaces **all of its tasks, projects, and agents**, so point `MONGO_URI` at a local or development database. Do not run it against production without explicit authorization:

```bash
npm --workspace server run seed:demo   # needs MONGO_URI, DEMO_EMAIL, DEMO_PASSWORD
```

## Environment variables

**Server** (`server/.env`, see [`.env.example`](server/.env.example)):

| Variable               | Required   | Purpose                                                                                                       |
| ---------------------- | ---------- | ------------------------------------------------------------------------------------------------------------- |
| `MONGO_URI`            | Yes        | MongoDB connection string                                                                                     |
| `JWT_SECRET`           | Yes        | Secret used to sign and verify JWTs                                                                           |
| `PORT`                 | No         | API port (default `5000`)                                                                                     |
| `CLIENT_ORIGIN`        | No         | Comma-separated CORS allowlist (default `http://localhost:5173`)                                              |
| `AI_PROVIDER`          | No         | Server provider selection; production stays disabled; simulation requires explicit selection                  |
| `OLLAMA_MODEL`         | Local only | Installed local model name; no automatic pull or hosted fallback                                              |
| `OLLAMA_BASE_URL`      | Local only | Loopback model service (default `http://127.0.0.1:11434`)                                                     |
| `GEMINI_API_KEY`       | No         | Site key for free mode's hosted model (Google Gemini API free tier); without it, only visitors' own keys work |
| `GEMINI_MODEL`         | No         | Gemini model id for hosted runs (default `gemini-3.1-flash-lite`)                                             |
| `APP_URL`              | No         | Public site address (https) used in reset links and as the return page after Google or GitHub sign-in         |
| `EMAIL_FROM`           | No         | Sender for reset email, e.g. `TaskForge <no-reply@example.com>`                                               |
| `RESEND_API_KEY`       | No         | Resend API key for reset email; reset email is off without it                                                 |
| `OAUTH_CALLBACK_BASE`  | No         | Public API address (https) that Google and GitHub send people back to; sign-in with them is off without it    |
| `GOOGLE_CLIENT_ID`     | No         | Google OAuth client ID; "Continue with Google" is off without it and its secret                               |
| `GOOGLE_CLIENT_SECRET` | No         | Google OAuth client secret                                                                                    |
| `GITHUB_CLIENT_ID`     | No         | GitHub OAuth app client ID; "Continue with GitHub" is off without it and its secret                           |
| `GITHUB_CLIENT_SECRET` | No         | GitHub OAuth app client secret                                                                                |
| `DEMO_ACCOUNTS`        | No         | Set to `off` to turn off "Try the demo" (on by default)                                                       |
| `DEMO_EMAIL`           | Seed only  | Demo account email for `seed:demo`                                                                            |
| `DEMO_PASSWORD`        | Seed only  | Demo account password for `seed:demo`                                                                         |

**Client** (`client/.env`, see [`.env.example`](client/.env.example)):

| Variable            | Required | Purpose                                        |
| ------------------- | -------- | ---------------------------------------------- |
| `VITE_API_URL`      | No       | API base URL (default `http://localhost:5000`) |
| `VITE_LINKEDIN_URL` | No       | LinkedIn link shown in the footer              |

Never commit real `.env` files; `.env*` is git-ignored except the `.env.example` templates and the non-secret `client/.env.test`.

## Free mode: hosted AI, your own key, and simulation

Run drafts can use three modes, always chosen explicitly on the run page. None runs on its own, and every draft still waits for human approval.

- **Simulation:** canned output from no model, labelled as simulation everywhere. It always works, so the AI features can be tried with nothing set up.
- **Hosted model (free tier):** when the server has `GEMINI_API_KEY`, drafts run on Google's Gemini API free tier through the same permission, audit and approval checks as local runs. Each account gets 10 hosted runs an hour on the site's key, so one visitor can't use up the shared quota. Site-key runs go one at a time across the site (a second one at the same moment is told to try again), and the hourly count resets when the API restarts. Make the key in a Google Cloud project with no billing account, so usage can never be charged.
- **Your own provider and key (KAN-85):** under **Settings → AI provider**, anyone signed in can choose Claude (Anthropic), ChatGPT (OpenAI), Gemini (Google), Grok (xAI) or Muse (Meta), US companies only by design, add that company's API key, press **Test connection** (it lists the models the key can use and spends nothing) and pick a model. A key can be **saved**, encrypted on the server with AES-256-GCM under `AI_KEY_ENCRYPTION_KEY` and bound to the account and provider, or kept for **this tab only** in `sessionStorage`. The server never logs a key or sends it back; Settings shows only the provider, the last four characters and the date, with a delete button. Runs on your own key go through the same permission, audit and approval checks (a refusal, such as a missing key, is audited too), get up to 60 seconds, are billed to you by that company, and don't count against the site's hourly limit. The server applies the saved choice even when the page sends none, so Simulation only in Settings means no hosted run. The run page and the approval panel name the provider that wrote each draft. Errors say what to fix: a model the key can't use, an account without credit or billing, or an answer that was cut off. Without `AI_KEY_ENCRYPTION_KEY`, keys can only be kept in the tab. Demo accounts can't save or test keys, and connection tests are also limited per visitor address.
- **A local model on your own computer (KAN-86):** choose **Local model on your computer (Ollama)** under **Settings → AI provider**. Follow the steps to install Ollama, pull a model such as `llama3.2`, and set `OLLAMA_ORIGINS` to the site's address. Then press **Test connection** and pick a model. The browser runs each draft on Ollama at `127.0.0.1` and sends the answer back for review: free, with no AI company involved, and the server never reaches your computer. Keep the page open while a draft runs. Chrome and Edge may ask to let the site reach local devices; Safari and Brave may block it. The run page and the approval panel mark these drafts as reported by your browser, since the server did not run the model.

Hosted runs send the task's text, plus project notes if you include them, to Google. On Google's free tier, Google may use that content to improve its products, so don't run hosted drafts on private or confidential information. Grounded knowledge answers stay local-only because they need the pinned local embedding model. See [AI provider contract](docs/ai-provider.md#free-mode-kan-83).

## $0-extra-cost architecture

TaskForge is designed to run with **no recurring infrastructure or API cost**. Every service is on a free tier (Vercel, Render, MongoDB Atlas, GitHub Actions), and the tradeoffs — such as Render cold starts — are accepted and designed around rather than paid away.

The server provider contract supports chat and validated structured output with an explicit embeddings capability. Production execution defaults to disabled; canned simulation must be selected explicitly and is labelled as using no model. The local Ollama adapter supports explicitly configured developer inference; production stays disabled for it and no paid provider is implemented. [Free mode](#free-mode-hosted-ai-your-own-key-and-simulation) adds an opt-in hosted model on Google's free tier. KAN-18 adds server draft permissions and audit; KAN-19 adds exact-draft owner review; run execution controls remain later Phase 2 work. See [provider behavior](docs/ai-provider.md) and [Phase 2](docs/phases/phase-2-ai-workforce.md).

## Roadmap and status

- [Roadmap](docs/roadmap.md): the source of truth for what is complete, in progress, and planned across all phases.
- [Project status](docs/project-status.md): the current checkpoint, production URLs, and latest validation results.
- [Changelog](CHANGELOG.md): notable changes.

**Phase 1 — Stabilize TaskForge** is complete: the app is live, verified in production, and on free-tier infrastructure. **Phase 2 — AI Workforce** is complete and owner-accepted (2026-10-08): registry, runs, human approval, provider abstraction and bounded starter workflows. Work + Projects, the Agent Registry, task assignment, and the approved security/reliability checks are shipped. KAN-13 added required real database and browser verification in PR #23; both live release identities matched `3a8e3c5`. Owned queued run records and private state transitions are implemented under KAN-17. KAN-18 permission/audit safeguards are shipped. Human review, full run/activity UI, explicit handoffs, Chief of Staff and supplied-source Research are shipped. KAN-26 shipped Developer plans/code as unexecuted text (PR #36, `13d34d1`); [closure evidence and remaining limits](docs/phases/phase-2-ai-workforce.md#closure-summary-2026-10-08) are recorded. Phases3–8 are not approved. Production real inference is disabled; simulation is an explicit labelled choice, and actual inference stays developer-local.

## About this project

TaskForge is a portfolio project by [Joshua Small](https://github.com/WasteOfADrumBum), built to show senior-level, end-to-end engineering in the open:

- full-stack TypeScript with a clear layered API and enforced data-ownership boundaries;
- tested behavior, including security edge cases such as expired and forged tokens;
- CI, cloud deployment, and documented architecture;
- a deliberate, cost-aware path toward practical AI features with human-in-the-loop control.

## License

Released into the public domain under [The Unlicense](LICENSE).
