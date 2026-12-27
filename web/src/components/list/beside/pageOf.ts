import type { Schemas } from "../../../api/client";

const PAGES: Record<Schemas["NoteSubjectType"], string> = { candidate: "candidates", company: "companies", contact: "contacts", job: "jobs" };

/** The address of a record's own page. */
export const pageOf = (kind: Schemas["NoteSubjectType"], id: string) => `#/${PAGES[kind]}/${id}`;
