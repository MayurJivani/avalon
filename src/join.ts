// Knock loads only when someone taps Announce or Listen.
const knock = () => import('./vendor/knock/index.js');

// Eight tones from 18kHz, above almost everyone's hearing. Firefox resamples the mic to 32kHz and cannot hear it.
const CONFIG = { baseHz: 18000, spacingHz: 125, syncHz: 19125, symbolMs: 30, syncSymbols: 3 };
const VOLUME = 0.2;

// Same alphabet as server/rooms.ts CODE_CHARS (no I or O).
export const CODE = /^[A-HJ-NP-Z]{5}$/;

export async function announceRoom(code: string) {
  const tx = await (await knock()).broadcast(code.toUpperCase(), { ...CONFIG, volume: VOLUME });
  return { stop: () => tx.stop() };
}

export async function listenForRoom(onCode: (code: string) => void) {
  const rx = await (await knock()).listen((bytes: Uint8Array) => {
    // anyone with a speaker can transmit, so shape-check before joining
    const text = new TextDecoder().decode(bytes).trim().toUpperCase();
    if (CODE.test(text)) onCode(text);
  }, CONFIG);
  return { usable: rx.usable, stop: () => rx.stop() };
}

// A scanned QR is untrusted: accept only this site's own /r/CODE link or a bare code.
export function parseRoomCode(raw: string, origin = location.origin): string | null {
  const text = raw.trim();
  const bare = text.toUpperCase();
  if (CODE.test(bare)) return bare;
  try {
    const url = new URL(text);
    const code = url.pathname.match(/^\/r\/([A-Z]{5})\/?$/i)?.[1]?.toUpperCase();
    return url.origin === origin && code && CODE.test(code) ? code : null;
  } catch {
    return null;
  }
}
