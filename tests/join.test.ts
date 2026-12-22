import { describe, expect, it } from 'vitest';
import { CODE, parseRoomCode } from '../src/join.ts';

const o = 'https://avalon.futile.studio';

describe('join by scan or sound', () => {
  it('accepts own join links and bare codes', () => {
    expect(parseRoomCode('https://avalon.futile.studio/r/abcde', o)).toBe('ABCDE');
    expect(parseRoomCode(' QWERT ', o)).toBe('QWERT');
  });
  it('rejects other origins, other paths and bad shapes', () => {
    expect(parseRoomCode('https://evil.example/r/ABCDE', o)).toBeNull();
    expect(parseRoomCode('https://avalon.futile.studio.evil.example/r/ABCDE', o)).toBeNull();
    expect(parseRoomCode('javascript:alert(1)//r/ABCDE', o)).toBeNull();
    expect(parseRoomCode('https://avalon.futile.studio/x/ABCDE', o)).toBeNull();
    expect(parseRoomCode('WIFI:S:x;T:WPA;P:y;;', o)).toBeNull();
    expect(parseRoomCode('ABCDO', o)).toBeNull();
    expect(CODE.test('ABC12')).toBe(false);
  });
});
