import nodemailer from 'nodemailer';
import { env } from '../config/env';
import { pool } from '../db/pool';
import { SenderRow } from '../types';

export async function listSenders(): Promise<SenderRow[]> {
  const { rows } = await pool.query<SenderRow>('SELECT * FROM senders ORDER BY created_at, email');
  return rows;
}

async function insertSender(s: Omit<SenderRow, 'id'>): Promise<void> {
  await pool.query(
    `INSERT INTO senders (email, host, port, secure, username, password)
     VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (email) DO NOTHING`,
    [s.email, s.host, s.port, s.secure, s.username, s.password],
  );
}

/**
 * Make sure SENDER_COUNT Ethereal sender accounts exist.
 *  - If ETHEREAL_USER / ETHEREAL_PASS are set they become the first sender.
 *  - The rest are auto-provisioned through Ethereal's free account API.
 * Accounts are stored in Postgres so they survive restarts.
 */
export async function ensureSenders(): Promise<SenderRow[]> {
  let senders = await listSenders();

  if (env.etherealUser && env.etherealPass && !senders.some((s) => s.email === env.etherealUser)) {
    await insertSender({
      email: env.etherealUser,
      host: 'smtp.ethereal.email',
      port: 587,
      secure: false,
      username: env.etherealUser,
      password: env.etherealPass,
    });
    senders = await listSenders();
  }

  while (senders.length < env.senderCount) {
    try {
      const acct = await nodemailer.createTestAccount();
      await insertSender({
        email: acct.user,
        host: acct.smtp.host,
        port: acct.smtp.port,
        secure: acct.smtp.secure,
        username: acct.user,
        password: acct.pass,
      });
      console.log(`[senders] provisioned Ethereal sender ${acct.user}`);
    } catch (err) {
      console.error(
        '[senders] could not create an Ethereal account (no internet?). Set ETHEREAL_USER/ETHEREAL_PASS manually.',
        (err as Error).message,
      );
      break;
    }
    senders = await listSenders();
  }

  if (senders.length === 0) {
    console.warn('[senders] no senders available - scheduling will fail until one is configured');
  }
  return senders;
}
