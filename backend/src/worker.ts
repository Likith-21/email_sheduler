import { migrate } from './db/migrate';
import { pool } from './db/pool';
import { emailQueue } from './queue/emailQueue';
import { reconcileQueue } from './queue/reconcile';
import { startWorker } from './queue/worker';
import { ensureIndex } from './services/search';
import { ensureSenders } from './services/senders';

/** Standalone worker process (use with RUN_WORKER_IN_API=false) to scale sending horizontally. */
async function main() {
  await migrate();
  await ensureSenders();
  await ensureIndex();
  await reconcileQueue();
  const worker = startWorker();

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    console.log(`[worker] ${signal} received, draining...`);
    await worker.close();
    await emailQueue.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[fatal] worker failed to start', err);
  process.exit(1);
});
