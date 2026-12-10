import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { requireAuth } from '../middleware/auth';
import * as slack from '../services/slack';
import { ApiError, asyncHandler } from '../utils/errors';

const router = Router();
const dashboardUrl = (result: 'connected' | 'error') => {
  const url = new URL(env.streamlitFrontend ? '/' : '/dashboard', env.frontendUrl);
  url.searchParams.set('slack', result);
  return url.toString();
};

/** Signed, short-lived `state` binds the OAuth round-trip to the logged-in user (CSRF protection). */
const signState = (userId: string) => jwt.sign({ sub: userId, purpose: 'slack' }, env.jwtSecret, { expiresIn: '10m' });
function readState(state: string): string | null {
  try {
    const p = jwt.verify(state, env.jwtSecret) as jwt.JwtPayload;
    return p.purpose === 'slack' && typeof p.sub === 'string' ? p.sub : null;
  } catch {
    return null;
  }
}

// Browser navigation (full-page redirect), so the session cookie authenticates it.
router.get('/connect', requireAuth, (req, res) => {
  if (!slack.slackConfigured()) {
    throw new ApiError(500, 'Slack OAuth is not configured (set SLACK_CLIENT_ID / SLACK_CLIENT_SECRET)');
  }
  res.redirect(slack.buildAuthorizeUrl(signState(req.user!.id)));
});

router.get('/connect-url', requireAuth, (req, res) => {
  if (!slack.slackConfigured()) {
    throw new ApiError(503, 'Slack OAuth is not configured');
  }
  res.json({ url: slack.buildAuthorizeUrl(signState(req.user!.id)) });
});

// Slack redirects the browser back here after the user approves.
router.get(
  '/callback',
  asyncHandler(async (req, res) => {
    const { code, state, error } = req.query as Record<string, string | undefined>;
    if (error || !code || !state) return res.redirect(dashboardUrl('error'));
    const userId = readState(state);
    if (!userId) return res.redirect(dashboardUrl('error'));
    try {
      await slack.completeOAuth(userId, code);
      await slack.sendSlackMessage(userId, ':white_check_mark: ReachInbox Scheduler is connected. You will be alerted here when a sender hits its hourly limit.');
      res.redirect(dashboardUrl('connected'));
    } catch (err) {
      console.error('[slack] oauth failed:', (err as Error).message);
      res.redirect(dashboardUrl('error'));
    }
  }),
);

router.get(
  '/status',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conn = await slack.getConnection(req.user!.id);
    res.json({
      configured: slack.slackConfigured(),
      connected: Boolean(conn),
      channel: conn?.channel ?? null,
      team: conn?.team_name ?? null,
    });
  }),
);

router.post(
  '/test',
  requireAuth,
  asyncHandler(async (req, res) => {
    const ok = await slack.sendSlackMessage(req.user!.id, ':bell: Test message from ReachInbox Scheduler.');
    if (!ok) throw new ApiError(400, 'Slack is not connected (or the webhook was revoked)');
    res.json({ ok: true });
  }),
);

router.delete(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    await slack.disconnect(req.user!.id);
    res.json({ ok: true });
  }),
);

export default router;
