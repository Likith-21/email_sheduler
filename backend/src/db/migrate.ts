import { pool } from './pool';

/**
 * Idempotent schema bootstrap. A Postgres advisory lock makes it safe when the API
 * and a standalone worker boot at the same moment.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  google_id   TEXT UNIQUE NOT NULL,
  email       TEXT NOT NULL,
  name        TEXT NOT NULL,
  avatar_url  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS slack_connections (
  user_id     UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  webhook_url TEXT NOT NULL,
  channel     TEXT,
  team_name   TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS senders (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email       TEXT UNIQUE NOT NULL,
  host        TEXT NOT NULL,
  port        INT  NOT NULL,
  secure      BOOLEAN NOT NULL DEFAULT false,
  username    TEXT NOT NULL,
  password    TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS email_batches (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idempotency_key TEXT,
  subject         TEXT NOT NULL,
  total           INT  NOT NULL,
  start_time      TIMESTAMPTZ NOT NULL,
  delay_ms        INT  NOT NULL,
  hourly_limit    INT  NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS email_batches_idem_idx
  ON email_batches (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS emails (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  batch_id        UUID REFERENCES email_batches(id) ON DELETE SET NULL,
  sender_id       UUID NOT NULL REFERENCES senders(id),
  to_email        TEXT NOT NULL,
  subject         TEXT NOT NULL,
  body            TEXT NOT NULL,
  scheduled_at    TIMESTAMPTZ NOT NULL,
  hourly_limit    INT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'scheduled'
                  CHECK (status IN ('scheduled','processing','sent','failed')),
  reserved_window BIGINT,
  attempts        INT NOT NULL DEFAULT 0,
  claimed_at      TIMESTAMPTZ,
  sent_at         TIMESTAMPTZ,
  message_id      TEXT,
  preview_url     TEXT,
  error           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS emails_user_status_sched_idx ON emails (user_id, status, scheduled_at);
CREATE INDEX IF NOT EXISTS emails_status_sched_idx ON emails (status, scheduled_at);
`;

export async function migrate(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(727274)');
    await client.query(SCHEMA);
  } finally {
    await client.query('SELECT pg_advisory_unlock(727274)').catch(() => undefined);
    client.release();
  }
}
