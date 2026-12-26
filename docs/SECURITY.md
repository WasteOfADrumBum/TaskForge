# Threat model: TaskForge

What this project protects, from whom, and how. Agents use it to calibrate security work: keep every control listed here, and do not add friction for threats marked accepted or out of scope. This repository is public: no secrets, environment values or details of unfixed weaknesses belong here.

## Reporting

There is no root `SECURITY.md` yet. Report a vulnerability privately through GitHub private vulnerability reporting on this repository, or email the owner (Joshua Small) through his GitHub profile. Do not open a public issue.

## System summary

- **Client:** React SPA (`client/`) on Vercel at https://taskforge-alpha-six.vercel.app, with security headers in `client/vercel.json`.
- **API:** Express 5 (`server/`) on Render's free plan (`render.yaml`, service `taskforge-api`, https://taskforge-api-rp2m.onrender.com), health `/health`, readiness `/ready`, source identity `/release`.
- **Data:** MongoDB Atlas free tier through Mongoose (users, tasks, projects, agents, runs, audit events, saved AI keys, knowledge, career, brand records).
- **Third parties:** Google and GitHub OAuth, Resend (reset email), Google Gemini API free tier (site key), the user's own provider (Anthropic, OpenAI, Google, xAI, Meta) on their key, and a local Ollama model reached from the user's browser.

## Assets

| Asset                                                                                                 | Why it matters                                                   |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| User tasks, projects, knowledge, resume and career data                                               | Private by design; cross-owner exposure is the worst failure     |
| Account credentials and sessions (bcrypt hashes, JWTs, reset tokens, OAuth identities)                | Account takeover                                                 |
| Saved AI provider keys                                                                                | Spend on the user's provider account                             |
| `JWT_SECRET`, `AI_KEY_ENCRYPTION_KEY`, OAuth secrets, `GEMINI_API_KEY`, `RESEND_API_KEY`, `MONGO_URI` | Forge sessions, open saved keys, abuse quotas, read the database |
| Free-tier quotas (Atlas storage, Gemini, Resend, Render hours)                                        | Exhaustion takes the site down; owner never pays                 |
| Repo, CI and deploy pipeline                                                                          | A malicious merge reaches production                             |

## Actors

- **Anonymous visitor:** can register, start a demo, request resets, and call every public route.
- **Signed-in user or demo visitor:** holds a valid JWT; may try to reach another owner's records or abuse AI and write limits.
- **Malicious content:** task notes, knowledge sources, supplied research text and model output that try to steer a model (prompt injection).
- **Compromised dependency or action:** npm package or GitHub Action in CI or the build.
- **Network attacker:** between browser, Vercel, Render and providers (TLS terminates at the platforms).

## Entry points and trust boundaries

- Browser to API: every `/api/*` route in `server/src/app.ts`; JSON bodies; `Authorization: Bearer` header.
- OAuth callbacks from Google and GitHub (`/api/auth/oauth/:provider/callback`) and the state cookie.
- Password reset links (token in the URL) and reset email.
- Model output from Gemini, keyed providers and the browser relay (`/api/runs/.../browser-result`), all untrusted.
- Stored user text that becomes model context (notes, knowledge, research sources).
- CI: pull requests from Dependabot and contributors; deploys from `main` to Vercel and Render.

## Threats and controls

| Threat                                               | Control                                                                                                                                                                                                      | Enforced in                                                                                                                                                       | Status                                                              |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Reading or changing another owner's records          | Every query scoped by `owner`; foreign id answers like a missing one; ids validated with `isObjectIdString`                                                                                                  | `server/src/services/*`, `server/src/utils/objectId.ts`, `server/integration/*.integration.ts`                                                                    | in place                                                            |
| Forged, expired or revoked session token             | `jwt.verify` with `JWT_SECRET`; token version checked against the account, fails closed on lookup errors                                                                                                     | `server/src/middleware/auth/index.ts`, `server/src/services/sessionService`                                                                                       | in place                                                            |
| Password guessing and credential stuffing            | 15 to 72 character policy, bcrypt, timing-equal login, per-account and site-wide request ceilings                                                                                                            | `server/src/controllers/authController`, `server/src/middleware/authRateLimit.ts`                                                                                 | partial (limits are in memory and per instance; see accepted risks) |
| Reset token theft or guessing                        | 256-bit token, stored as SHA-256, 30-minute TTL, single use; reset bumps the token version                                                                                                                   | `server/src/services/passwordResetService`                                                                                                                        | in place                                                            |
| OAuth CSRF or code injection                         | Signed HttpOnly `SameSite=Lax` state cookie with state and PKCE verifier; redirects refused on token exchange; one-time exchange tickets                                                                     | `server/src/services/oauthService`, `server/src/controllers/oauthController`                                                                                      | in place                                                            |
| Theft of saved AI keys from the database             | AES-256-GCM, random IV, owner and provider bound as associated data; key never logged or returned (last four only)                                                                                           | `server/src/services/aiKeyService/index.ts`                                                                                                                       | in place                                                            |
| Prompt injection through stored text or model output | System prompts mark context as untrusted data; structured output validated against a schema; no tools, URLs or code execution; every draft needs owner approval and approval does not change tasks           | `server/src/services/runService/execution.ts`, `server/src/services/researchService`, `server/src/services/groundedKnowledgeService`, `server/src/ai/provider.ts` | in place                                                            |
| Forged local-model results from the browser          | Relay body parsed strictly, size bounded, per-user rate limit; drafts marked as reported by the browser                                                                                                      | `server/src/ai/browserRelay.ts`, `server/src/routes/runRoutes`                                                                                                    | in place                                                            |
| SSRF through provider or logo URLs                   | Keyed providers use fixed HTTPS origins with `redirect: 'error'`; Ollama pinned to loopback for server use; brand logo URLs validated and never fetched                                                      | `server/src/ai/keyedProviders.ts`, `server/src/ai/ollama.ts`, `server/src/utils/brandLogoUrl.ts`                                                                  | in place                                                            |
| Quota and storage exhaustion                         | Hosted Gemini runs capped per account per hour and one at a time; demo body size and write caps; demo accounts expire and are cleaned up; connection tests limited per client                                | `server/src/services/runService/execution.ts`, `server/src/middleware/auth/index.ts`, `server/src/routes/aiRoutes`, `server/src/services/demoService`             | partial (counters reset on restart)                                 |
| XSS leading to token theft                           | React escaping; no raw HTML rendering of user text; `nosniff`, `frame-ancestors 'none'`, `object-src 'none'` headers                                                                                         | `client/vercel.json`, `client/src`                                                                                                                                | partial (no `script-src` CSP; token in `localStorage`)              |
| Stack traces or internals in errors                  | Last-resort handler returns `{ message }` only                                                                                                                                                               | `server/src/app.ts`                                                                                                                                               | in place                                                            |
| Cross-origin API abuse from other sites              | CORS allowlist from `CLIENT_ORIGIN`; API auth uses bearer tokens (the only cookie is the OAuth state cookie, scoped to `/api/auth/oauth`)                                                                    | `server/src/app.ts`                                                                                                                                               | in place                                                            |
| Malicious dependency or action                       | `npm ci` from lockfile; actions pinned to SHAs; `permissions: contents: read` or `{}`; `persist-credentials: false`; Dependabot weekly; audit gate with no production exceptions; vendored `deepmerge` patch | `.github/workflows/*.yml`, `.github/dependabot.yml`, `scripts/audit-gate.mjs`, `.github/audit-exceptions.json`, `vendor/deepmerge`                                | in place                                                            |
| Unreviewed change reaching production                | `main` requires a PR, the `quality` check, current base, resolved conversations; no force push                                                                                                               | `.github/main-protection.json` (applied in GitHub settings), `docs/delivery.md`                                                                                   | in place                                                            |
| Secret committed to the repo                         | `.env*` git-ignored; ModsPack secret scan over history (advisory)                                                                                                                                            | `.gitignore`, `.github/workflows/modspack.yml`                                                                                                                    | partial (scan is advisory)                                          |
| Test tooling touching real data                      | Integration and browser suites start their own loopback MongoDB and refuse other targets                                                                                                                     | `scripts/qa-runtime.mjs`, `scripts/run-integration.mjs`, `scripts/qa-startup.test.mjs`                                                                            | in place                                                            |

## Secrets and configuration

- **Render (API service):** `MONGO_URI`, `JWT_SECRET` (generated by the Blueprint), `CLIENT_ORIGIN`, `AI_KEY_ENCRYPTION_KEY`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `APP_URL`, `OAUTH_CALLBACK_BASE`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `AI_PROVIDER`, `DEMO_ACCOUNTS`, `DEMO_EMAIL`, `DEMO_PASSWORD`. Only some are declared in `render.yaml`; the rest are set in the Render dashboard.
- **Vercel (client):** `VITE_API_URL`, `VITE_LINKEDIN_URL` (public values baked into the bundle; never put a secret in a `VITE_` variable).
- **Local only:** `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_EMBEDDING_MODEL`, `PORT`; backup tooling reads `SOURCE_MONGO_URI`; tests use `TEST_MONGO_URI` and a fixed test `JWT_SECRET` in `server/jest.setup.ts`.
- **GitHub Actions:** CI needs no repository secrets.
- Templates: `server/.env.example`, `client/.env.example`.

## Accepted risks

- **JWT in `localStorage`, 7-day lifetime, stateless logout.** Simpler than cookie sessions for a split Vercel and Render deploy; password reset revokes older tokens. Review 2027-06.
- **In-memory rate limits.** Counters reset on restart and are not shared across instances; the auth limiters use account keys and site-wide ceilings instead of client IPs until Render's forwarded-header trust boundary is confirmed, so a flood can slow sign-ins for everyone for a short window. Acceptable on one free instance. Review 2027-06.
- **Hosted Gemini free tier may use submitted content.** Disclosed in the README and UI; users are told not to run hosted drafts on private data.
- **No security headers on the API itself.** It serves JSON only; the client carries the browser-facing headers.
- **Free-tier availability.** Cold starts and no keepalive by design ($0 cost).

## Out of scope

- Platform compromise of Vercel, Render, Atlas, Google, GitHub or Resend.
- Malware on a user's device or a hostile local Ollama install the user chose.
- Billing on a user's own provider key beyond the limits that provider enforces.
- Denial of service beyond the limits above (no paid WAF or CDN).

## Guidance for agents

- Free to change without extra review: copy, layout, tests, docs, rate limit numbers within the same design, new owner-scoped read features that reuse existing services.
- Never weaken: owner scoping on any query, `requireAuth` and token-version checks, the AES-GCM key sealing and associated data, the untrusted-context prompts and owner approval step, PKCE and signed OAuth state, reset token hashing and TTL, CI pinning, permissions and audit gate, the loopback-only test database guards. Never log or return a provider key, token or password. Core security changes need the owner's decision (`docs/delivery.md`).

## Review log

- 2026-12-26: first version, written from the code at `ee6478b`.
