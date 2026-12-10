import { Queue } from 'bullmq';
import { env } from '../config/env';
import { EmailJobData } from '../types';
import { createRedis } from './connection';

export const QUEUE_NAME = 'email-send';

export const emailQueue = new Queue<EmailJobData>(QUEUE_NAME, {
  connection: createRedis(),
  defaultJobOptions: {
    attempts: env.jobAttempts,
    backoff: { type: 'exponential', delay: env.jobBackoffMs },
    removeOnComplete: { age: 3600, count: 2000 },
    removeOnFail: { age: 24 * 3600 },
  },
});

export interface JobToAdd {
  emailId: string;
  scheduledAt: Date;
}

/**
 * Add delayed jobs. `jobId = emailId` is the idempotency key: BullMQ silently
 * ignores an add whose jobId already exists, so calling this twice (retry,
 * restart reconcile, double submit) can never enqueue the same email twice.
 */
export async function enqueueEmails(items: JobToAdd[]): Promise<void> {
  const now = Date.now();
  await emailQueue.addBulk(
    items.map((i) => ({
      name: 'send',
      data: { emailId: i.emailId },
      opts: { jobId: i.emailId, delay: Math.max(0, i.scheduledAt.getTime() - now) },
    })),
  );
}
