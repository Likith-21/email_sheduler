import { redis } from './connection';
import { windowOf } from '../utils/schedule';

/**
 * Per-sender hourly rate limiter, backed by Redis so it is correct across any
 * number of worker processes / API instances.
 *
 * Model: "slot reservation". Each email reserves one slot in the first hour
 * window (starting from the current one) whose counter for that sender is
 * below the limit. The check-and-increment is one atomic Lua script, so two
 * workers can never both take the last slot.
 *
 *  - Reserved window == current window  -> send now.
 *  - Reserved window  > current window  -> the limit was hit; the job is
 *    delayed (never dropped / failed) to the start of that later window.
 *
 * Because reservations are handed out in arrival order, overflow emails line
 * up in the following windows first-come-first-served (order preserved), and
 * each delayed email is rescheduled exactly once instead of bouncing every
 * hour.
 */
const RESERVE_LUA = `
local prefix  = KEYS[1]
local limit   = tonumber(ARGV[1])
local start   = tonumber(ARGV[2])
local maxScan = tonumber(ARGV[3])
local w = start
for _ = 0, maxScan do
  local key = prefix .. ':' .. w
  local used = tonumber(redis.call('GET', key) or '0')
  if used < limit then
    redis.call('INCR', key)
    redis.call('EXPIRE', key, (w - start + 2) * 3600)
    return w
  end
  w = w + 1
end
return -1
`;

redis.defineCommand('reserveEmailSlot', { numberOfKeys: 1, lua: RESERVE_LUA });

type ReserveFn = (key: string, limit: number, startWindow: number, maxScan: number) => Promise<number>;
const reserveFn = (redis as unknown as { reserveEmailSlot: ReserveFn }).reserveEmailSlot.bind(redis);

/** How many future hour windows we are willing to scan (~208 days). */
const MAX_WINDOW_SCAN = 5000;

const counterKey = (senderId: string) => `rl:sender:${senderId}`;
const counterKeyFor = (senderId: string, window: number) => `${counterKey(senderId)}:${window}`;

/** Reserve a send slot. Returns the hour window the email may be sent in. */
export async function reserveSlot(senderId: string, limit: number, nowMs = Date.now()): Promise<number> {
  const w = await reserveFn(counterKey(senderId), limit, windowOf(nowMs), MAX_WINDOW_SCAN);
  if (w < 0) throw new Error('Rate limit horizon exhausted: no free window found');
  return w;
}

/**
 * Global minimum spacing between sends (MIN_DELAY_BETWEEN_EMAILS_MS), shared by
 * every worker through Redis. Each actual send atomically claims the next free
 * time slot `max(now, lastSlot + minDelay)` and sleeps until it.
 *
 * It is deliberately applied only to emails that are really about to be sent.
 * (BullMQ's built-in limiter sits in front of *every* job, so jobs that are
 * merely being parked for the next hour would burn spacing slots too: parking
 * 1000 jobs at 2s each would take ~33 minutes and block newly due emails.)
 */
const SPACING_LUA = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local gap = tonumber(ARGV[1])
local last = tonumber(redis.call('GET', KEYS[1]) or '0')
local at = math.max(now, last + gap)
redis.call('SET', KEYS[1], at, 'PX', (at - now) + gap + 60000)
return at - now
`;

redis.defineCommand('claimSendSpacing', { numberOfKeys: 1, lua: SPACING_LUA });
const spacingFn = (redis as unknown as { claimSendSpacing: (key: string, gapMs: number) => Promise<number> })
  .claimSendSpacing.bind(redis);

/** Milliseconds this send must wait to honour the global minimum gap between sends. */
export async function claimSendSpacing(minDelayMs: number): Promise<number> {
  if (minDelayMs <= 0) return 0;
  return Number(await spacingFn('rl:send-spacing', minDelayMs));
}

/** Give a slot back (used when a send fails, so failures don't eat capacity). */
export async function releaseSlot(senderId: string, window: number): Promise<void> {
  const key = counterKeyFor(senderId, window);
  const v = await redis.decr(key);
  if (v < 0) await redis.set(key, 0, 'EX', 7200);
}

/** Current usage of a sender in a window (for diagnostics / tests). */
export async function usage(senderId: string, window: number): Promise<number> {
  return Number((await redis.get(counterKeyFor(senderId, window))) ?? 0);
}

/**
 * True exactly once per (sender, window): used to send a single Slack
 * notification when a sender's limit is first hit instead of one per email.
 */
export async function claimLimitNotification(senderId: string, userId: string, window: number): Promise<boolean> {
  const res = await redis.set(`rl:notified:${senderId}:${userId}:${window}`, '1', 'EX', 7200, 'NX');
  return res === 'OK';
}
