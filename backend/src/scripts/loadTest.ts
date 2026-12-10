/**
 * Load / behaviour-under-load demo.
 *
 *   npm run load-test -- --count 1000 --limit 50 --delay 0
 *
 * Creates (or reuses) a demo user and schedules `count` emails for the same
 * instant. With N senders and an hourly limit L, only N*L emails go out in the
 * current hour; the rest are parked (not dropped) in the following hour windows.
 * Watch it live in Bull Board: /admin/queues
 */
import { migrate } from '../db/migrate';
import { pool } from '../db/pool';
import { emailQueue } from '../queue/emailQueue';
import { redis } from '../queue/connection';
import { scheduleBatch } from '../services/emailService';
import { ensureSenders } from '../services/senders';

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? Number(process.argv[i + 1]) : fallback;
}

async function main() {
  const count = arg('count', 1000);
  const limit = arg('limit', 50);
  const delay = arg('delay', 0);

  await migrate();
  await ensureSenders();

  // --email you@gmail.com attaches the burst to your real (already logged-in) account, so the
  // rows show on your dashboard and the Slack alert goes to your Slack. Without it, a demo user is used.
  const emailIdx = process.argv.indexOf('--email');
  const targetEmail = emailIdx > -1 ? process.argv[emailIdx + 1] : null;
  let userId: string;
  if (targetEmail) {
    const found = await pool.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [targetEmail]);
    if (!found.rows[0]) throw new Error(`No user with email ${targetEmail}. Log in through the app once first.`);
    userId = found.rows[0].id;
  } else {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO users (google_id, email, name) VALUES ('load-test', 'loadtest@example.com', 'Load Test')
       ON CONFLICT (google_id) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    );
    userId = rows[0].id;
  }

  const recipients = Array.from({ length: count }, (_, i) => `lead${i}@example.com`);
  const t0 = Date.now();
  const result = await scheduleBatch(userId, {
    subject: `Load test ${new Date().toISOString()}`,
    body: 'Hello from the load test.',
    recipients,
    startTime: new Date(),
    delayMs: delay * 1000,
    hourlyLimit: limit,
  });
  console.log(`scheduled ${result.scheduled} emails in ${Date.now() - t0}ms`, result);
  console.log('queue counts:', await emailQueue.getJobCounts());
  console.log('Open /admin/queues for the live queue, and the dashboard for the emails.');

  await emailQueue.close();
  await pool.end();
  redis.disconnect();
  // BullMQ does not close connections it was handed, so exit explicitly.
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
