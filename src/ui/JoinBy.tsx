import { useEffect, useRef, useState } from 'react';
import { announceRoom, listenForRoom, parseRoomCode } from '../join.ts';

type Stop = { stop(): void } | null;

const Beta = () => <span className="bg-yolk px-1 font-sans text-[.6rem] font-bold tracking-widest text-ink">BETA</span>;

// Host: needs a press because an AudioContext needs a user gesture.
export function KnockAnnounce({ code }: { code: string }) {
  const [on, setOn] = useState(false);
  const [failed, setFailed] = useState(false);
  const tx = useRef<Stop>(null);
  useEffect(() => () => tx.current?.stop(), []);

  const toggle = async () => {
    if (tx.current) {
      tx.current.stop();
      tx.current = null;
      return setOn(false);
    }
    setFailed(false);
    try {
      tx.current = await announceRoom(code);
      setOn(true);
    } catch {
      setFailed(true);
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <button type="button" className={`btn btn-sm ${on ? '' : 'btn-ghost'}`} aria-pressed={on} onClick={() => void toggle()}>
        {on ? 'Announcing by sound' : 'Announce by sound'} <Beta />
      </button>
      <p className="text-xs text-dim">{failed ? 'This device would not play the signal. Share the code instead.' : 'Silent, above hearing. Phones tap Listen to join.'}</p>
    </div>
  );
}

type ListenState = 'idle' | 'starting' | 'listening' | 'unusable' | 'denied' | 'blocked';
const LABEL: Record<ListenState, string> = {
  idle: 'Listen',
  starting: 'Starting…',
  listening: 'Listening…',
  unusable: 'Cannot hear it',
  denied: 'Mic needed',
  blocked: 'Audio failed',
};
const HELP: Partial<Record<ListenState, string>> = {
  listening: 'Hold near the host screen.',
  unusable: 'This browser (usually Firefox) cannot hear the signal. Scan or type the code.',
  denied: 'Allow microphone access, or scan or type the code.',
  blocked: 'The browser refused the audio processor. Reload, or scan or type the code.',
};

export function KnockListen({ onCode }: { onCode: (code: string) => void }) {
  const [state, setState] = useState<ListenState>('idle');
  const rx = useRef<Stop>(null);
  useEffect(() => () => rx.current?.stop(), []);

  const stop = () => {
    rx.current?.stop();
    rx.current = null;
  };

  const start = async () => {
    if (rx.current) return stop(), setState('idle');
    setState('starting');
    try {
      const r = await listenForRoom((code) => {
        // the frame repeats; close the mic on the first hit
        stop();
        setState('idle');
        onCode(code);
      });
      rx.current = r;
      setState(r.usable ? 'listening' : 'unusable');
      if (!r.usable) stop();
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      setState(name === 'NotAllowedError' || name === 'NotFoundError' ? 'denied' : 'blocked');
    }
  };

  return (
    <div className="flex flex-1 flex-col gap-1">
      <button type="button" className="btn btn-ghost btn-sm !text-ink" disabled={state === 'starting'} aria-pressed={state === 'listening'} onClick={() => void start()}>
        {LABEL[state]} <Beta />
      </button>
      {HELP[state] && <p className="text-xs font-semibold text-[#5c5244]" role="status">{HELP[state]}</p>}
    </div>
  );
}

interface Detector { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> }
type DetectorCtor = new (o?: { formats?: string[] }) => Detector;

// Uses the browser's BarcodeDetector; always shown, says so where it is missing.
export function QrScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const hit = useRef(onCode);
  hit.current = onCode;

  useEffect(() => {
    let live = true;
    let stream: MediaStream | null = null;
    let frame = 0;
    const Ctor = (globalThis as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    if (typeof Ctor !== 'function') {
      setError('This browser cannot scan QR codes. Type the code instead.');
      return;
    }
    const detector = new Ctor({ formats: ['qr_code'] });
    const tick = async () => {
      if (!live) return;
      const v = video.current;
      if (v && v.readyState === v.HAVE_ENOUGH_DATA) {
        try {
          for (const r of await detector.detect(v)) {
            const code = parseRoomCode(r.rawValue);
            if (code) return (live = false), hit.current(code);
          }
        } catch { /* blurry frame, try the next */ }
      }
      frame = requestAnimationFrame(() => void tick());
    };
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!live || !video.current) return stream.getTracks().forEach((t) => t.stop());
        video.current.srcObject = stream;
        await video.current.play();
        void tick();
      } catch (err) {
        setError(err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Camera permission denied. Type the code instead.'
          : 'Could not open the camera. Type the code instead.');
      }
    })();
    return () => {
      live = false;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="mt-3 flex flex-col gap-2">
      <div className="relative aspect-square w-full overflow-hidden bg-ink">
        <video ref={video} playsInline muted className="h-full w-full object-cover" aria-label="Camera viewfinder" />
        <div className="pointer-events-none absolute inset-6 border-2 border-lime/70" />
        {error && <p className="absolute inset-0 grid place-items-center bg-ink/85 px-6 text-center text-sm text-cream">{error}</p>}
      </div>
      <p className="text-sm font-semibold text-[#5c5244]">Point at the room's QR code.</p>
      <button type="button" className="btn btn-ghost btn-sm !text-ink" onClick={onClose}>Cancel</button>
    </div>
  );
}
