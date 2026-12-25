import { describe, it, expect, afterEach } from 'vitest';
import * as R from '../server/rooms.ts';

afterEach(() => R.rooms.clear());

describe('rooms: input at the trust boundary', () => {
  it('strips control, zero-width and bidi characters from names', () => {
    expect(R.cleanName('Ga\u202Ewain\u200B')).toBe('Gawain');
    expect(R.cleanName('\u2066Kay\u2069\u0007')).toBe('Kay');
    expect(R.cleanName({ toString: () => 'x' })).toBe('');
  });

  it('rejects duplicate specials', () => {
    const room = R.createRoom('t'.repeat(20), 'Host');
    expect(() => R.setSpecials(room, room.hostId, ['merlin', 'merlin'])).toThrow(/Duplicate/);
    expect(() => R.setSpecials(room, room.hostId, Array(5000).fill('oberon'))).toThrow(/Duplicate/);
  });

  it('does not dispatch inherited properties as actions', () => {
    const room = R.createRoom('t'.repeat(20), 'Host');
    room.game = {} as never;
    for (const a of ['constructor', 'toString', '__proto__', 'hasOwnProperty'])
      expect(() => R.act(room, room.hostId, a, null)).toThrow('Unknown action.');
  });

  it('caps the number of open rooms', () => {
    for (let i = 0; i < 2000; i++) R.createRoom(`token-${i}`.padEnd(20, 'x'), 'H');
    expect(() => R.createRoom('t'.repeat(20), 'Host')).toThrow(/Every table/);
  });
});

describe('rooms: seats', () => {
  const tok = (c: string) => c.repeat(20);
  it('a reconnect cannot rename itself onto a taken name', () => {
    const room = R.createRoom(tok('a'), 'Host');
    R.joinRoom(room, tok('b'), 'Kay');
    R.joinRoom(room, tok('b'), 'host');
    expect(room.members.map((m) => m.name)).toEqual(['Host', 'Kay']);
    R.joinRoom(room, tok('b'), 'Gareth');
    expect(room.members[1].name).toBe('Gareth');
  });

  it('a leaving host hands the crown to someone still connected', () => {
    const room = R.createRoom(tok('a'), 'Host');
    const away = R.joinRoom(room, tok('b'), 'Away');
    const here = R.joinRoom(room, tok('c'), 'Here');
    away.connected = false;
    R.leaveRoom(room, room.hostId);
    expect(room.hostId).toBe(here.id);
  });

  it('closes a room when the last player leaves', () => {
    const room = R.createRoom(tok('a'), 'Host');
    R.leaveRoom(room, room.hostId);
    expect(R.rooms.has(room.code)).toBe(false);
  });
});
