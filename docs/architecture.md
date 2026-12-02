# TaskForge Architecture

How TaskForge is built and deployed **today**. Planned AI features are not shown here; see the [roadmap](roadmap.md).

## System overview

```mermaid
flowchart LR
    User([User's browser])

    subgraph Vercel["Vercel (free)"]
        SPA["React SPA<br/>Vite build of client/"]
    end

    subgraph Render["Render (free)"]
        API["Express API<br/>taskforge-api"]
    end

    subgraph Atlas["MongoDB Atlas (free)"]
        DB[("users + tasks + projects + agents")]
    end

    User -- "HTTPS" --> SPA
    SPA -- "HTTPS REST<br/>Authorization: Bearer JWT" --> API
    API -- "Mongoose" --> DB
```

| Piece    | Where         | What it does                                                                                                                                                                                                  |
| -------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend | `client/`     | React 19 SPA. Renders pages, holds auth, task, project, and agent state in Redux, calls the API.                                                                                                              |
| API      | `server/`     | Express 5 REST API. Auth, validation, and owner-scoped task, project, and agent CRUD.                                                                                                                         |
| Database | MongoDB Atlas | Stores `users` (email, bcrypt hash), `projects`, `tasks`, and `agents`. Projects, tasks, and agents carry an `owner` user id; a task may reference one of its owner's projects and one of its owner's agents. |

## Frontend

- UI: [OneSmallUI](https://github.com/WasteOfADrumBum/one-small-ui) (`@onesmall/ui`, pinned exactly), styled through `--os-*` tokens. TaskForge's palette is `client/src/assets/theme/onesmall-theme.css`; app-wide classes are `client/src/styles/app.css`; page-specific styles are co-located CSS modules.
- Built with Vite and served by Vercel as static files. `client/vercel.json` rewrites every path to `index.html` so client-side routes like `/home` work on refresh.
- Routing (React Router v7) with lazy-loaded pages:
  - Public: `/` (landing), `/login`, `/register`, `/forgot-password`, `/reset-password`.
  - Authenticated: `/home` (Command Center), `/work` (tasks), `/work/projects` (projects), `/work/projects/:id` (project detail), `/workforce` (Agent Registry), `/workforce/:id` (agent detail), `/progress` (progress analytics), `/reviews` (daily and weekly reviews), `/goals`, `/career` (skills, saved jobs and skill gaps), `/learning` (learning roadmap), `/brand` (Brand Studio), and `/settings`. All of them sit behind `ProtectedRoute` inside a shared `AppShell` layout.
- The `AppShell` provides the sidebar (a drawer below the `lg` breakpoint), the top bar, and the skip-to-content link. It loads the user's tasks, projects, and agents once per session; the top bar's refresh action reloads all three.
- State (Redux Toolkit): an `auth` slice (token, sessionVersion, loading, error), a `tasks` slice (items, loading, error, loaded), a `projects` slice (items, loading, error, loaded), and an `agents` slice (items, loading, error, loaded). Every data slice resets on logout and on session expiry. When a project or an agent is deleted, the tasks slice unassigns its tasks locally, mirroring the server. Agent workload counts are derived from the tasks slice; there is no separate endpoint. Counts and empty states appear only after a successful task load; pending or failed loads show unknown assignment state and safe deletion wording.
- API layer (`client/src/api/`): plain `fetch`. Task, project, and agent calls go through `authenticatedFetch`, which handles `401` responses and stale requests. Shared helpers live in `api/http.ts`.
- The API base URL comes from `VITE_API_URL` at build time.

## API

Request flow inside the Express app:

```mermaid
flowchart LR
    Req[HTTP request] --> CORS[CORS allowlist] --> JSON[JSON body parser] --> Router
    Router -- "/api/auth/*" --> AuthC[authController]
    Router -- "/api/tasks/*" --> RA[requireAuth] --> TaskC[taskController]
    Router -- "/api/projects/*" --> RP[requireAuth] --> ProjC[projectController]
    AuthC --> AuthS[authService] --> UserM[(User model)]
    TaskC --> TaskS["taskService<br/>(every query filtered by owner)"] --> TaskM[(Task model)]
    TaskC -- "project ownership check" --> ProjS
    TaskC -- "agent ownership + status check" --> AgentS
    ProjC --> ProjS["projectService<br/>(every query filtered by owner)"] --> ProjM[(Project model)]
    ProjS -- "unassign tasks on delete" --> TaskM
    Router -- "/api/agents/*" --> RG[requireAuth] --> AgentC[agentController]
    AgentC --> AgentS["agentService<br/>(every query filtered by owner)"] --> AgentM[(Agent model)]
    AgentS -- "unassign tasks on delete" --> TaskM
```

| Endpoint                                 | Auth | Purpose                                                                           |
| ---------------------------------------- | ---- | --------------------------------------------------------------------------------- |
| `GET /`                                  | No   | Plain-text "API is running" page                                                  |
| `GET /health`                            | No   | Liveness check used by Render                                                     |
| `POST /api/auth/register`                | No   | Create an account                                                                 |
| `POST /api/auth/login`                   | No   | Verify credentials, return a JWT                                                  |
| `POST /api/auth/logout`                  | No   | Stateless acknowledgement                                                         |
| `POST /api/auth/forgot-password`         | No   | Email a one-time reset link (same reply for every address; 503 when email is off) |
| `POST /api/auth/reset-password`          | No   | Set a new password with a valid reset token                                       |
| `POST /api/auth/demo`                    | No   | Create a private two-hour sample workspace and return its JWT                     |
| `GET /api/auth/providers`                | No   | Which of Google and GitHub sign-in are turned on                                  |
| `GET /api/auth/oauth/:provider/start`    | No   | Start Google or GitHub sign-in (or, with a link ticket, connecting one)           |
| `GET /api/auth/oauth/:provider/callback` | No   | Provider return; checks state and PKCE, signs in or links, redirects to the app   |
| `POST /api/auth/oauth/link/complete`     | JWT  | Confirm a finished connect flow from the tab that started it                      |
| `POST /api/auth/oauth/exchange`          | No   | Trade the one-time code from the redirect for a JWT                               |
| `POST /api/auth/oauth/:provider/link`    | JWT  | One-time ticket to connect a provider to the signed-in account                    |
| `GET /api/auth/identities`               | JWT  | Sign-in methods: password set or not, connected providers                         |
| `DELETE /api/auth/identities/:provider`  | JWT  | Disconnect a provider (never the last way to sign in)                             |
| `GET /api/tasks`                         | JWT  | List the signed-in user's tasks                                                   |
| `POST /api/tasks`                        | JWT  | Create a task owned by the user                                                   |
| `PATCH /api/tasks/:id`                   | JWT  | Update one of the user's tasks                                                    |
| `DELETE /api/tasks/:id`                  | JWT  | Delete one of the user's tasks                                                    |
| `GET /api/projects`                      | JWT  | List the signed-in user's projects                                                |
| `POST /api/projects`                     | JWT  | Create a project owned by the user                                                |
| `GET /api/projects/:id`                  | JWT  | Get one of the user's projects                                                    |
| `PATCH /api/projects/:id`                | JWT  | Update one of the user's projects                                                 |
| `DELETE /api/projects/:id`               | JWT  | Delete a project; its tasks become unassigned                                     |
| `GET /api/agents`                        | JWT  | List the signed-in user's agents                                                  |
| `POST /api/agents`                       | JWT  | Create an agent definition owned by the user                                      |
| `GET /api/agents/:id`                    | JWT  | Get one of the user's agents                                                      |
| `PATCH /api/agents/:id`                  | JWT  | Update one of the user's agents                                                   |
| `DELETE /api/agents/:id`                 | JWT  | Delete an agent; its tasks become unassigned                                      |
| `GET /api/reviews`                       | JWT  | List the user's recent daily and weekly reviews                                   |
| `PUT /api/reviews/:kind/:period`         | JWT  | Save (create or replace) one review                                               |
| `GET /api/goals`                         | JWT  | List the user's goals                                                             |
| `POST /api/goals`                        | JWT  | Create a goal owned by the user                                                   |
| `PATCH /api/goals/:id`                   | JWT  | Update one of the user's goals                                                    |
| `DELETE /api/goals/:id`                  | JWT  | Delete one of the user's goals                                                    |
| `GET /api/skills`                        | JWT  | List the user's skills inventory                                                  |
| `POST /api/skills`                       | JWT  | Add a skill (one per name)                                                        |
| `PATCH /api/skills/:id`                  | JWT  | Rename a skill or change its level                                                |
| `DELETE /api/skills/:id`                 | JWT  | Remove a skill                                                                    |
| `GET /api/jobs`                          | JWT  | List the user's saved jobs                                                        |
| `POST /api/jobs`                         | JWT  | Save a job by hand                                                                |
| `PATCH /api/jobs/:id`                    | JWT  | Update a saved job                                                                |
| `DELETE /api/jobs/:id`                   | JWT  | Delete a saved job                                                                |
| `GET /api/learning`                      | JWT  | List the user's learning roadmap                                                  |
| `POST /api/learning`                     | JWT  | Add a learning item owned by the user                                             |
| `PATCH /api/learning/:id`                | JWT  | Update one of the user's learning items                                           |
| `DELETE /api/learning/:id`               | JWT  | Delete one of the user's learning items                                           |
| `GET /api/resume`                        | JWT  | Get the user's resume, or null                                                    |
| `PUT /api/resume`                        | JWT  | Create or replace the user's resume                                               |
| `GET /api/brands`                        | JWT  | List the user's brand profiles                                                    |
| `PUT /api/brands/:kind`                  | JWT  | Create or replace a brand profile                                                 |

**Projects and tasks:**

- **Model:** `Project` has `name` (required, up to 120 characters), `description` (up to 2000), `status` (`active`, `completed`, or `archived`), `owner`, and timestamps. `Task.project` is optional and defaults to `null`.
- **Ownership:** every project query filters by `owner`. A task's `project` must be omitted (no change), `null` or `''` (unassign), or the id of a project the same user owns. A malformed id gets `400 Invalid project`. A missing project and another user's project both get `400 Project not found`, so the API never reveals whether another user's project exists. Malformed project ids in URLs get `404`.
- **Deleting a project never deletes tasks.** The service first unassigns the owner's tasks from the project, then deletes the project. If the delete fails after that, the project still exists with no tasks pointing at it, and the request can be retried. After the delete, a second best-effort unassign catches a task the same user assigned to the project at that exact moment. Without a transaction this narrows that window rather than closing it, so the client also treats a reference to an unknown project as Unassigned. Editing such a task leaves its project untouched unless the user changes the Project field.

**Reviews (Phase 5):**

- **Model:** `Review` has `owner`, `kind` (`daily` or `weekly`), `period` (the user's local calendar date of the day reviewed, or the Monday of the week, as `YYYY-MM-DD`), `reflection` (up to 2000 characters), `focusTasks` (at most 3 daily or 5 weekly, all the owner's own tasks when saved) and timestamps. A focus task deleted later simply stops resolving.
- **One per period:** a unique `{ owner, kind, period }` index, created lazily on first save with the same fail-closed guard as runs (`503` if it cannot be confirmed). `PUT` is an upsert, so saving again replaces the review; two racing first saves leave one document.
- **Validation and ownership:** an invalid kind, a date that is not a real `YYYY-MM-DD` day, or a weekly period that is not a Monday gets `400`. Focus task ids are de-duplicated; malformed ids, too many, or any id that is not the owner's task get `400` without saving. `GET /api/reviews` accepts `kind` and `limit` (1 to 30, default 14) and returns the owner's reviews, newest period first.

**Goals (Phase 5):**

- **Model:** `Goal` has `title` (required, up to 120 characters), `description` (up to 2000), `status` (`active`, `achieved` or `dropped`), `area` (`general`, `career` or `learning`; goals saved before KAN-69 read as `general`), `targetDate` (optional calendar date, validated like task due dates), `achievedAt`, `owner` and timestamps. Goals stand alone for now, with no project or task links, so deleting a project or task never touches them.
- **Achieved time:** `achievedAt` is set by `goalService` only, the same way as a task's `completedAt`: stamped when a goal becomes achieved, kept while it stays achieved, cleared when it leaves. Request input never sets it.
- **Ownership:** every goal query filters by `owner`. Another user's goal gets the same `404 Goal not found` as a missing one, and malformed ids get `404` without a query. `owner`, `_id`, `achievedAt` and timestamps in a body are ignored.

**Skills and saved jobs (Phase 6):**

- **Skills:** `Skill` has `name`, `level` (`learning`, `working`, `strong` or `expert`), `owner` and timestamps. Names are slugs, the same rule as agent skills, so `Node JS` and `node_js` both become `node-js`. A unique `{ owner, name }` index is created lazily on first write with the same fail-closed guard as runs (`503` if it can't be confirmed), and a duplicate name gets `409`.
- **Saved jobs:** `SavedJob` has `title` (required, up to 120 characters), `company`, `url` (optional, `https` only and without credentials; TaskForge never fetches it), `requiredSkills` (up to 30 slugs, de-duplicated), `status` (`saved`, `applied`, `interviewing`, `offer`, `rejected` or `closed`), `notes`, `statusChangedAt`, `owner` and timestamps. `statusChangedAt` is set by the server only (KAN-72): stamped on create and whenever an update actually changes the status, in a status-filtered write that retries once on a concurrent change. Saving the same status or other fields leaves it alone, client values are ignored, and jobs saved before KAN-72 have `null`.
- **Ownership:** this follows the same rules as goals. Another user's record gets the same `404` as a missing one, and malformed ids get `404` without a query.
- **Skill gaps:** a job's required skills are compared with the user's skills by slug in the client. Nothing is scraped or inferred.

**Resume (Phase 6):**

- **Model:** `Resume` has `headline` (up to 120 characters), `summary` (up to 2000), `body` (plain text, up to 20000), `owner` and timestamps. There is one per owner: a unique `{ owner }` index is created lazily on first save with the same fail-closed guard as runs (`503` if it can't be confirmed), and a racing first save retries as an update.
- **Input:** `PUT` reads only the three text fields; a missing or `null` field saves as empty. `owner`, `_id` and timestamps in a body are ignored.
- **Skill check:** the client compares the resume text with the user's skills and the skills open saved jobs need, by whole word, where a hyphen in a skill name can match a space, dot, underscore or nothing (`node-js` matches `Node.js`). Nothing is uploaded, parsed from files or inferred.

**Brand profiles (Phase 7):**

- **Model:** `Brand` has `kind` (`taskforge` or `personal`; one per owner and kind, enforced by a unique index created lazily behind the same fail-closed guard as resumes, `503` if it can't be confirmed, with a duplicate-key race retried as an update), `name` (required, up to 80 characters), `tagline` (160), `colors` (up to 12 of `{ name, hex }`, hex stored as `#RRGGBB` uppercase), `fonts` (up to 6 of `{ role, family }`, role `heading`, `body`, `mono` or `accent`), `logos` (up to 8 of `{ label, url }`), `voice` and `writingStyle` (2000 each), `imagePrompts` (up to 10, 500 each), `owner` and timestamps.
- **Text only:** no uploads, no image generation and no AI. A logo `url` is an `https` link without credentials or a path on this site such as `/taskforge-logo.svg`: printable ASCII only, never `//host`, and no backslash, `..` segment or encoded slash (`server/src/utils/brandLogoUrl.ts`, also enforced by the schema). TaskForge never fetches it.
- **Plain values:** single-line fields (name, tagline, color and font names, logo labels, image prompts) refuse control characters; voice and writing style may span lines. Font families are letters, numbers, spaces, dots, underscores or hyphens, so a page can use them in CSS safely. Color names and font roles are each used once per profile.
- **Page (KAN-74):** `/brand` edits both profiles. Contrast checks (`client/src/utils/brand.ts`) use WCAG 2.x relative luminance and are rounded down, so a failing ratio never reads as passing. The Markdown brand guide is built and downloaded in the browser; only a logo path that passes the same site-path rule is ever loaded as an image.
- **Profile kit (KAN-75):** `client/src/utils/profileKit.ts` builds LinkedIn and GitHub drafts in the browser from saved data; typed text is Markdown-escaped in the README and nothing is sent anywhere.
- **Writes:** `PUT /api/brands/:kind` replaces the whole profile; missing or `null` optional fields save as empty, an unknown kind gets `404`, and a non-object body gets `400` rather than wiping the profile.

**Learning roadmap (Phase 6):**

- **Model:** `LearningItem` has `title` (required, up to 120 characters), `skill` (optional, a skill slug so it lines up with the skills inventory; it is not required to be in the inventory, and `''` or `null` clears it while a blank string is rejected), `kind` (`course`, `article`, `book`, `video`, `project`, `practice` or `other`), `url` (optional, `https` only and without credentials, the same check as saved jobs; TaskForge never fetches it), `status` (`planned`, `in_progress` or `done`), `targetDate` (optional calendar date), `notes`, `completedAt`, `owner` and timestamps.
- **Completion time:** `completedAt` is set by the server only, the same way as a task's: stamped on entering `done`, kept while done, cleared on leaving it.
- **Ownership:** the same rules as goals: another user's item gets the same `404` as a missing one, and malformed ids get `404` without a query.
- **Portfolio project ideas (KAN-71):** computed in the client (`client/src/utils/portfolio.ts`) from skills and saved jobs, with no API of their own. Adding one creates an ordinary learning item of kind `project`.

**Agents (Agent Registry, Phase 2 foundation):**

- **Definitions only.** An agent is a persistent, user-owned record of an AI worker. Tasks can be assigned to it (below); assignment alone starts no work. KAN-18 enforces persisted permissions for explicit draft execution through the owned run API.
- **Model:** `Agent` has `name` and `role` (required, up to 80 characters each), `description` (up to 2000), `status` (`active`, `paused`, or `disabled`), `skills`, `permissions`, `owner`, and timestamps.
- **Skills** are an array of lowercase slug strings (for example `software-development`), up to 20 per agent and 40 characters each. The controller normalizes input (`Software Development` and `software_development` become `software-development`) and removes duplicates. There is no separate Skill collection.
- **Permissions** are identifiers from a fixed catalog: `task.read`, `task.update`, `project.read`, `project.update`, `artifact.draft`. Unknown values are rejected. KAN-18 draft execution checks current task.read and artifact.draft. Project reads additionally require project.read. Write identifiers do not enable automatic task/project changes.
- **Ownership:** every agent query filters by `owner`. Another user's agent gets the same `404 Agent not found` as a missing one, and malformed ids get `404` without a database query. `owner`, `_id`, and timestamps in a request body are ignored.
- **Deleting an agent never deletes tasks.** Same order as deleting a project: unassign the owner's tasks from the agent, delete the agent, then a best-effort second unassign. Task writes also recheck agent existence after persistence and conditionally clear a deleted reference without overwriting a concurrent reassignment. Cleanup remains nontransactional: a database failure can leave a stale reference, which the client labels as deleted. The client preserves assignment input during unrelated edits; the server rechecks the reference on every task write and clears it when the agent no longer exists. A task deleted during create reconciliation returns `404 Task not found`, never a successful null task.

**Task input validation (KAN-8):** malformed update/delete IDs return `404 Task not found` before database access. Titles require nonempty trimmed strings with a 120-code-unit limit; optional descriptions require strings with a 2000-code-unit trimmed limit. Every supplied status/priority must match its enum, including falsy inputs. Invalid types/body shapes and dates return 400 before project/agent resolution. Due dates accept real `YYYY-MM-DD` or exact UTC-midnight API strings, years 1–9999; null clears them and omission preserves them. Model setters reject invalid calendar rollover/non-midnight input, while valid UTC-midnight `Date` instances used by the seed remain supported. Client native text/year limits match; date arithmetic preserves years 1–99 without shifting dates across time zones. No migration or ownership change.

**Task assignment (KAN-2, shipped in PR #15; release identity verified by KAN-11):**

- **Completion time:** `Task.completedAt` is set by `taskService` only: stamped when a task becomes done, kept when a done task is saved as done again (each write filters on the status it expects and the pair retries once, so a concurrent reopen cannot leave a done task without a time), and cleared when it leaves done. The controller never forwards it from request input.
- **Model:** `Task.assigneeType` is `user`, `agent`, or `null` (default, Unassigned). `Task.assigneeAgent` is the agent id when the type is `agent`, otherwise `null`. `user` always means the task's owner.
- **Validation** (task create and update, in `taskController`): both fields omitted leaves the assignment unchanged. `assigneeType` is required whenever `assigneeAgent` is sent. `null`, `''`, and `user` must not carry an agent id (`400 Invalid assignee`). For `agent`, a malformed id gets `400 Invalid agent`, and a missing agent and another user's agent both get `400 Agent not found`. Both fields are always written together, so a reassignment fully replaces the previous assignee.
- **Agent status:** only an `active` agent can take a new assignment (`400 Only active agents can take new tasks`). A task already assigned to a paused or disabled agent keeps it: an update that re-sends the task's current agent is accepted. Pausing or disabling an agent never changes its tasks. The status check and the write are separate queries, so an agent paused in that same moment can still receive the task.
- **Assignment is a record only.** It starts no work. Owned run creation/execution are separate explicit API operations.

A last-resort error handler in `app.ts` keeps every failure in the API's `{ message }` shape: malformed JSON → `400 Malformed JSON body`, an oversized body → `413`, anything else → `500 Server error`. Express's default HTML error page, with its stack trace, is never returned.

`server/src/server.ts` checks that `MONGO_URI` and `JWT_SECRET` are set, connects to MongoDB, and only then starts listening. If either is missing or the database connection fails, the process exits.

## Authentication flow

```mermaid
sequenceDiagram
    actor U as User
    participant C as React client
    participant A as Express API
    participant D as MongoDB Atlas

    U->>C: Email + password
    C->>A: POST /api/auth/login
    A->>D: Find user by email
    D-->>A: User + bcrypt hash
    A->>A: bcrypt.compare, then sign JWT { id } (7 days)
    A-->>C: { message, token }
    C->>C: Save token to localStorage and Redux

    C->>A: GET /api/tasks (Bearer token)
    A->>A: requireAuth verifies signature + expiry
    A->>D: Task.find({ owner: id })
    D-->>A: User's tasks only
    A-->>C: { tasks }

    Note over C,A: Later, the token expires or is rejected
    C->>A: Any authenticated task, project, or agent request
    A-->>C: 401
    C->>C: Clear token and all resource data, redirect to /login<br/>with "session expired" message
```

Notes:

- Auth inputs are validated before database queries or hashing. Email is trimmed, lowercased, shape-checked and limited to 254 characters. Registration requires at least 15 Unicode code points and at most 72 UTF-8 bytes, preventing bcrypt truncation; passwords are not trimmed. Login accepts existing shorter or longer passwords up to 4096 UTF-8 bytes for compatibility. Duplicate registration races return 409. Malformed inputs return 400; incorrect credentials retain the generic 401 response.

- The server is the only authority on whether a token is valid. The client's expiry check in `ProtectedRoute` only avoids rendering a page that is bound to fail.
- A response to a request sent with an older token is discarded, so it cannot sign out a newer session. Authenticated JSON parsing and rejected network requests also recheck the captured token/sessionVersion after their async work, preventing old data/errors from returning after logout or a new login. Stale results use the existing ignored SessionExpiredError path; they do not add a misleading expiration message to a new or absent session. Resource actions/loaders and page save/delete continuations also check the captured token/sessionVersion immediately before consuming results/errors or updating loading/navigation, covering session changes during later promise continuations.
- The client increments an in-memory sessionVersion on login, logout and expiration. Fetch retains that original version with its Response through body parsing, and consumers retain the same snapshot across awaits. Even identical JWT strings after re-login cannot revive old requests. Reload persistence is unnecessary; in-flight JavaScript work does not survive reload. This does not change server JWT lifetime or revoke tokens.
- Password reset revokes sessions (KAN-82): sign-in tokens carry the account's `tokenVersion` as `v`, completing a reset increments it, and `requireAuth` reads the stored version on every request and rejects a token whose `v` differs (tokens without `v` count as 0). A failed lookup answers 503, failing closed. An id with no account record counts as version 0, unchanged from before.
- Logout is local and synchronous: clear the token plus auth/tasks/projects/agents, then replace navigation with login. The UI sends no server acknowledgement because there is no server session to revoke. The compatibility endpoint remains stateless; JWT lifetime is unchanged and there are no refresh tokens; logout revokes nothing server-side (only a password reset does, see above).
- Login and registration use layered process capacity and normalized-account throttles before their controllers. Login allows 10 failed attempts/account in 15 minutes (successful responses refund that account quota), with 120 requests/minute process capacity. Registration allows 5 attempts/account/hour and 20 requests/15 minutes process capacity. Keys hash normalized email; malformed email shares an invalid bucket. Forwarded headers do not choose keys and proxy trust remains disabled. Blocked requests return 429, Retry-After and a clear message shown by the existing form error feedback.
- Google and GitHub sign-in (KAN-84) runs on this server with no outside auth vendor, using the authorization-code flow with PKCE (S256) and a random `state`, both kept in an HMAC-signed, HttpOnly, SameSite=Lax cookie scoped to `/api/auth/oauth` for 10 minutes.
  - Browser binding: the tab that starts a flow keeps a random nonce in `sessionStorage` and sends only its SHA-256 to `/start`. The tickets the flow ends with carry that hash and are redeemed only with the nonce, so a sign-in code or connect link handed to another person's browser does nothing there (login CSRF and forced linking).
  - Sign-in: the callback swaps the code for the provider's verified email and account id (Google `email_verified`; GitHub's primary verified email), then redirects to `APP_URL/oauth/callback#code=…` with a one-time, 2-minute ticket (stored only as a SHA-256 hash, in the URL fragment so it never reaches a server) that the app trades for a normal JWT.
  - Matching: by provider and account id first. A new email creates a password-less account marked verified. An existing account with the same email is joined only when the account's email is verified (made with Google or GitHub, or finished a password reset) and the provider controls the email's domain (a Gmail address, or a Google Workspace account whose hosted domain matches). Otherwise the person signs in as usual and connects from Settings, so whoever registered an address first cannot capture its real owner's sign-in, and a work address someone has left cannot reach its new owner's account.
  - Password reset on a never-verified account removes any Google or GitHub connections, since whoever registered the address may have added them.
  - Connecting from Settings: an authenticated call returns a 5-minute, one-time link ticket that rides in the `/start` query string (a navigation cannot carry the JWT; it is useless once used). The callback links nothing; it returns `/settings#link_code=…`, and the signed-in app confirms it with its nonce, and only for its own account. Links are added atomically, at most one per provider. Disconnecting never removes the last way to sign in and does not end existing sessions.
  - The unique (provider, account id) index is created and acknowledged before any identity is written, whether or not Mongoose builds indexes. Starting a flow has its own rate-limit bucket, separate from finishing one. Each provider is off until its client ID and secret, `OAUTH_CALLBACK_BASE` and `APP_URL` are set.
- "Try the demo" (KAN-87) creates a password-less account with `demoExpiresAt` two hours ahead and seeds it with the same sample data as `seed:demo`. Its JWT carries `demo: true` and expires with the account; `requireAuth` also rejects a demo token whose account is gone, caps a demo's writes (150 per two hours, 16 KB each) and the client shows a banner from the claim. Cleanup (every 15 minutes, and in the background when a demo starts) removes accounts 10 minutes past expiry with every owner-scoped document. It deletes through the MongoDB driver because runs, audit events and knowledge records are append-only in Mongoose; the user filter (`demoExpiresAt` is a date) means it never touches a real account, and a test fails if a new owner-scoped model is not in its list. Demo accounts cannot spend the site's hosted model quota, connect Google or GitHub, sign in with a password or get reset email, and the reserved demo address space cannot be registered.
- AI provider settings (KAN-85): `GET /api/ai/settings`, `PUT /api/ai/settings` (choice and model), `PUT`/`DELETE /api/ai/keys/:provider` and `POST /api/ai/test/:provider` (lists the key's chat models, newest first; 20 tests per user per 10 minutes and 40 per visitor address an hour; demo accounts can't test). Saved keys live in their own collection, AES-256-GCM with a random IV and the owner and provider as associated data, under `AI_KEY_ENCRYPTION_KEY`; only the last four characters are stored in the clear and nothing returns the key. A hosted run sends `X-AI-Provider` (and `X-AI-Model`, and `X-AI-Provider-Key` for a tab-only key); with no `X-AI-Provider` the saved Settings choice decides (Simulation only or Local refuses a hosted run). The run controller uses the request key or decrypts the saved one, and passes any problem to the executor so the refusal is audited after its ownership check; and the executor builds a one-off provider for that run (Anthropic Messages, OpenAI-compatible chat completions for OpenAI, xAI and Meta, or Gemini). Structured output asks for JSON in the instructions and every workflow still validates it.
- Local mode on the live site (KAN-86): execution mode `browser`. The executor claims the run as usual and builds a provider whose adapter is a relay (`server/src/ai/browserRelay.ts`). Each model call waits in memory, keyed by owner and run, until the owner's browser fetches it with `GET /api/runs/:id/browser-prompt` and answers with `POST /api/runs/:id/browser-result` (`{attemptId, text | value | error}`, matched to the waiting attempt; text up to 48,000 UTF-8 bytes and structured values up to 24,000 bytes and 16 levels deep, so the stored result fits; demo accounts' 16 KB body cap does not apply to it). The prompt request waits up to 20 seconds for a call, so a browser checks in a few times a minute. The browser calls Ollama at a loopback address with the schema as `format` for structured workflows. Its answer goes through the same output validation, authority rechecks and approval. Browser runs need Local chosen in Settings, get a per-user slot (25 at once across the site) and a 110-second deadline, the relay endpoints allow 400 requests per user per 5 minutes, and knowledge runs are refused. The browser sizes Ollama's `num_ctx` to the prompt so the instructions are never cut off, and leaves out models Ollama runs remotely. The relay is in memory, so it assumes one API instance (true on Render's free plan).
- These in-memory limits reset at process restart and do not coordinate multiple instances. Shared capacity can temporarily affect other users under attack; targeted attempts can temporarily exhaust an account quota. No verified per-client IP guarantee or distributed abuse protection is claimed. See the [KAN-7 policy and delivery record](tasks/KAN-7-auth-abuse-protection.md).

## Deployment flow

```mermaid
flowchart LR
    Dev[Developer] -- "push / PR" --> GH[GitHub repo]
    GH -- "PR" --> Preview["Vercel preview deployment"]
    GH -- "main" --> VProd["Vercel production<br/>(client)"]
    GH -- "main" --> RProd["Render production<br/>(API, render.yaml)"]
```

- **Vercel** builds the client from GitHub. Pull requests get preview deployments; `main` deploys to production.
- **Render:** `render.yaml` defines the API build (`npm ci --include=dev && npm run build --workspace server`), start command (`npm run start --workspace server`), and `/health` health check. Whether the live service is synced to this Blueprint is a dashboard setting; confirm it in Render.
- Auto-deploy behavior is configured in the Vercel and Render dashboards, not in this repository.

## CI flow

```mermaid
flowchart LR
    Event["Push or PR to main"] --> Install[npm ci] --> Format[format:check] --> Lint[lint] --> Types[client typecheck] --> Test[test] --> Build[build] --> Audit[npm audit]
```

Defined in `.github/workflows/ci.yml` (Node 24, Ubuntu). The audit gate (`scripts/audit-gate.mjs`, KAN-80) requires zero vulnerabilities in production dependencies with no exceptions. The full tree may contain only advisories listed in [`.github/audit-exceptions.json`](../.github/audit-exceptions.json): development-only, owner-approved, with an expiry date after which CI fails. The list is empty today: the picomatch entry (GHSA-fc5q-39xc-vjpf) was removed in KAN-81 once npm stopped flagging it. The installed version did not change, so the advisory was most likely withdrawn or narrowed, not fixed; if npm flags it again the gate fails and the entry needs owner approval again. Transitive packages with a published fix are overridden to that release. `deepmerge` has no published fix for GHSA-gcqx-w48m-w2h4, so the override points at the local patch in `vendor/deepmerge` (lockfile version 4.3.2, outside `>=4.2.0 <=4.3.1`). Current PR CI is enforced by main branch protection, including for administrators. Independent review is recorded before merge; see [delivery policy](delivery.md). It is **not** wired as a gate in front of Vercel or Render; those platforms are expected to deploy on their own when `main` changes (per their dashboard settings), so `main` should only change through PRs with green CI.

## Environment boundaries

| Environment | Client                                 | API                                                | Database               |
| ----------- | -------------------------------------- | -------------------------------------------------- | ---------------------- |
| Local       | Vite dev server, `:5173`               | Node watch + ts-node, `:5000`                      | Local MongoDB or Atlas |
| Test        | Vitest + jsdom                         | Jest + supertest (services mocked)                 | None                   |
| Preview     | Vercel preview URL per PR              | Whatever Vercel's Preview `VITE_API_URL` points to | Same as that API       |
| Production  | https://taskforge-alpha-six.vercel.app | https://taskforge-api-rp2m.onrender.com            | MongoDB Atlas          |

- Secrets (`MONGO_URI`, `JWT_SECRET`, demo credentials) live only in Render's environment settings and local `.env` files, which are git-ignored.
- `CLIENT_ORIGIN` on Render controls which browser origins the API accepts (CORS).
- The client only knows the API URL (`VITE_API_URL`); it holds no secrets.
- If a preview deployment points at the production API, its requests only succeed when the preview origin is in `CLIENT_ORIGIN`; otherwise the browser blocks them.

## Operational verification (KAN-11, shipped in PR #16)

`/health` remains liveness. `/ready` performs a bounded, shared database ping and reports 200 ready or 503 unavailable without internal details. `/release` reports the commit embedded from the actual build checkout, independently of Render's deployment metadata. Client builds emit `/release.json` with their checkout commit and effective public API URL. These endpoints and the asset use no-store headers; release identity does not prove database readiness or authenticated feature behavior.

The [release runbook](release-runbook.md) covers source verification, preview API isolation, long-idle recovery, and backup boundaries. Render can wake automatically after sleep; a fully paused Atlas Free cluster requires manual recovery. The current free-tier stack does not guarantee unattended availability after months. No scheduler, cluster administration, production restore, or paid upgrade is introduced.

## Free-tier constraints

TaskForge must add **$0 in recurring cost** unless explicitly approved. The free tiers shape the design:

| Constraint                                                     | Impact                                           | How TaskForge handles it                                                              |
| -------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------- |
| Render free web services sleep after inactivity                | First request after idle can take up to a minute | Documented; improving this is tracked as "demo reliability"                           |
| Render free instances have limited CPU and memory              | No heavy background work in the API process      | API stays a thin, stateless REST layer                                                |
| MongoDB Atlas free tier has limited storage and shared compute | Not suited to large data or heavy analytics      | Small per-user documents; indexes on `owner`                                          |
| No paid AI APIs                                                | AI features can't depend on a hosted model       | Disabled production default; explicit simulation; local-only developer Ollama adapter |

## Isolated critical verification

Fast mocked unit suites remain separate from real MongoDB/API integration and Chromium smoke. Test runners create fresh loopback databases and synthetic accounts, refuse existing data/API listeners, and never load production database configuration. Required CI includes startup safety, persisted CRUD/assignment, two-user isolation, session expiry and mobile navigation checks. See [testing](testing.md) for commands and limits; this adds test tooling only and does not change application hosting/database architecture.

## AI provider boundary (KAN-15)

The server-only contract lives in `server/src/ai/provider.ts`, with no client/provider dependency. Default execution is disabled. Explicit canned simulation is labelled and does not use a model; disabled, unavailable and invalid configurations never silently fall back. `/api/ai/status` is authenticated, read-only, and reports safe capability metadata, not secrets or prompts. No execution route or database operation is added. Runtime output validation, deadline and cancellation semantics apply before future runs consume results. KAN-16 adds local-only developer Ollama inference with bounded protocol, cloud rejection and explicit trusted-daemon constraints. Owned runs are implemented; KAN-18 draft permissions/audit are shipped. KAN-19 owner review and KAN-20 bounded context are shipped, with CI/live source verification. See [provider behavior](ai-provider.md).

## Agent run state foundation (KAN-17)

Owned queued run records use the existing MongoDB stack, a unique owner/retry-key index acknowledged before creation, and atomic status/version/attempt fencing with bounded deadlines/leases. Expired running work can be explicitly marked failed, without replay. KAN-18 shipped explicit draft execution with persisted permission rechecks, reused providers, bounded cancellation and atomic lifecycle audit. KAN-19 owner review and KAN-21 run activity UI are shipped with CI/live verification. No worker or task/project write is enabled. See [run boundaries](agent-runs.md).

## Human draft review (KAN-19)

Owned pending draft reads feed the Agent Detail approval panel. Decisions bind canonical result digest, current version/status/owner and literal whole stored output in one audited MongoDB update. Review metadata holds the bounded private note; audit omits note/output/input. Stale or repeated decisions fail, session changes cannot update a new view, and uncertain writes require refresh rather than automatic retry. Approval accepts a draft only; no task/project mutation or new service is introduced. PR #29/main CI and matching live builds are verified.

## Minimal permission-scoped context (KAN-20)

A small server allowlist copies owned task/project notes and source identifiers/update times into the existing Run context, bounded to16KiB. Project inclusion is explicit and saved-permission gated before data reads. Snapshot/digest and claim audit are atomic; ordinary later replacement is blocked. Full source sets and current permissions are rechecked around provider use, while same-source note edits preserve captured as-of content. Notes are serialized untrusted user data, never audit text or new prompt roles. Existing MongoDB/JWT/local-only provider architecture stays; no RAG/ingestion, migration, service or task write. PR #30/main CI and matching live builds are verified.

## Bounded handoffs (KAN-22, shipped)

Explicit owner-requested children reference an approved parent and exact source version/digest.
Existing target-task assignment and read/draft permission checks remain mandatory. Owned ancestry
is derived server-side, bounded to three edges and excludes repeated agents. The child document
atomically stores queued state, immutable linkage and safe creation audit, while the approved
parent remains unchanged. Parent output text is an attributable untrusted context source, under
the existing total byte bound; source private fields and review notes are not transferred.
Every child waits for separate execution and review, with no cascade or data-write tool.
This reuses existing MongoDB/JWT/provider architecture and nontransactional permission limits.

### Starter workflow boundaries

Chief of Staff and supplied-source Research shipped under KAN-23/25; Developer (KAN-26) extends
the same Run draft executor with strict technical-plan/code-text output. All use current owned
permissions, frozen bounded context, safe audit and exact review. Reference URLs are never fetched;
code text is never executed and no repository is read/written. Production real inference remains
disabled, simulation explicit, and real inference developer-local through the provider abstraction.
No worker, new service, migration or hosting/security architecture change is introduced.
