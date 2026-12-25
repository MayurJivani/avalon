import express from 'express';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { Server, type Socket } from 'socket.io';
import * as R from './rooms.ts';
import { clubRoutes } from './club.ts';
import { createClubSso } from './club-sso.js';
import type { Ack } from '../shared/protocol.ts';

const PORT = Number(process.env.PORT ?? 3001);
const DATA = resolve(process.env.DATA_DIR ?? 'data', 'rooms.json');
const HOST_GRACE_MS = Number(process.env.HOST_GRACE_MS ?? 20_000);

R.load(DATA);
const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.set({
    // blob: is Knock's AudioWorklet module; data: is the grain texture and the fonts and images Vite inlines;
    // 'unsafe-inline' styles because Motion injects <style> tags at runtime
    'Content-Security-Policy': "default-src 'self'; script-src 'self' blob:; style-src 'self' 'unsafe-inline'; "
      + "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; "
      + "frame-ancestors 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
  });
  next();
});
app.get('/health', (_req, res) => res.send('ok'));
// PUBLIC_URL is the origin the browser sees; in dev that is the Vite server, which proxies /auth/club here.
app.use(clubRoutes(createClubSso({
  client: 'avalon',
  publicUrl: process.env.PUBLIC_URL ?? 'http://localhost:5173',
  clubUrl: process.env.CLUB_URL || undefined,
})));
const dist = resolve('dist');
if (existsSync(dist)) {
  app.use('/assets', express.static(resolve(dist, 'assets'), { immutable: true, maxAge: '1y' })); // hashed names
  app.use(express.static(dist));
  app.get('/{*path}', (req, res, next) => (extname(req.path) ? next() : res.sendFile(resolve(dist, 'index.html'))));
}
const http = createServer(app);
const io = new Server(http, { cors: { origin: process.env.CORS_ORIGIN ?? false }, maxHttpBufferSize: 10_000 });
// Per connection: a burst of 20 events refilling at 4/s, and 10 wrong room codes before the socket is dropped.
const BURST = 20, REFILL_MS = 250, MAX_MISSES = 10;

/** Sockets seated in a room, through Socket.IO's room index instead of a scan of every connection. */
const seatedIn = (code: string) =>
  [...io.sockets.adapter.rooms.get(code) ?? []].map((id) => io.sockets.sockets.get(id)!).filter((s) => s?.data.code === code);

function broadcast(room: R.Room) {
  room.touched = Date.now();
  for (const s of seatedIn(room.code)) s.emit('state', R.stateFor(room, s.data.id));
  R.save(DATA);
}

/** After the grace period a lobby seat is freed (an empty room closes) and an absent host hands over in game. */
function expire(room: R.Room, m: R.Room['members'][number]) {
  if (m.connected || R.rooms.get(room.code) !== room) return;
  if (!room.game) R.leaveRoom(room, m.id); // stale lobby seats would block the start
  else R.passHost(room);
  if (room.members.length) broadcast(room);
  else R.save(DATA);
}
/** A seat no socket holds any more goes offline; `now` skips the grace period, for a player who moved to another room. */
function release(code: string, id: string, now = false) {
  const room = R.rooms.get(code);
  const m = room?.members.find((x) => x.id === id);
  if (!room || !m || seatedIn(code).some((s) => s.data.id === id)) return;
  m.connected = false;
  if (now) return expire(room, m);
  broadcast(room);
  setTimeout(() => expire(room, m), HOST_GRACE_MS);
}
// Seats restored from disk get the same grace as a fresh disconnect, or nobody could ever start those lobbies.
setTimeout(() => {
  for (const room of [...R.rooms.values()]) for (const m of [...room.members]) expire(room, m);
}, HOST_GRACE_MS);

io.on('connection', (socket: Socket) => {
  const token = socket.handshake.auth?.token;
  if (typeof token !== 'string' || token.length < 16 || token.length > 64) return void socket.disconnect();

  let budget = BURST, refilled = Date.now(), misses = 0;
  const allow = () => {
    const now = Date.now();
    budget = Math.min(BURST, budget + (now - refilled) / REFILL_MS);
    refilled = now;
    if (budget < 1) return false;
    budget--;
    return true;
  };

  const current = (): R.Room => {
    const room = R.rooms.get(socket.data.code);
    if (!room) throw new Error('You are not in a room.');
    return room;
  };
  /** Every handler goes through here: errors become an ack, success re-broadcasts. */
  const on = (ev: string, fn: (arg: any) => R.Room | void) =>
    socket.on(ev, (arg: unknown, ack?: Ack) => {
      const reply: Ack = typeof ack === 'function' ? ack : () => {};
      if (!allow()) return reply({ ok: false, error: 'Slow down a little.' });
      try {
        const room = fn(arg) ?? current();
        broadcast(room);
        reply({ ok: true, code: room.code });
      } catch (e) {
        reply({ ok: false, error: (e as Error).message });
      }
    });

  const enter = (room: R.Room, id: string) => {
    const prev = socket.data.code, prevId = socket.data.id;
    if (prev) socket.leave(prev);
    socket.join(room.code);
    socket.data.code = room.code;
    socket.data.id = id;
    // one live socket per seat; kicked only after this one joined, so the seat is never seen as empty
    for (const s of seatedIn(room.code)) if (s.id !== socket.id && s.data.id === id) s.disconnect();
    if (prev && prev !== room.code) release(prev, prevId, true);
  };

  on('room:create', ({ name } = {}) => {
    const n = R.cleanName(name);
    if (!n) throw new Error('Choose a name first.');
    const room = R.createRoom(token, n);
    enter(room, room.hostId);
    return room;
  });
  on('room:join', ({ code, name } = {}) => {
    const room = R.rooms.get(String(code ?? '').toUpperCase().trim());
    if (!room) {
      if (++misses >= MAX_MISSES) setImmediate(() => socket.disconnect());
      throw new Error('No room with that code. Check the letters.');
    }
    enter(room, R.joinRoom(room, token, R.cleanName(name)).id);
    return room;
  });
  on('room:leave', () => {
    const room = current();
    R.leaveRoom(room, socket.data.id);
    socket.leave(room.code);
    socket.data.code = null;
    socket.emit('left');
    return room;
  });
  on('room:ready', (ready) => {
    const m = current().members.find((x) => x.id === socket.data.id);
    if (!m) throw new Error('You are not seated here.');
    m.ready = !!ready;
  });
  on('room:specials', (s) => R.setSpecials(current(), socket.data.id, s));
  on('room:start', () => R.startGame(current(), socket.data.id));
  on('room:lobby', () => R.backToLobby(current(), socket.data.id));
  on('game:act', ({ action, arg } = {}) => R.act(current(), socket.data.id, String(action), arg));

  socket.on('disconnect', () => release(socket.data.code, socket.data.id));
});

setInterval(() => R.sweep(6 * 3600_000), 600_000).unref();
http.listen(PORT, () => console.log(`avalon server on :${PORT}`));
