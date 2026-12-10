import { DelayedError, Job } from 'bullmq';
import nodemailer, { Transporter } from 'nodemailer';
import { env } from '../config/env';
import { pool } from '../db/pool';
import { indexEmail } from '../services/search';
import { notifyRateLimitHit } from '../services/slack';
import { EmailJobData, EmailRow, SenderRow } from '../types';
import { windowOf, windowStartMs } from '../utils/schedule';
import { claimLimitNotification, claimSendSpacing, releaseSlot, reserveSlot } from './rateLimiter';

const transporters = new Map<string, Transporter>();

async function getTransporter(senderId: string): Promise<{ sender: SenderRow; transporter: Transporter }> {
  const { rows } = await pool.query<SenderRow>('SELECT * FROM senders WHERE id = $1', [senderId]);
  const sender = rows[0];
  if (!sender) throw new Error(`Sender ${senderId} not found`);
  let transporter = transporters.get(sender.id);
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: sender.host,
      port: sender.port,
      secure: sender.secure,
      auth: { user: sender.username, pass: sender.password },
    });
    transporters.set(sender.id, transporter);
  }
  return { sender, transporter };
}

/**
 * Idempotency gate. Atomically flips scheduled -> processing; only ONE worker
 * can win this UPDATE for a given email. A 'processing' row whose claim is
 * older than PROCESSING_LOCK_SECONDS is considered abandoned (worker crashed)
 * and may be taken over.
 */
async function claim(emailId: string): Promise<EmailRow | null> {
  const { rows } = await pool.query<EmailRow>(
    `UPDATE emails
        SET status = 'processing', claimed_at = now(), updated_at = now()
      WHERE id = $1
        AND (status = 'scheduled'
             OR (status = 'processing' AND claimed_at < now() - ($2 || ' seconds')::interval))
      RETURNING *`,
    [emailId, String(env.processingLockSeconds)],
  );
  return rows[0] ?? null;
}

async function setScheduled(emailId: string, reservedWindow: number | null): Promise<void> {
  await pool.query(
    `UPDATE emails SET status = 'scheduled', claimed_at = NULL, reserved_window = $2, updated_at = now() WHERE id = $1`,
    [emailId, reservedWindow],
  );
}

/**
 * Processes one email job. Possible outcomes:
 *  - sent             -> row 'sent', job completes
 *  - rate limited     -> row back to 'scheduled', job moved to the next free hour window (DelayedError)
 *  - SMTP failure     -> slot released; retry with backoff, final failure marks row 'failed'
 *  - already handled  -> no-op (duplicate / stalled-job re-delivery)
 */
export async function processEmailJob(job: Job<EmailJobData>, token?: string): Promise<string> {
  const { emailId } = job.data;

  const email = await claim(emailId);
  if (!email) {
    const { rows } = await pool.query<Pick<EmailRow, 'status' | 'claimed_at'>>(
      'SELECT status, claimed_at FROM emails WHERE id = $1',
      [emailId],
    );
    const cur = rows[0];
    if (!cur) return 'skipped:missing';
    if (cur.status === 'processing' && cur.claimed_at && token) {
      // Another worker is mid-send. Come back after its lock expires rather than
      // dropping the job (covers a worker that died after claiming).
      const retryAt = cur.claimed_at.getTime() + env.processingLockSeconds * 1000 + 1000;
      await job.moveToDelayed(retryAt, token);
      throw new DelayedError();
    }
    return `skipped:${cur.status}`; // already sent / failed -> never send twice
  }

  // ---- Hourly rate limit (Redis, atomic, shared by all workers) -------------
  const now = Date.now();
  const currentWindow = windowOf(now);
  let window = email.reserved_window === null ? null : Number(email.reserved_window);

  // A reservation for a window that has already passed is stale (e.g. downtime) -> reserve again.
  if (window === null || window < currentWindow) {
    window = await reserveSlot(email.sender_id, email.hourly_limit, now);
  }

  if (window > currentWindow) {
    // Limit reached for this hour: park the email in the first window that has capacity.
    await setScheduled(email.id, window);
    const resumeAt = new Date(windowStartMs(window));

    if (await claimLimitNotification(email.sender_id, email.user_id, currentWindow)) {
      const { rows } = await pool.query<{ email: string }>('SELECT email FROM senders WHERE id = $1', [email.sender_id]);
      void notifyRateLimitHit(email.user_id, {
        senderEmail: rows[0]?.email ?? email.sender_id,
        limit: email.hourly_limit,
        resumeAt,
      }).then((ok) => console.log(`[rate-limit] sender ${rows[0]?.email} hit ${email.hourly_limit}/h; slack notified=${ok}`));
    }

    if (!token) throw new Error('Cannot delay job without a lock token');
    await job.moveToDelayed(resumeAt.getTime(), token);
    throw new DelayedError();
  }

  // Persist the reservation so a crash/retry re-uses it instead of consuming a second slot.
  await pool.query('UPDATE emails SET reserved_window = $2 WHERE id = $1', [email.id, window]);

  // ---- Send -----------------------------------------------------------------
  try {
    // Global minimum gap between sends (shared across all workers via Redis).
    const waitMs = await claimSendSpacing(env.minDelayBetweenEmailsMs);
    if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));

    const { sender, transporter } = await getTransporter(email.sender_id);
    const info = await transporter.sendMail({
      from: `"ReachInbox Scheduler" <${sender.email}>`,
      to: email.to_email,
      subject: email.subject,
      text: email.body,
      // Stable Message-ID per email id: if a send is ever repeated, receivers can de-duplicate.
      messageId: `<${email.id}@reachinbox-scheduler.local>`,
    });
    const previewUrl = nodemailer.getTestMessageUrl(info) || null;

    await pool.query(
      `UPDATE emails
          SET status = 'sent', sent_at = now(), attempts = attempts + 1, message_id = $2,
              preview_url = $3, error = NULL, claimed_at = NULL, updated_at = now()
        WHERE id = $1`,
      [email.id, info.messageId ?? null, previewUrl],
    );
    void indexEmail(email.id);
    return 'sent';
  } catch (err) {
    const message = (err as Error).message;
    await releaseSlot(email.sender_id, window).catch(() => undefined);

    const attemptsSoFar = email.attempts + 1;
    const isFinal = job.attemptsMade + 1 >= (job.opts.attempts ?? env.jobAttempts);

    if (isFinal) {
      await pool.query(
        `UPDATE emails
            SET status = 'failed', sent_at = now(), attempts = $2, error = $3,
                reserved_window = NULL, claimed_at = NULL, updated_at = now()
          WHERE id = $1`,
        [email.id, attemptsSoFar, message.slice(0, 500)],
      );
      void indexEmail(email.id);
    } else {
      await pool.query(
        `UPDATE emails
            SET status = 'scheduled', attempts = $2, error = $3,
                reserved_window = NULL, claimed_at = NULL, updated_at = now()
          WHERE id = $1`,
        [email.id, attemptsSoFar, message.slice(0, 500)],
      );
    }
    throw err; // lets BullMQ apply the retry/backoff policy
  }
}
