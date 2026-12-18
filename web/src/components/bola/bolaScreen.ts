import type { Schemas } from "../../api/client";

// What Bola is told of the page open in HyPlug: the candidate (1.220.0), or
// the job, company or contact (1.224.0), on its own page or one of its pages
// (a candidate's screening call, a contact's business development call). The
// server reads it as the recruiter may see it; nothing on the screen is sent.

/** The candidate whose page is open, if any. */
export const onCandidatePage = () => /^#\/candidates\/(cand_[0-9a-z]+)(?:[/?]|$)/.exec(window.location.hash)?.[1];

const KINDS = { jobs: ["job", "jo_"], companies: ["company", "comp_"], contacts: ["contact", "cont_"] } as const;

/** The job, company or contact whose page is open, if any. */
export function onScreenPage(): Schemas["AssistantOnScreen"] | undefined {
  const m = /^#\/(jobs|companies|contacts)\/([a-z]+_[0-9a-z]+)(?:[/?]|$)/.exec(window.location.hash);
  if (!m?.[1] || !m[2]) return undefined;
  const [type, prefix] = KINDS[m[1] as keyof typeof KINDS];
  return m[2].startsWith(prefix) ? { type, id: m[2] } : undefined;
}
