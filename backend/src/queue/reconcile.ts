import { env } from '../config/env';
import { pool } from '../db/pool';
import { chunk } from '../utils/schedule';
import { emailQueue, enqueueEmails } from './emailQueue';

/**
 * Boot-time self-healing. Postgres is the source of truth, Redis holds the
 * delayed jobs. After a restart (or if Redis lost data) we make sure every
 * email that still needs sending has a job:
 *
 *  1. Rows stuck in 'processing' past the lock window (worker died mid-send)
 *     go back to 'scheduled'.
 *  2. Every 'scheduled' row without a BullMQ job gets one, with the delay
 *     recomputed from scheduled_at (so it still fires at the right time).
 *
 * Re-adding is safe: jobId == email id, so BullMQ ignores duplicates, and the
 * worker's atomic DB claim prevents a second send.
 */
export async function reconcileQueue(): Promise<{ requeued: number; checked: number }> {
  await pool.query(
    `UPDATE emails SET status = 'scheduled', claimed_at = NULL, updated_at = now()
      WHERE status = 'processing' AND claimed_at < now() - ($1 || ' seconds')::interval`,
    [String(env.processingLockSeconds)],
  );

  const { rows } = await pool.query<{ id: string; scheduled_at: Date }>(
    `SELECT id, scheduled_at FROM emails WHERE status = 'scheduled' ORDER BY scheduled_at`,
  );

  let requeued = 0;
  for (const group of chunk(rows, 200)) {
    const existing = await Promise.all(group.map((r) => emailQueue.getJob(r.id)));
    const missing = group.filter((_, i) => !existing[i]);
    if (missing.length > 0) {
      await enqueueEmails(missing.map((r) => ({ emailId: r.id, scheduledAt: r.scheduled_at })));
      requeued += missing.length;
    }
  }
  console.log(`[reconcile] checked ${rows.length} scheduled emails, re-enqueued ${requeued} missing jobs`);
  return { requeued, checked: rows.length };
}
