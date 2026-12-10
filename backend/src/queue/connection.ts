import IORedis from 'ioredis';
import { env } from '../config/env';

/** BullMQ requires `maxRetriesPerRequest: null` on connections used by Workers. */
export function createRedis(): IORedis {
  const conn = new IORedis(env.redisUrl, { maxRetriesPerRequest: null });
  conn.on('error', (err) => console.error('[redis] error', err.message));
  return conn;
}

/** Shared connection for general commands (rate limiter, locks, dedupe keys). */
export const redis = createRedis();
