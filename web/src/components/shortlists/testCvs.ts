// Made-up CVs of a candidate for a client link, for the tests.
import type { Schemas } from "../../api/client";
import type { ClientCv } from "./clientCvs";

type Over = Partial<Omit<ClientCv, "shows">> & { shows?: Partial<ClientCv["shows"]> };

export const clientCv = (documentId: string, { shows, ...over }: Over = {}): ClientCv => ({
  documentId, fileName: `${documentId}.pdf`, kind: "uploaded", source: over.kind && over.kind !== "uploaded" ? "formatted" : "original",
  contentType: "application/pdf", pdfStatus: null, main: false, createdAt: "2026-12-03T02:00:00Z", checked: true, hidesName: false,
  shows: { name: false, email: false, phone: false, linkedIn: false, salary: false, ...shows }, ...over,
});

/** The server's list: the first is suggested unless another is named. */
export const cvList = (items: ClientCv[], suggestedId: string | null = items[0]?.documentId ?? null): Schemas["ClientCvList"] => ({
  reference: "Candidate C-4F2K9Q", suggestedId, items,
});
