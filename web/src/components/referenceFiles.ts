// Reference files (1.158.0): a referee's letter, form or email kept with a
// reference check, on the candidate's CV and files. Never a CV: the server
// leaves them out of the CV lists (unless asked), and these helpers keep them
// out of the places that pick a CV from a list that has them.
import type { Document, Permission } from "../api/client";

/** A reference file, not a CV. */
export const isReferenceFile = (d: Pick<Document, "source">) => d.source === "reference";

/** May record a reference check from a file: write notes, upload files, and read sensitive notes (it is one). */
export const mayRecordReferenceFile = (permissions: Permission[]) =>
  permissions.includes("notes:create") && permissions.includes("documents:create") && permissions.includes("notes.sensitive:read");

/** A list's query key with reference files (the CV and files tab's), apart from the CV lists'. */
export const withReferencesKey = (candidateId: string) => ["documents", candidateId, "references"] as const;
