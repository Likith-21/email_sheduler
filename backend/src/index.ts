import { createApp } from './app';
import { env } from './config/env';
import { migrate } from './db/migrate';
import { pool } from './db/pool';
import { emailQueue } from './queue/emailQueue';
import { reconcileQueue } from './queue/reconcile';
import { startWorker } from './queue/worker';
import { ensureIndex } from './services/search';
import { ensureSenders } from './services/senders';

async function main() {
  await migrate();
  await ensureSenders();
  await ensureIndex();

  // Rebuild any missing jobs from Postgres BEFORE workers start pulling.
  await reconcileQueue();

  const worker = env.runWorkerInApi ? startWorker() : null;

  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(`[api] listening on ${env.backendUrl}`);
    console.log(`[api] queue dashboard: ${env.backendUrl}/admin/queues`);
  });

  // Graceful shutdown: let in-flight sends finish so none is interrupted/duplicated.
  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    console.log(`[api] ${signal} received, shutting down...`);
    server.close();
    await worker?.close();
    await emailQueue.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[fatal] failed to start', err);
  process.exit(1);
});
