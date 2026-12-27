// A job description handed to the Add job form from elsewhere (an email's
// attachment, a WhatsApp chat's file), or a job lead to make a job from
// (1.188.0): kept in memory until Jobs takes it,
// once. Jobs already open is told at once (1.117.0: before, it took one only
// when it opened, so Create job on a Jobs page left open did nothing).
let pending: File | null = null;
const waiting = new Set<() => void>();

export function handJd(file: File) {
  pending = file;
  for (const tell of waiting) tell();
}

/**
 * What waits to be taken, left where it is. Jobs looks at it while it is drawn and takes it once it shows:
 * React may start drawing a page over before anyone sees it, and what the first try had taken was lost.
 */
export const seeJd = () => pending;
export const seeLead = () => pendingLead;

/** The job description handed over, if any (it is then gone). */
export function takeJd(): File | null {
  const file = pending;
  pending = null;
  return file;
}

/** Calls tell whenever a job description or a job lead is handed over. Returns the way to stop. */
export function onJdHanded(tell: () => void): () => void {
  waiting.add(tell);
  return () => { waiting.delete(tell); };
}

/** A job lead to add a job from (1.188.0): what fills the Add job form, and the lead the job is linked to. */
export interface LeadDraft {
  leadId: string;
  title: string;
  companyId: string | null;
  companyName: string;
  location: string | null;
  adText: string | null;
  /** Whom its company was pitched for it (1.281.0): offered to go on the job. */
  people?: { id: string; name: string }[];
}

let pendingLead: LeadDraft | null = null;

/** Hands a job lead to the Add job form (Jobs opens it filled in from the lead). */
export function handLead(lead: LeadDraft) {
  pendingLead = lead;
  for (const tell of waiting) tell();
}

/** The job lead handed over, if any (it is then gone). */
export function takeLead(): LeadDraft | null {
  const lead = pendingLead;
  pendingLead = null;
  return lead;
}
