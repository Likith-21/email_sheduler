import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { pool } from '../db/pool';
import { AuthUser, UserRow } from '../types';

export const COOKIE_NAME = 'rb_session';

export function signSession(userId: string): string {
  return jwt.sign({ sub: userId }, env.jwtSecret, { expiresIn: '7d' });
}

export function verifySession(token: string): string | null {
  try {
    const payload = jwt.verify(token, env.jwtSecret) as jwt.JwtPayload;
    return typeof payload.sub === 'string' ? payload.sub : null;
  } catch {
    return null;
  }
}

export const toAuthUser = (u: UserRow): AuthUser => ({
  id: u.id,
  email: u.email,
  name: u.name,
  avatarUrl: u.avatar_url,
});

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const token = req.cookies?.[COOKIE_NAME] as string | undefined;
    const userId = token ? verifySession(token) : null;
    if (!userId) {
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }
    const { rows } = await pool.query<UserRow>('SELECT * FROM users WHERE id = $1', [userId]);
    if (!rows[0]) {
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }
    req.user = toAuthUser(rows[0]);
    next();
  } catch (err) {
    next(err);
  }
}

/** Basic auth for the Bull Board dashboard. */
export function basicAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization ?? '';
  const [scheme, encoded] = header.split(' ');
  if (scheme === 'Basic' && encoded) {
    const [user, ...rest] = Buffer.from(encoded, 'base64').toString().split(':');
    if (user === env.bullBoardUser && rest.join(':') === env.bullBoardPassword) {
      next();
      return;
    }
  }
  res.set('WWW-Authenticate', 'Basic realm="Queue dashboard"').status(401).send('Authentication required');
}
