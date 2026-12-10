import { Client } from '@elastic/elasticsearch';
import { env } from '../config/env';
import { pool } from '../db/pool';
import { chunk } from '../utils/schedule';

const INDEX = 'emails';

export const es = env.elasticsearchEnabled ? new Client({ node: env.elasticsearchUrl }) : null;

export interface SearchDoc {
  id: string;
  userId: string;
  toEmail: string;
  subject: string;
  body: string;
  status: string;
  senderEmail: string;
  scheduledAt: string;
  sentAt: string | null;
}

type EmailDocSource = {
  id: string;
  user_id: string;
  to_email: string;
  subject: string;
  body: string;
  status: string;
  sender_email: string;
  scheduled_at: Date;
  sent_at: Date | null;
};

const toDoc = (r: EmailDocSource): SearchDoc => ({
  id: r.id,
  userId: r.user_id,
  toEmail: r.to_email,
  subject: r.subject,
  body: r.body,
  status: r.status,
  senderEmail: r.sender_email,
  scheduledAt: new Date(r.scheduled_at).toISOString(),
  sentAt: r.sent_at ? new Date(r.sent_at).toISOString() : null,
});

export async function ensureIndex(): Promise<void> {
  if (!es) return;
  try {
    const exists = await es.indices.exists({ index: INDEX });
    if (exists) return;
    await es.indices.create({
      index: INDEX,
      mappings: {
        properties: {
          id: { type: 'keyword' },
          userId: { type: 'keyword' },
          toEmail: { type: 'text', fields: { keyword: { type: 'keyword' } } },
          subject: { type: 'text' },
          body: { type: 'text' },
          status: { type: 'keyword' },
          senderEmail: { type: 'keyword' },
          scheduledAt: { type: 'date' },
          sentAt: { type: 'date' },
        },
      },
    });
    console.log('[search] created Elasticsearch index "emails"');
  } catch (err) {
    console.error('[search] Elasticsearch unavailable, search falls back to Postgres:', (err as Error).message);
  }
}

/** Bulk (re)index emails by id, reading the fresh row from Postgres. Never throws. */
export async function indexEmails(ids: string[]): Promise<void> {
  if (!es || ids.length === 0) return;
  try {
    for (const group of chunk(ids, 1000)) {
      const { rows } = await pool.query<EmailDocSource>(
        `SELECT e.id, e.user_id, e.to_email, e.subject, e.body, e.status, e.scheduled_at, e.sent_at,
                s.email AS sender_email
           FROM emails e JOIN senders s ON s.id = e.sender_id
          WHERE e.id = ANY($1::uuid[])`,
        [group],
      );
      const operations = rows.flatMap((r) => [{ index: { _index: INDEX, _id: r.id } }, toDoc(r)]);
      if (operations.length === 0) continue;
      const res = await es.bulk({ operations, refresh: false });
      if (res.errors) console.error('[search] some documents failed to index');
    }
  } catch (err) {
    console.error('[search] index failed (non-fatal):', (err as Error).message);
  }
}

export const indexEmail = (id: string) => indexEmails([id]);

/** Rebuild the whole index from Postgres (source of truth). */
export async function reindexAll(): Promise<number> {
  if (!es) return 0;
  await ensureIndex();
  const { rows } = await pool.query<{ id: string }>('SELECT id FROM emails');
  await indexEmails(rows.map((r) => r.id));
  return rows.length;
}

export interface SearchResult {
  ids: string[];
  total: number;
}

/** Returns null when Elasticsearch is disabled/unavailable so the caller can fall back. */
export async function searchEmails(opts: {
  userId: string;
  q: string;
  statuses: string[];
  from: number;
  size: number;
}): Promise<SearchResult | null> {
  if (!es) return null;
  try {
    const q = opts.q.trim();
    const res = await es.search<SearchDoc>({
      index: INDEX,
      from: opts.from,
      size: opts.size,
      track_total_hits: true,
      _source: false,
      query: {
        bool: {
          filter: [{ term: { userId: opts.userId } }, { terms: { status: opts.statuses } }],
          must: [
            {
              bool: {
                should: [
                  { multi_match: { query: q, fields: ['toEmail^3', 'subject^2', 'body'], fuzziness: 'AUTO' } },
                  { wildcard: { 'toEmail.keyword': { value: `*${q.toLowerCase()}*`, case_insensitive: true } } },
                ],
                minimum_should_match: 1,
              },
            },
          ],
        },
      },
      sort: [{ _score: { order: 'desc' as const } }, { scheduledAt: { order: 'desc' as const } }],
    });
    const total = typeof res.hits.total === 'number' ? res.hits.total : (res.hits.total?.value ?? 0);
    return { ids: res.hits.hits.map((h) => String(h._id)), total };
  } catch (err) {
    console.error('[search] query failed, falling back to Postgres:', (err as Error).message);
    return null;
  }
}
