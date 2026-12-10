import { randomUUID } from 'crypto';
import { env } from '../config/env';
import { pool } from '../db/pool';
import { enqueueEmails } from '../queue/emailQueue';
import { EmailRow } from '../types';
import { ApiError } from '../utils/errors';
import { chunk, normalizeRecipients, planSchedule } from '../utils/schedule';
import { indexEmails, searchEmails } from './search';
import { listSenders } from './senders';

export interface ScheduleInput {
  subject: string;
  body: string;
  recipients: string[];
  startTime: Date;
  delayMs: number;
  hourlyLimit?: number;
  idempotencyKey?: string;
}

export interface ScheduleResult {
  batchId: string;
  scheduled: number;
  skippedInvalid: number;
  skippedDuplicates: number;
  /** true when an identical request (same idempotencyKey) had already been accepted */
  alreadyExisted: boolean;
}

export async function scheduleBatch(userId: string, input: ScheduleInput): Promise<ScheduleResult> {
  const { valid, invalid, duplicates } = normalizeRecipients(input.recipients);
  if (valid.length === 0) throw new ApiError(400, 'No valid recipient email addresses were provided');

  const senders = await listSenders();
  if (senders.length === 0) throw new ApiError(503, 'No sender accounts are configured yet');

  const hourlyLimit = input.hourlyLimit ?? env.maxEmailsPerHourPerSender;

  if (input.idempotencyKey) {
    const existing = await pool.query<{ id: string; total: number }>(
      'SELECT id, total FROM email_batches WHERE user_id = $1 AND idempotency_key = $2',
      [userId, input.idempotencyKey],
    );
    if (existing.rows[0]) {
      return {
        batchId: existing.rows[0].id,
        scheduled: existing.rows[0].total,
        skippedInvalid: invalid.length,
        skippedDuplicates: duplicates,
        alreadyExisted: true,
      };
    }
  }

  const times = planSchedule(input.startTime, input.delayMs, valid.length);
  const batchId = randomUUID();
  const ids = valid.map(() => randomUUID());

  // 1) Durable write first. If anything below fails, boot-time reconciliation
  //    re-enqueues rows still marked 'scheduled', so nothing is ever lost.
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    try {
      await client.query(
        `INSERT INTO email_batches (id, user_id, idempotency_key, subject, total, start_time, delay_ms, hourly_limit)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [batchId, userId, input.idempotencyKey ?? null, input.subject, valid.length, input.startTime, input.delayMs, hourlyLimit],
      );
    } catch (err) {
      // concurrent duplicate submit with the same idempotency key
      if ((err as { code?: string }).code === '23505') {
        await client.query('ROLLBACK');
        const dup = await pool.query<{ id: string; total: number }>(
          'SELECT id, total FROM email_batches WHERE user_id = $1 AND idempotency_key = $2',
          [userId, input.idempotencyKey],
        );
        return {
          batchId: dup.rows[0].id,
          scheduled: dup.rows[0].total,
          skippedInvalid: invalid.length,
          skippedDuplicates: duplicates,
          alreadyExisted: true,
        };
      }
      throw err;
    }

    const indexes = valid.map((_, i) => i);
    for (const group of chunk(indexes, 500)) {
      const values: unknown[] = [];
      const placeholders = group.map((i, n) => {
        const o = n * 9;
        // round-robin across senders so load (and hourly limits) spread evenly
        const sender = senders[i % senders.length];
        values.push(ids[i], userId, batchId, sender.id, valid[i], input.subject, input.body, times[i], hourlyLimit);
        return `(${Array.from({ length: 9 }, (_, k) => `$${o + k + 1}`).join(',')})`;
      });
      await client.query(
        `INSERT INTO emails (id, user_id, batch_id, sender_id, to_email, subject, body, scheduled_at, hourly_limit)
         VALUES ${placeholders.join(',')}`,
        values,
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }

  // 2) Hand over to BullMQ (delayed jobs, jobId = email id => idempotent).
  try {
    for (const group of chunk(valid.map((_, i) => i), 500)) {
      await enqueueEmails(group.map((i) => ({ emailId: ids[i], scheduledAt: times[i] })));
    }
  } catch (err) {
    console.error('[schedule] enqueue failed; boot reconcile will pick the rows up:', (err as Error).message);
  }

  // 3) Make them searchable (best effort).
  void indexEmails(ids);

  return {
    batchId,
    scheduled: valid.length,
    skippedInvalid: invalid.length,
    skippedDuplicates: duplicates,
    alreadyExisted: false,
  };
}

export type Tab = 'scheduled' | 'sent';
const TAB_STATUSES: Record<Tab, string[]> = {
  scheduled: ['scheduled', 'processing'],
  sent: ['sent', 'failed'],
};

export interface EmailDto {
  id: string;
  toEmail: string;
  subject: string;
  status: string;
  scheduledAt: string;
  sentAt: string | null;
  senderEmail: string;
  previewUrl: string | null;
  error: string | null;
  attempts: number;
}

type JoinedRow = EmailRow & { sender_email: string };

const toDto = (r: JoinedRow): EmailDto => ({
  id: r.id,
  toEmail: r.to_email,
  subject: r.subject,
  status: r.status,
  scheduledAt: new Date(r.scheduled_at).toISOString(),
  sentAt: r.sent_at ? new Date(r.sent_at).toISOString() : null,
  senderEmail: r.sender_email,
  previewUrl: r.preview_url,
  error: r.error,
  attempts: r.attempts,
});

export interface ListResult {
  items: EmailDto[];
  total: number;
  page: number;
  limit: number;
  searchEngine: 'elasticsearch' | 'postgres' | 'none';
}

export async function listEmails(
  userId: string,
  opts: { tab: Tab; q?: string; page: number; limit: number },
): Promise<ListResult> {
  const statuses = TAB_STATUSES[opts.tab];
  const offset = (opts.page - 1) * opts.limit;
  const q = opts.q?.trim();

  // Search path: Elasticsearch finds ids; Postgres (source of truth) supplies fresh rows.
  if (q) {
    const hit = await searchEmails({ userId, q, statuses, from: offset, size: opts.limit });
    if (hit) {
      if (hit.ids.length === 0) {
        return { items: [], total: hit.total, page: opts.page, limit: opts.limit, searchEngine: 'elasticsearch' };
      }
      const { rows } = await pool.query<JoinedRow>(
        `SELECT e.*, s.email AS sender_email FROM emails e JOIN senders s ON s.id = e.sender_id
          WHERE e.id = ANY($1::uuid[]) AND e.user_id = $2`,
        [hit.ids, userId],
      );
      const byId = new Map(rows.map((r) => [r.id, r]));
      const ordered = hit.ids.map((id) => byId.get(id)).filter((r): r is JoinedRow => Boolean(r));
      return {
        items: ordered.map(toDto),
        total: hit.total,
        page: opts.page,
        limit: opts.limit,
        searchEngine: 'elasticsearch',
      };
    }
  }

  const params: unknown[] = [userId, statuses];
  let where = 'e.user_id = $1 AND e.status = ANY($2)';
  if (q) {
    params.push(`%${q}%`);
    where += ` AND (e.to_email ILIKE $3 OR e.subject ILIKE $3 OR e.body ILIKE $3)`;
  }
  const order =
    opts.tab === 'scheduled' ? 'e.scheduled_at ASC, e.id' : 'e.sent_at DESC NULLS LAST, e.scheduled_at DESC, e.id';

  const [list, count] = await Promise.all([
    pool.query<JoinedRow>(
      `SELECT e.*, s.email AS sender_email FROM emails e JOIN senders s ON s.id = e.sender_id
        WHERE ${where} ORDER BY ${order} LIMIT ${opts.limit} OFFSET ${offset}`,
      params,
    ),
    pool.query<{ count: string }>(`SELECT count(*)::text AS count FROM emails e WHERE ${where}`, params),
  ]);

  return {
    items: list.rows.map(toDto),
    total: Number(count.rows[0].count),
    page: opts.page,
    limit: opts.limit,
    searchEngine: q ? 'postgres' : 'none',
  };
}

export async function getStats(userId: string): Promise<Record<string, number>> {
  const { rows } = await pool.query<{ status: string; count: string }>(
    'SELECT status, count(*)::text AS count FROM emails WHERE user_id = $1 GROUP BY status',
    [userId],
  );
  const out: Record<string, number> = { scheduled: 0, processing: 0, sent: 0, failed: 0 };
  for (const r of rows) out[r.status] = Number(r.count);
  return out;
}
