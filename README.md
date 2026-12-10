# ReachInbox Email Scheduler

A production-style email scheduler service and dashboard: schedule emails through an API or UI, send them at the right time through **BullMQ + Redis** (no cron), persist everything in **Postgres**, send via **Ethereal** SMTP from multiple senders, search with **Elasticsearch**, watch the queue live in **Bull Board**, and get a **Slack** alert the moment a sender hits its hourly limit.

```
React + Tailwind  ──►  Express API  ──►  Postgres   (source of truth)
   (Vite :5173)          :4000      └──►  BullMQ/Redis (delayed jobs, AOF persisted)
                            │                 │
                            │            Worker(s) ──► Ethereal SMTP (3 senders)
                            ├──► Elasticsearch (search index)
                            ├──► Bull Board  /admin/queues
                            └──► Slack incoming webhook (OAuth)
```

## Quick start

Requirements: Node 20+, Docker.

```bash
# 1. Infra: Postgres 16, Redis 7 (AOF on), Elasticsearch 8
docker compose up -d

# 2. Backend
cd backend
cp .env.example .env        # fill in Google keys (see below); everything else has defaults
npm install
npm run dev                 # API + worker on :4000

# 3. Frontend (new terminal)
cd frontend
npm install
npm run dev                 # http://localhost:5173
```

The first boot creates the tables, provisions **3 Ethereal sender accounts** automatically (stored in Postgres so they survive restarts), creates the Elasticsearch index and re-queues anything missing (see Persistence).

## Streamlit deployment

The Streamlit dashboard is `streamlit_app.py`. Streamlit Community Cloud hosts this Python frontend; the Express API and its Postgres/Redis services must run separately. `render.yaml` and `backend/Dockerfile` define the API, worker, database, and Redis-compatible service for Render.

1. In Render, create a Blueprint from this repository. The persistent Postgres/Redis and always-on worker use paid plans; review the service plans and costs before deploying. Configure `FRONTEND_URL` to the final Streamlit app URL and set the Google OAuth client ID and secret. If Slack is enabled, add `<BACKEND_URL>/api/slack/callback` as its OAuth redirect URL.
2. In Google Cloud OAuth settings, add `https://<your-app>.streamlit.app/oauth2callback` as an authorized redirect URI.
3. In Streamlit Community Cloud, deploy `streamlit_app.py` from branch `main`. Add the contents of `.streamlit/secrets.toml.example` in the app's Secrets settings, replacing the backend URL and Google credentials with your deployment values. Generate a unique `cookie_secret`; do not commit real secrets.

The Streamlit app uses Google OIDC and exchanges its verified ID token with the API. Campaign scheduling and sending still run in the API/worker; Streamlit is not a replacement for those backend services.

### Google login (required)
1. https://console.cloud.google.com/apis/credentials, create an **OAuth client ID (Web application)**.
2. Authorized redirect URI: `http://localhost:4000/api/auth/google/callback`
3. Put `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` in `backend/.env`.

### Slack (required for the rate-limit alert)
1. https://api.slack.com/apps, create an app, enable **Incoming Webhooks**, add scope `incoming-webhook`.
2. Slack only accepts **https** redirect URLs, so expose the backend: `ngrok http 4000`, then add `https://<id>.ngrok-free.app/api/slack/callback` as a Redirect URL in the app.
3. In `backend/.env`: `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_REDIRECT_URI=https://<id>.ngrok-free.app/api/slack/callback`.
4. Dashboard, **Connect Slack**, pick a channel. A confirmation message is posted immediately; the **Test** button sends another.

### Ethereal
Nothing to do: accounts are auto-created through `nodemailer.createTestAccount()`. To use your own account, set `ETHEREAL_USER` / `ETHEREAL_PASS` (it becomes the first sender). Every sent row has a **Preview** link to the message on ethereal.email.

### Environment variables (`backend/.env.example`)
| Variable | Default | Meaning |
|---|---|---|
| `WORKER_CONCURRENCY` | 5 | jobs processed in parallel per worker process |
| `MIN_DELAY_BETWEEN_EMAILS_MS` | **2000** | minimum gap between any two sends, globally |
| `MAX_EMAILS_PER_HOUR_PER_SENDER` | 50 | default hourly cap per sender (overridable per batch in the Compose form) |
| `SENDER_COUNT` | 3 | Ethereal senders to provision |
| `JOB_ATTEMPTS` / `JOB_BACKOFF_MS` | 3 / 5000 | SMTP retry policy (exponential backoff) |
| `PROCESSING_LOCK_SECONDS` | 120 | a `processing` claim older than this is treated as a crashed worker |
| `RUN_WORKER_IN_API` | true | set `false` and run `npm run dev:worker` to scale workers separately |
| `ELASTICSEARCH_ENABLED` | true | `false` falls back to Postgres `ILIKE` search |
| `BULL_BOARD_USER` / `_PASSWORD` | admin / admin | basic auth for `/admin/queues` |

## Architecture

### How scheduling works
1. `POST /api/emails/schedule` validates input (zod), normalises recipients (trim, lowercase, validate, de-dupe), assigns senders round-robin and **inserts all rows into Postgres in one transaction**.
2. Then it adds one **BullMQ delayed job per email** (`delay = scheduled_at - now`, `jobId = emailId`). No cron, no polling timer anywhere in the codebase.
3. Email *i* of a batch is due at `startTime + i * delay`.
4. When a job becomes due a worker runs `processEmailJob`: claim, rate-limit check, spacing gate, SMTP send, mark `sent`/`failed`, re-index in Elasticsearch.

Database first, queue second: if the process dies between the two, nothing is lost, because Postgres already has the row and boot reconciliation re-creates the job.

### Persistence across restarts
- **Redis runs with AOF** (`appendonly yes`), so delayed jobs survive a Redis restart, and BullMQ keeps them in Redis across API restarts.
- **Postgres is the source of truth.** On every boot `reconcileQueue()` finds rows still `scheduled` that have no BullMQ job and re-enqueues them with the delay recomputed from `scheduled_at`. It also resets rows stuck in `processing` after a crash. This even recovers from a **total Redis wipe**.
- Graceful shutdown (`SIGINT`/`SIGTERM`) lets in-flight sends finish.

### Idempotency (no duplicate sends)
Three independent layers:
1. **Queue:** `jobId = emailId`. BullMQ ignores adding the same id twice (retries, double submits, reconcile).
2. **Database claim:** `UPDATE emails SET status='processing' WHERE id=$1 AND status='scheduled' ...` is atomic. Only one worker can win it. A completed email is never claimed again.
3. **API:** optional `idempotencyKey` (body or `Idempotency-Key` header) with a unique index. The Compose form sends one per form session, so double-click/retry creates one batch.

Every message also carries a stable `Message-ID` derived from the email id.

### Rate limiting (per sender, per hour)
- Redis counters keyed `rl:sender:{senderId}:{hourWindow}` (`hourWindow = floor(epochMs / 1h)`, UTC clock hours).
- **Slot reservation via one atomic Lua script**: scan windows from the current one and take a slot in the first window whose counter is below the limit. Two workers cannot both take the last slot, on any number of processes.
- If the reserved window is the current one, the email is sent. Otherwise the limit was hit: the email goes back to `scheduled` and its job is **moved to the start of its reserved window** (`moveToDelayed`). It is **never dropped or failed**.
- Reservations are handed out in arrival order, so overflow lines up in the following hours first-come-first-served (order preserved), and each parked email is rescheduled **once**, not bounced every hour.
- A failed SMTP attempt **releases** its slot, so failures don't eat capacity. The limit is per sender and configurable globally (`MAX_EMAILS_PER_HOUR_PER_SENDER`) and per batch (Compose form).

### Delay between emails
**Min 2 seconds between sends** (`MIN_DELAY_BETWEEN_EMAILS_MS=2000`), global across all workers and instances. It is a Redis Lua "spacing gate": each real send atomically claims the next free slot `max(now, lastSlot + gap)` and sleeps until it. I deliberately did **not** use BullMQ's `limiter`, because it sits in front of *every* job, including ones that are only being parked for the next hour. In a 1000-email burst that made parking alone take `850 × 2s ≈ 28 min` and blocked newly due emails behind it. With the gate, parking is instant. Spacing is enforced between send *starts*; the receiver may see a few tens of ms of jitter.

### Concurrency
`WORKER_CONCURRENCY` jobs run in parallel per process. Parallel safety comes from the atomic DB claim, the atomic Lua reservation and the atomic spacing gate. Run extra workers with `RUN_WORKER_IN_API=false` + `npm run dev:worker`.

### Behaviour under load (1000+ emails at once)
Scheduling 1000 emails in one request takes ~100 ms (chunked bulk insert + `addBulk`). With 3 senders at 50/hour, **150** are sent in the current hour (paced 2s apart) and the other **850 are parked instantly** in the next hours (150 per hour, then the remainder), each in its own delayed job. Nothing is dropped; the queue is visible live in Bull Board.

### Slack notification
OAuth v2 (`incoming-webhook`) with a signed, short-lived `state`. The webhook URL is stored per user. When a sender's limit is hit, **one** message per sender/user/hour window (Redis `SET NX`) is posted to the user's Slack. No connection means no notification and no crash; a revoked webhook (404/410) is cleaned up automatically; connecting later works immediately with no redeploy.

### Search (Elasticsearch)
Every email is indexed on creation and on each status change (best effort, never blocks sending). The dashboard search box queries ES (fuzzy multi-match on recipient/subject/body plus substring match on recipient), then loads fresh rows from Postgres. `POST /api/emails/reindex` rebuilds the index. If ES is down, search transparently falls back to Postgres.

## API
All routes except auth need the session cookie.

| Method | Path | Notes |
|---|---|---|
| GET | `/api/auth/google` | starts Google OAuth |
| GET | `/api/auth/me`, POST `/api/auth/logout` | |
| POST | `/api/emails/schedule` | `{subject, body, recipients[], startTime, delaySeconds, hourlyLimit?, idempotencyKey?}` |
| GET | `/api/emails?tab=scheduled\|sent&q=&page=&limit=` | scheduled = scheduled+processing, sent = sent+failed |
| GET | `/api/emails/stats`, `/api/emails/senders` | |
| POST | `/api/emails/reindex` | rebuild ES index |
| GET/POST/DELETE | `/api/slack/connect`, `/status`, `/test`, `/` | |
| GET | `/admin/queues` | Bull Board (basic auth) |

Load test: `cd backend && npm run load-test -- --count 1000 --limit 50 --delay 0 --email you@gmail.com` (use the email you logged in with, so the rows appear on your dashboard and the Slack alert reaches you).

## Features implemented
**Backend:** TypeScript + Express, Postgres, BullMQ delayed jobs (no cron), multiple Ethereal senders, restart persistence + boot reconciliation, 3-layer idempotency, configurable concurrency, global min delay, per-sender hourly limit across workers (Redis Lua), parking into later windows, SMTP retry with backoff then `failed`, Slack OAuth + live alert, Elasticsearch indexing/search, Bull Board.
**Frontend (React + TS + Tailwind):** real Google login, header with name/email/avatar/logout, Scheduled and Sent tabs with live counts, Compose modal (subject, body, CSV/text upload with detected-count, start time, delay, hourly limit, schedule summary), tables with skeleton loading, empty states, error + retry, pagination, search, toasts, Slack connect/test/disconnect, link to the queue monitor, responsive layout. Reusable `ui/` components (Button, Field, Modal, DataTable, Tabs, Badge, Toast, ...).

## What was verified
Run against real Postgres 16 and Redis 7 with a local fake SMTP server and fake Slack webhook:
- 10 emails, limit 2/hour/sender, 3 senders: **6 sent, 4 parked one hour ahead, 3 Slack alerts (one per sender)**.
- `kill -9` the API, restart: 6 emails sent **once each, within ~0.2s of their due times**.
- Wipe all of Redis, restart: all emails rebuilt from Postgres and sent once.
- 1000-email burst with `kill -9` mid-send: **150 delivered, 0 duplicates, exactly 50 per sender**, 850 parked across the next 6 hours.
- SMTP down: 3 attempts, then `failed`, rate-limit slots released.
- Same idempotency key submitted 6 times (5 in parallel): 1 batch.
- Backend/frontend typecheck, production build, unit tests (10).

**Not verified here (needs your credentials/network):** real Google and Slack OAuth round trips, Ethereal account creation, and Elasticsearch (the sandbox has none; the Postgres fallback was tested). The code paths are written to spec but please run them once before the demo.

## Assumptions, shortcuts and trade-offs
- **Figma:** the link in the problem statement was empty, so the UI is designed from the written requirements.
- **Crash window:** if a worker dies *after* SMTP accepts a message but *before* the DB update, that one email can be re-sent after the lock expires (a tiny window; at-least-once there). The stable Message-ID lets receivers de-duplicate. Exactly-once across an SMTP boundary needs provider-side idempotency, which Ethereal doesn't offer.
- Hour windows are **UTC clock hours**, not rolling 60-minute windows (cheaper and deterministic; a burst can straddle a boundary).
- Mixed hourly limits for the same sender are compared per job against one shared counter.
- Spacing is global, not per sender.
- Failed emails show in the Sent tab with the failure time in `sent_at`.
- Sender SMTP passwords are stored in plaintext in Postgres (they are throwaway Ethereal credentials). A real system would encrypt them.
- Bull Board uses basic auth with env credentials.

## Demo script (≈5 min)
1. Log in with Google; show header (name/email/avatar). Connect Slack, click **Test**.
2. Compose: upload a CSV, show the detected count, schedule ~20 emails starting in 1 min with 2s delay.
3. Show **Scheduled** tab, then watch rows move to **Sent** (click **Preview** for one). Open **Queue monitor**.
4. **Restart:** schedule emails 2 min out, stop the server (Ctrl+C or `kill -9`), start it again, show they still send on time exactly once.
5. **Rate limit:** `npm run load-test -- --count 1000 --limit 5 --email you@gmail.com`: show the Slack message arriving, parked jobs in Bull Board, and the dashboard still responsive.
6. Search a recipient in the search box.
