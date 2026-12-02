# Release verification and idle recovery

KAN-11 adds operational checks without changing hosting or the database. Delivery is complete only after the live checks match the merged source. Current implementation status is in [project status](project-status.md).

## Read-only release checks

| Check                  | Meaning                                                                  |
| ---------------------- | ------------------------------------------------------------------------ |
| API `/health`          | Process responds; does not prove database availability                   |
| API `/ready`           | A bounded database ping succeeded: 200 ready or 503 unavailable          |
| API `/release`         | Commit embedded from the actual build checkout; unknown means unverified |
| Client `/release.json` | Client build commit and the public API base URL used by that build       |

After merge, compare both commits to the merge SHA and the client API target to the intended Render service. Check main CI and provider deployment status separately. Metadata reports source identity, not a security attestation. Local builds with uncommitted edits still name their HEAD; a clean committed checkout and CI are required release evidence.

```powershell
Invoke-RestMethod https://taskforge-alpha-six.vercel.app/release.json -TimeoutSec 30
Invoke-RestMethod https://taskforge-api-rp2m.onrender.com/release -TimeoutSec 45
Invoke-WebRequest https://taskforge-api-rp2m.onrender.com/ready -SkipHttpErrorCheck -TimeoutSec 45
```

`/health` remains Render's configured health check. Do not switch it to readiness without a separate operational decision. Readiness returns no connection strings, database names, credentials, or internal error details. A probe deadline limits the response; shared probes prevent concurrent requests from spawning unlimited database work.

## Preview boundary

A Vercel preview is a client deployment, not an isolated API or database. Read its `/release.json` before QA. If `apiBaseUrl` is the production Render URL, perform read-only checks there. CORS success does not establish data isolation. Write QA uses a disposable local API/database; credentials and production data stay out of fixtures. No dashboard environment changes are part of KAN-11.

## Returning after idle

Render free services sleep after 15 minutes without inbound traffic and may take about a minute to wake. Wake the existing URL, then retry the read-only health/readiness checks after it responds. If Render reports a suspended service, inspect its dashboard and free usage limits before changing anything. [Render free service limits](https://render.com/docs/free).

Atlas automatically pauses inactive Free clusters after 30 days. Connecting restores monitoring when only monitoring has paused; a fully paused cluster needs manual resume in Atlas. Check `Cluster0` in the owner's dashboard, choose Resume when paused, and wait for availability before checking readiness again. Avoid deleting or recreating the cluster. [Atlas pause and resume](https://www.mongodb.com/docs/atlas/pause-terminate-cluster/).

The current $0 plan supports manual recovery after prolonged inactivity. It cannot guarantee an unattended, always-available API after months: no paid upgrade, keepalive scheduler, automatic cluster administration, or new credentials are introduced. Record a failed readiness response and recovery time; do not present liveness alone as database recovery.

## Backup and recovery

Atlas Free clusters have no managed Atlas backups. Use MongoDB Database Tools `mongodump` for a private encrypted/offline export before a long absence, and `mongorestore` only into an isolated destination to rehearse recovery. [Atlas backup limitations](https://www.mongodb.com/docs/atlas/backup-restore-cluster/).

- Keep the credential config and export outside this repository; never commit either. Confirm the archive is readable and record its date and checksum privately.
- Validate collection/document counts in an isolated local database, including tasks, projects, agents, users, and ownership links. Tests that mock Mongoose do not demonstrate restore correctness.
- Production restore, destructive options, data migration, new credentials or paid services require a separate owner decision. KAN-11 performs no export, restore, production writes, seed or cluster administration.
- A backup/restore rehearsal requires an available isolated MongoDB plus a synthetic archive. If unavailable, record that limitation rather than claiming an actual production backup or restore was verified.

### Built-in export and isolated restore check (KAN-53)

TaskForge ships a driver-based alternative that needs no Database Tools install. It reads only, and its
restore check only ever writes to a fresh loopback MongoDB that it starts and stops itself.

1. In a private terminal, set the source connection string for this session only. Use a read-only
   Atlas database user if you have one, and include the database name in the path (for example
   `.../taskforge?retryWrites=true`): `$env:SOURCE_MONGO_URI='<your Atlas connection string>'`.
2. Create a private folder outside the repository once:
   `New-Item -ItemType Directory -Force "$HOME\TaskForgeBackups"`. Then export to it, for example
   `npm run backup:export -- --out "$HOME\TaskForgeBackups\taskforge-2026-11-12.jsonl"`.
   The command refuses paths inside the repository, never overwrites a file, writes it readable by
   your account only, refuses a connection string without a database name or a database with no
   collections, and prints only the database name and per-collection counts.
3. Verify it: `npm run backup:verify -- --in "$HOME\TaskForgeBackups\taskforge-2026-11-12.jsonl"`.
   It restores into a throwaway loopback database and checks counts, SHA-256 digests and ownership
   links (tasks, projects, agents, runs and knowledge to users; tasks to projects and agents; runs to
   tasks and agents). Expect `"verified":true` and an empty `problems` list.
4. Clear the variable (`Remove-Item Env:SOURCE_MONGO_URI`) and store the archive offline or encrypted.
   Record the date, counts and verification result privately or in Jira, never the connection string.

`npm run test:backup-drill` repeats this end to end against synthetic data in CI. A restore into
production is still a separate owner decision; this tool cannot perform one.

## Safe runbook rehearsal

Automated tests simulate disconnected, healthy, failed, timed-out and recovered database probes. A local built API smoke run can verify release metadata and liveness without a real database; readiness is 503 while disconnected. Compare the built client metadata to HEAD and a controlled public API URL. This checks instructions and operational contracts without changing production data.

## Demo access and request recovery

The public app supports normal account sign-in and "Try the demo" (KAN-87). Each demo is a private, password-less account on a reserved `.invalid` address with sample data, signed in for two hours. Cleanup runs every 15 minutes while the API is awake (and in the background when a demo starts), removing accounts 10 minutes past their end with everything they own; on Render's free tier a sleeping API delays it until the next request. Limits: about 100 demos at once (parallel requests can briefly exceed it by a few), 10 new demos per client address per hour (best effort, from the last X-Forwarded-For hop), 60 per 15 minutes overall, and per demo 150 changes and 16 KB per request. Demo sessions cannot use the site's free hosted model (simulation, or the visitor's own key), cannot connect Google or GitHub, never sign in with a password and never receive reset email. Set `DEMO_ACCOUNTS=off` on Render to stop new demos; sessions already running continue until they end. A shared demo account seeded with `seed:demo` is separate: treat it as a writable workspace, not a read-only sandbox, keep it apart from personal data and never publish its credentials.

For repeatable walkthrough/QA data, use synthetic local fixtures or the existing seed command against an explicitly isolated development database. That command resets the demo password and replaces the demo user's tasks, projects and agents. Production reset/seed remains a separate owner-approved data operation; KAN-10 performs none.

Requests are bounded to 90 seconds across connection and body parsing. Safe reads/sign-in may be canceled and manually retried; mutations are never automatically replayed. An unconfirmed write requires refreshing/verifying the workspace before another submission. Cancellation does not roll back server work.

Read-only smoke evidence on 2026-10-06 at 11:50 UTC: the initial `/ready` response took 31.535 seconds and returned 200 ready; the next took 0.189 seconds and also returned 200 ready. This demonstrates observed slow-start recovery without account/database writes; it is not an always-available free-tier guarantee.

## Turn on saved AI keys

Users can always keep an AI provider key in their browser tab. To let them save keys (encrypted) so they work on any device, add `AI_KEY_ENCRYPTION_KEY` on the Render API service: press Generate for the value (or use 64 random hex characters), then save. Keep it secret and do not change it casually: a new value makes every saved key unreadable, and users would have to add their keys again. Rotating the secret without that loss is not built yet (each saved key records `keyVersion: 1` for when it is); Settings marks a key it can no longer open so the user knows to save it again.

## Turn on Google and GitHub sign-in

Both are off until the owner registers TaskForge with each provider and sets the Render API service's environment. Each provider works on its own.

1. Google: in Google Cloud Console → APIs & Services → Credentials, create an OAuth client ID of type Web application. Add the authorized redirect URI `https://taskforge-api-rp2m.onrender.com/api/auth/oauth/google/callback`. The consent screen needs only the `openid`, `email` and `profile` scopes (no Google review). Set its publishing status to In production; while it is Testing, only listed test users can sign in. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
2. GitHub: in GitHub → Settings → Developer settings → OAuth Apps, register a new app with homepage `https://task.onesmall.company` and callback URL `https://taskforge-api-rp2m.onrender.com/api/auth/oauth/github/callback`. Generate a client secret. Set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.
3. On Render, also set `OAUTH_CALLBACK_BASE=https://taskforge-api-rp2m.onrender.com` and `APP_URL=https://task.onesmall.company`, then save (Render redeploys).
4. Check: the sign-in page shows "Continue with Google" or "Continue with GitHub" once its provider is on.

Rotating a secret: create a new one with the provider, update it on Render, then delete the old one. Sessions are TaskForge's own JWTs, so rotation signs nobody out.

## Recover an account (password reset)

Reset email is off until `RESEND_API_KEY`, `EMAIL_FROM` and `APP_URL` are set on the Render API service. Without email, the owner can print a one-time reset link from their own machine with the production `MONGO_URI` in `server/.env`:

```powershell
npm run auth:reset-link --workspace server -- --email you@example.com
```

Open the printed link within 30 minutes. It works once; a newer link replaces it. The script prints nothing else and sends nothing. Do not paste the link anywhere shared.

Known limits of reset (KAN-79):

- A completed reset signs out every session issued before it (KAN-82). Each authenticated request reads the account's session version; while that lookup fails the API answers 503 rather than accepting the token.
- Forgot-password allows 3 requests per address per hour and 30 per 15 minutes overall, keyed without IP addresses (the proxy trust boundary is not established). Someone who knows an address can use up its hourly allowance or replace its outstanding link; the owner script still works.
- The email is sent after the reply. A restart at that moment can drop it; ask again.
