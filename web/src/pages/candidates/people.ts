import type { Schemas } from "../../api/client";

type Summary = Schemas["CandidateSummary"];

/** A candidate as one of those chosen (to email, put in a folder or a job, or format). */
export const personOf = (c: Summary) => ({ id: c.id, person: { candidateId: c.id, name: c.fullName, email: c.email } });
