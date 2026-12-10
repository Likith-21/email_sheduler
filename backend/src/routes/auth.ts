import { randomBytes } from 'crypto';
import { Router } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { env } from '../config/env';
import { pool } from '../db/pool';
import { COOKIE_NAME, requireAuth, signSession, toAuthUser } from '../middleware/auth';
import { UserRow } from '../types';
import { ApiError, asyncHandler } from '../utils/errors';

const router = Router();
const STATE_COOKIE = 'rb_oauth_state';

const oauthClient = () =>
  new OAuth2Client(env.googleClientId, env.googleClientSecret, `${env.backendUrl}/api/auth/google/callback`);

router.get('/google', (_req, res) => {
  if (!env.googleClientId || !env.googleClientSecret) {
    throw new ApiError(500, 'Google OAuth is not configured (set GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)');
  }
  const state = randomBytes(16).toString('hex');
  res.cookie(STATE_COOKIE, state, { httpOnly: true, sameSite: 'lax', maxAge: 10 * 60 * 1000, secure: env.isProd });
  res.redirect(
    oauthClient().generateAuthUrl({
      scope: ['openid', 'email', 'profile'],
      prompt: 'select_account',
      state,
    }),
  );
});

router.post('/dev-login', asyncHandler(async (_req, res) => {
  if (env.nodeEnv === 'production') {
    throw new ApiError(404, 'Not found');
  }

  const { rows } = await pool.query<UserRow>(
    `INSERT INTO users (google_id, email, name, avatar_url)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (google_id) DO UPDATE
       SET email = EXCLUDED.email, name = EXCLUDED.name, avatar_url = EXCLUDED.avatar_url
     RETURNING *`,
    ['dev-user', 'demo@reachinbox.local', 'Demo User', null],
  );

  res.cookie(COOKIE_NAME, signSession(rows[0].id), {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProd,
    maxAge: 7 * 24 * 3600 * 1000,
  });
  res.json({ ok: true, user: toAuthUser(rows[0]) });
}));

router.post('/streamlit', asyncHandler(async (req, res) => {
  const idToken = req.body?.idToken;
  if (typeof idToken !== 'string' || !idToken) {
    throw new ApiError(400, 'A Google ID token is required');
  }
  if (!env.googleClientId) {
    throw new ApiError(503, 'Google sign-in is not configured');
  }

  const ticket = await new OAuth2Client().verifyIdToken({
    idToken,
    audience: env.googleClientId,
  });
  const profile = ticket.getPayload();
  if (!profile?.sub || !profile.email || profile.email_verified !== true) {
    throw new ApiError(401, 'Google profile is missing a verified email');
  }

  const { rows } = await pool.query<UserRow>(
    `INSERT INTO users (google_id, email, name, avatar_url)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (google_id) DO UPDATE
       SET email = EXCLUDED.email, name = EXCLUDED.name, avatar_url = EXCLUDED.avatar_url
     RETURNING *`,
    [profile.sub, profile.email, profile.name ?? profile.email, profile.picture ?? null],
  );
  res.cookie(COOKIE_NAME, signSession(rows[0].id), {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProd,
    maxAge: 7 * 24 * 3600 * 1000,
  });
  res.json({ ok: true, user: toAuthUser(rows[0]) });
}));

router.get(
  '/google/callback',
  asyncHandler(async (req, res) => {
    const { code, state, error } = req.query as Record<string, string | undefined>;
    if (error) return res.redirect(`${env.frontendUrl}/login?error=${encodeURIComponent(error)}`);

    const expected = req.cookies?.[STATE_COOKIE] as string | undefined;
    res.clearCookie(STATE_COOKIE);
    if (!code || !state || !expected || state !== expected) {
      return res.redirect(`${env.frontendUrl}/login?error=invalid_state`);
    }

    const client = oauthClient();
    const { tokens } = await client.getToken(code);
    if (!tokens.id_token) throw new ApiError(400, 'Google did not return an id_token');
    const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: env.googleClientId });
    const p = ticket.getPayload();
    if (!p?.sub || !p.email) throw new ApiError(400, 'Google profile is missing required fields');

    const { rows } = await pool.query<UserRow>(
      `INSERT INTO users (google_id, email, name, avatar_url)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (google_id) DO UPDATE
         SET email = EXCLUDED.email, name = EXCLUDED.name, avatar_url = EXCLUDED.avatar_url
       RETURNING *`,
      [p.sub, p.email, p.name ?? p.email, p.picture ?? null],
    );

    res.cookie(COOKIE_NAME, signSession(rows[0].id), {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.isProd,
      maxAge: 7 * 24 * 3600 * 1000,
    });
    res.redirect(`${env.frontendUrl}/dashboard`);
  }),
);

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.post('/logout', (_req, res) => {
  res.clearCookie(COOKIE_NAME);
  res.json({ ok: true });
});

export default router;
