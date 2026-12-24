// Speech is sent to HyPlug's own server in short pieces, so its words come
// back while the person still speaks (no one else hears it): a piece ends at
// a pause once it is PIECE_MIN_MS long, or at PIECE_MAX_MS whatever is said.
// The next piece starts just before the last one stops, on the same sound, so
// no word falls between them. A call's pieces are a little longer than the
// mic's (someone watches for the mic's words; a call's read better with more
// said around them, and with fewer cuts). Whisper reads in 30-second windows:
// a short piece costs as much reading as a long one. So while pieces wait to
// be read (a slow or busy server), they grow (BUSY_MIN_MS to BUSY_MAX_MS) and
// the reading keeps up instead of falling behind.

/** How long pieces are: one ends at the first pause after min, and at max whatever is said. */
export type PieceLengths = { min: number; max: number };
/** Words said into the mic. */
export const PIECE_MIN_MS = 8_000;
export const PIECE_MAX_MS = 15_000;
/** A recorded call. */
export const CALL_PIECES: PieceLengths = { min: 12_000, max: 20_000 };
/** While earlier pieces wait to be read: a pause after this long… */
export const BUSY_MIN_MS = 20_000;
/** …and at most this long, within one of the speech model's 30-second windows. */
export const BUSY_MAX_MS = 28_000;
/** Below this loudness (RMS of the samples, 0 to 1) the speaker has paused. */
const QUIET = 0.015;
/** A pause this long ends a piece. */
const PAUSE_MS = 300;
const LOOK_EVERY_MS = 100;

/** How loud a sound is now (0 to 1), read from the browser's analyser; null when it cannot be heard. */
export function loudness(audio: AudioContext | null, stream: MediaStream): (() => number) | null {
  if (!audio || typeof audio.createAnalyser !== "function") return null;
  try {
    const analyser = audio.createAnalyser();
    analyser.fftSize = 2048;
    audio.createMediaStreamSource(stream).connect(analyser); // listened to, never played
    const samples = new Float32Array(analyser.fftSize);
    return () => {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const s of samples) sum += s * s;
      return Math.sqrt(sum / samples.length);
    };
  } catch {
    return null; // cut by time only
  }
}

// The sound can end by itself (the microphone taken away, or unplugged): the
// recorder stops on its own, its piece is handed over, and onEnded says no
// more will come (the recording is finished as if stopped).

export type Recording = {
  /** Ends the last piece (handed over a moment later) and stops cutting. */
  stop: () => void;
};

/**
 * Records stream in pieces: onStart(index) as each begins, onPiece(blob,
 * index, ms: how long it is) when it ends (pieces end in order). level, when the sound can be
 * heard, lets a piece end at a pause. onEnded: the sound ended by itself
 * (told a moment later, never during this call).
 */
export function recordPieces(stream: MediaStream, { type, bitsPerSecond, level, lengths = { min: PIECE_MIN_MS, max: PIECE_MAX_MS }, busy, onStart, onPiece, onEnded }: {
  type?: string;
  bitsPerSecond?: number;
  level: (() => number) | null;
  lengths?: PieceLengths;
  /** Whether earlier pieces still wait to be read: the next ones grow. */
  busy?: () => boolean;
  onStart?: (index: number) => void;
  onPiece: (blob: Blob, index: number, ms: number) => void;
  onEnded?: () => void;
}): Recording {
  let next = 0;
  let current: MediaRecorder | null = null;
  let startedAt = 0;
  let quietSince = 0;
  let stopped = false;

  // No more pieces: the sound ended by itself, or a recorder could not start on it.
  const ended = () => {
    if (stopped) return;
    stopped = true;
    clearInterval(look);
    current = null;
    queueMicrotask(() => { onEnded?.(); });
  };

  const begin = () => {
    const index = next;
    const chunks: Blob[] = [];
    const began = Date.now();
    let r: MediaRecorder;
    try {
      r = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), ...(bitsPerSecond ? { audioBitsPerSecond: bitsPerSecond } : {}) });
      r.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      r.onstop = () => {
        onPiece(new Blob(chunks, { type: r.mimeType || type || "audio/webm" }), index, Date.now() - began);
        if (current === r) ended(); // stopped by itself, not cut or stopped here
      };
      r.start();
    } catch {
      const last = current;
      ended(); // the sound is gone: the piece before (if any) ends as usual
      if (last && last.state !== "inactive") last.stop();
      return;
    }
    next += 1;
    onStart?.(index);
    const before = current;
    current = r;
    startedAt = began;
    quietSince = 0;
    if (before && before.state !== "inactive") before.stop();
  };

  const look = setInterval(() => {
    if (stopped) return;
    const now = Date.now();
    const long = now - startedAt;
    if (level && level() < QUIET) quietSince ||= now;
    else quietSince = 0;
    const [min, max] = busy?.() ? [BUSY_MIN_MS, BUSY_MAX_MS] : [lengths.min, lengths.max];
    if (long >= max || (long >= min && quietSince > 0 && now - quietSince >= PAUSE_MS)) begin();
  }, LOOK_EVERY_MS);
  begin();

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      clearInterval(look);
      const last = current;
      current = null; // its piece ends as usual, not as an end by itself
      if (last && last.state !== "inactive") last.stop();
    },
  };
}
