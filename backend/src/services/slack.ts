import { env } from '../config/env';
import { pool } from '../db/pool';

export interface SlackConnection {
  user_id: string;
  webhook_url: string;
  channel: string | null;
  team_name: string | null;
}

export const slackConfigured = () => Boolean(env.slackClientId && env.slackClientSecret);

export function buildAuthorizeUrl(state: string): string {
  const url = new URL('https://slack.com/oauth/v2/authorize');
  url.searchParams.set('client_id', env.slackClientId);
  url.searchParams.set('scope', 'incoming-webhook');
  url.searchParams.set('redirect_uri', env.slackRedirectUri);
  url.searchParams.set('state', state);
  return url.toString();
}

interface SlackOAuthResponse {
  ok: boolean;
  error?: string;
  team?: { name?: string };
  incoming_webhook?: { url: string; channel?: string };
}

/** Exchange the OAuth `code` for an incoming-webhook URL and store it for the user. */
export async function completeOAuth(userId: string, code: string): Promise<SlackConnection> {
  const res = await fetch('https://slack.com/api/oauth.v2.access', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.slackClientId,
      client_secret: env.slackClientSecret,
      code,
      redirect_uri: env.slackRedirectUri,
    }),
  });
  const data = (await res.json()) as SlackOAuthResponse;
  if (!data.ok || !data.incoming_webhook?.url) {
    throw new Error(`Slack OAuth failed: ${data.error ?? 'no incoming webhook returned'}`);
  }
  const { rows } = await pool.query<SlackConnection>(
    `INSERT INTO slack_connections (user_id, webhook_url, channel, team_name)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (user_id) DO UPDATE
       SET webhook_url = EXCLUDED.webhook_url, channel = EXCLUDED.channel,
           team_name = EXCLUDED.team_name, created_at = now()
     RETURNING *`,
    [userId, data.incoming_webhook.url, data.incoming_webhook.channel ?? null, data.team?.name ?? null],
  );
  return rows[0];
}

export async function getConnection(userId: string): Promise<SlackConnection | null> {
  const { rows } = await pool.query<SlackConnection>('SELECT * FROM slack_connections WHERE user_id = $1', [userId]);
  return rows[0] ?? null;
}

export async function disconnect(userId: string): Promise<void> {
  await pool.query('DELETE FROM slack_connections WHERE user_id = $1', [userId]);
}

/**
 * Post a message to the user's Slack. Returns true when Slack accepted it.
 * Never throws: a missing connection means "don't notify", and a revoked
 * webhook (404/410) cleans the stale connection up so a reconnect just works.
 */
export async function sendSlackMessage(userId: string, text: string): Promise<boolean> {
  try {
    const conn = await getConnection(userId);
    if (!conn) return false;
    const res = await fetch(conn.webhook_url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    if (res.status === 404 || res.status === 410) {
      console.warn('[slack] webhook revoked, removing connection for user', userId);
      await disconnect(userId);
      return false;
    }
    if (!res.ok) {
      console.error('[slack] webhook responded', res.status, await res.text());
      return false;
    }
    return true;
  } catch (err) {
    console.error('[slack] failed to send message:', (err as Error).message);
    return false;
  }
}

export function notifyRateLimitHit(
  userId: string,
  info: { senderEmail: string; limit: number; resumeAt: Date },
): Promise<boolean> {
  return sendSlackMessage(
    userId,
    `:warning: *ReachInbox Scheduler - hourly limit reached*\n` +
      `Sender \`${info.senderEmail}\` hit its limit of *${info.limit} emails/hour*.\n` +
      `Remaining emails are queued (not dropped) and will resume at ${info.resumeAt.toUTCString()}.`,
  );
}
