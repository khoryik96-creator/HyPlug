// A job description handed to the Add job form from elsewhere (an email's
// attachment, a WhatsApp chat's file): kept in memory until Jobs takes it,
// once. Jobs already open is told at once (1.117.0: before, it took one only
// when it opened, so Create job on a Jobs page left open did nothing).
let pending: File | null = null;
const waiting = new Set<() => void>();

export function handJd(file: File) {
  pending = file;
  for (const tell of waiting) tell();
}

/** The job description handed over, if any (it is then gone). */
export function takeJd(): File | null {
  const file = pending;
  pending = null;
  return file;
}

/** Calls tell whenever a job description is handed over. Returns the way to stop. */
export function onJdHanded(tell: () => void): () => void {
  waiting.add(tell);
  return () => { waiting.delete(tell); };
}
