import { Worker } from 'bullmq';
import { env } from '../config/env';
import { EmailJobData } from '../types';
import { createRedis } from './connection';
import { QUEUE_NAME } from './emailQueue';
import { processEmailJob } from './processor';

/**
 * BullMQ worker.
 *  - concurrency: WORKER_CONCURRENCY jobs in parallel per process
 *  - min delay between sends: enforced inside the processor by a Redis-backed
 *    global spacing gate (see rateLimiter.ts), so it holds across all workers.
 */
export function startWorker(): Worker<EmailJobData> {
  const worker = new Worker<EmailJobData>(QUEUE_NAME, (job, token) => processEmailJob(job, token), {
    connection: createRedis(),
    concurrency: env.workerConcurrency,
  });

  worker.on('completed', (job, result) => console.log(`[worker] job ${job.id} -> ${result}`));
  worker.on('failed', (job, err) =>
    console.warn(`[worker] job ${job?.id} failed (attempt ${job?.attemptsMade}/${job?.opts.attempts}): ${err.message}`),
  );
  worker.on('error', (err) => console.error('[worker] error', err.message));

  console.log(
    `[worker] started: concurrency=${env.workerConcurrency}, min delay between sends=${env.minDelayBetweenEmailsMs}ms`,
  );
  return worker;
}
