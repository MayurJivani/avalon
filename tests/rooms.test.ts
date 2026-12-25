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
