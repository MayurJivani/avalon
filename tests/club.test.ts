import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import { generateKeyPairSync, sign, randomUUID } from 'node:crypto';
import { createClubSso, STATE_COOKIE } from '../server/club-sso.js';
import { clubRoutes, CLUB_COOKIE } from '../server/club.ts';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const CLUB = 'https://club.test';
let srv: Server;
let base = '';

beforeAll(async () => {
  const app = express();
  app.use(clubRoutes(createClubSso({
    client: 'avalon', publicUrl: 'http://localhost:1', clubUrl: CLUB,
    fetchKeys: async () => ({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }] }),
  })));
  srv = app.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://localhost:${(srv.address() as { port: number }).port}`;
});
afterAll(() => { srv.close(); });

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(claims: object) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'EdDSA', kid: 'k1' })}.${b64({ iss: CLUB, aud: 'avalon', sub: 'u-1', email: 'a@b.c', name: 'Gawain', iat: now, exp: now + 120, jti: randomUUID(), ...claims })}`;
  return `${body}.${sign(null, Buffer.from(body), privateKey).toString('base64url')}`;
}
const get = (path: string, cookie = '') => fetch(base + path, { redirect: 'manual', headers: { cookie } });

async function start() {
  const res = await get('/auth/club/start');
  expect(res.status).toBe(302);
  const url = new URL(res.headers.get('location')!);
  expect(url.origin + url.pathname).toBe(`${CLUB}/sso/authorize`);
  expect(url.searchParams.get('client')).toBe('avalon');
  const set = res.headers.get('set-cookie')!;
  expect(set).toMatch(/HttpOnly/);
  expect(set).toMatch(/SameSite=Lax/);
  expect(set).toMatch(/Path=\/auth\/club/);
  return url.searchParams.get('state')!;
}

describe('club sign-in', () => {
  it('hands the Club name and sub to the page on a good callback', async () => {
    const state = await start();
    const res = await get(`/auth/club/callback?state=${state}&token=${token({ nonce: state })}`, `${STATE_COOKIE}=${state}`);
    expect(res.headers.get('location')).toBe('/?club=ok');
    const set = res.headers.getSetCookie();
    expect(set.some((c) => c.startsWith(`${STATE_COOKIE}=;`))).toBe(true);
    const mine = set.find((c) => c.startsWith(CLUB_COOKIE + '='))!;
    expect(JSON.parse(decodeURIComponent(mine.split(';')[0].slice(CLUB_COOKIE.length + 1)))).toEqual({ sub: 'u-1', name: 'Gawain' });
  });

  it('returns to the room link it started from, never off-site', async () => {
    for (const [ret, back] of [['/r/ABCDE', '/r/ABCDE'], ['//evil.test', '/'], ['https://evil.test/r/ABCDE', '/']]) {
      const s = await get(`/auth/club/start?return=${encodeURIComponent(ret)}`);
      const state = new URL(s.headers.get('location')!).searchParams.get('state')!;
      const kept = s.headers.getSetCookie().find((c) => c.startsWith('club_return='))!.split(';')[0];
      const res = await get(`/auth/club/callback?state=${state}&token=${token({ nonce: state })}`, `${STATE_COOKIE}=${state}; ${kept}`);
      expect(res.headers.get('location')).toBe(`${back}?club=ok`);
    }
  });

  it('rejects a bad state, a forged token and an error without echoing it', async () => {
    const state = await start();
    const other = await start();
    for (const q of [
      `state=${other}&token=${token({ nonce: other })}`,
      `state=${state}&token=${token({ nonce: state }).slice(0, -4)}AAAA`,
      `state=${state}&token=${token({ nonce: state, aud: 'haggle' })}`,
      `error=<script>alert(1)</script>&state=${state}`,
    ]) {
      const res = await get(`/auth/club/callback?${q}`, `${STATE_COOKIE}=${state}`);
      expect(res.headers.get('location')).toBe('/?club=failed');
      expect(res.headers.getSetCookie().some((c) => c.startsWith(CLUB_COOKIE))).toBe(false);
    }
  });
});
