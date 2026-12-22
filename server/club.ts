import { Router } from 'express';
import { STATE_COOKIE, type createClubSso } from './club-sso.js';

/** Readable by the page: Avalon has no server session, so the join screen takes the Club name from here. */
export const CLUB_COOKIE = 'avalon_club';
const RETURN_COOKIE = 'club_return';
// Only home or a room link, so the callback can never redirect off-site.
const safeReturn = (p: unknown) => (typeof p === 'string' && /^\/(r\/[A-Za-z]{5})?$/.test(p) ? p : '/');

const readCookie = (header: string | undefined, name: string) => {
  const v = header?.split(/;\s*/).find((c) => c.startsWith(name + '='))?.slice(name.length + 1);
  return v === undefined ? undefined : decodeURIComponent(v);
};

/** GET /auth/club/start and /auth/club/callback (Club SSO.md, room-only game). */
export function clubRoutes(club: ReturnType<typeof createClubSso>) {
  const r = Router();
  // The browser reaches us through PUBLIC_URL; behind Caddy req.protocol is plain http.
  const secure = club.callback.startsWith('https:');

  r.get('/auth/club/start', (req, res) => {
    const { url, state } = club.start();
    res.cookie(STATE_COOKIE, state, { httpOnly: true, secure, sameSite: 'lax', maxAge: 600_000, path: '/auth/club' });
    res.cookie(RETURN_COOKIE, safeReturn(req.query.return), { httpOnly: true, secure, sameSite: 'lax', maxAge: 600_000, path: '/auth/club' });
    res.redirect(url);
  });

  r.get('/auth/club/callback', async (req, res) => {
    res.clearCookie(STATE_COOKIE, { httpOnly: true, secure, sameSite: 'lax', path: '/auth/club' });
    res.clearCookie(RETURN_COOKIE, { httpOnly: true, secure, sameSite: 'lax', path: '/auth/club' });
    const back = safeReturn(readCookie(req.headers.cookie, RETURN_COOKIE));
    try {
      const p = await club.finish(req.query, readCookie(req.headers.cookie, STATE_COOKIE));
      res.cookie(CLUB_COOKIE, JSON.stringify({ sub: p.sub, name: p.name ?? '' }), {
        secure, sameSite: 'lax', maxAge: 30 * 86400_000, path: '/',
      });
      res.redirect(`${back}?club=ok`);
    } catch (e) {
      console.warn('club sign-in failed:', (e as Error).message);
      res.redirect(`${back}?club=failed`);
    }
  });
  return r;
}
