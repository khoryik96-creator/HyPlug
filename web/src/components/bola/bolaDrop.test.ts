import { describe, expect, it } from "vitest";

import { ROWS_TYPE } from "../folders/useFolders";
import { askFor, DROP_QUESTION, type Dropped, dragRecord, droppedRecord, mayDrop, RECORD_TYPE } from "./bolaDrop";

const ORIGIN = "http://localhost:3000";
/** A drop's data: the types it carries and their values. */
const data = (items: Record<string, string>) => ({ types: Object.keys(items), getData: (t: string) => items[t] ?? "" });
const own = (rec: object) => data({ [RECORD_TYPE]: JSON.stringify(rec), "text/uri-list": `${ORIGIN}/#/jobs/jo_9` });

describe("droppedRecord", () => {
  it("reads a grip's record first, with its label", () => {
    expect(droppedRecord(own({ kind: "candidate", id: "cand_7k2", label: "Dana Lim" }), ORIGIN)).toEqual({ kind: "candidate", id: "cand_7k2", label: "Dana Lim" });
    expect(droppedRecord(own({ kind: "document", id: "doc_1a", candidateId: "cand_7k2" }), ORIGIN)).toEqual({ kind: "document", id: "doc_1a", candidateId: "cand_7k2" });
  });

  it("refuses a grip's record whose kind does not match its id, or a CV without its candidate", () => {
    expect(droppedRecord(own({ kind: "job", id: "cand_7k2" }), ORIGIN)).toBeNull();
    expect(droppedRecord(own({ kind: "document", id: "doc_1a" }), ORIGIN)).toBeNull();
    expect(droppedRecord(own({ kind: "document", id: "doc_1a", candidateId: "jo_1" }), ORIGIN)).toBeNull();
    expect(droppedRecord(data({ [RECORD_TYPE]: "not json" }), ORIGIN)).toBeNull();
  });

  it("reads a link to a record of this HyPlug: a candidate (a sub-page too), a job, a company, a contact", () => {
    const link = (hash: string) => droppedRecord(data({ "text/uri-list": `# a comment\r\n${ORIGIN}/${hash}` }), ORIGIN);
    expect(link("#/candidates/cand_7k2")).toEqual({ kind: "candidate", id: "cand_7k2" });
    expect(link("#/candidates/cand_7k2/screening")).toEqual({ kind: "candidate", id: "cand_7k2" });
    expect(link("#/jobs/jo_1")).toEqual({ kind: "job", id: "jo_1" });
    expect(link("#/companies/comp_3")).toEqual({ kind: "company", id: "comp_3" });
    expect(link("#/contacts/cont_4q")).toEqual({ kind: "contact", id: "cont_4q" });
    expect(link("#/jobs"), "a list is no record").toBeNull();
  });

  it("ignores a link from anywhere else, and plain text, HTML or files alone", () => {
    expect(droppedRecord(data({ "text/uri-list": "https://elsewhere.example/#/candidates/cand_7k2" }), ORIGIN)).toBeNull();
    expect(droppedRecord(data({ "text/plain": `${ORIGIN}/#/candidates/cand_7k2` }), ORIGIN)).toBeNull();
    expect(droppedRecord(data({ "text/html": `<a href="${ORIGIN}/#/candidates/cand_7k2">Dana Lim</a>` }), ORIGIN)).toBeNull();
    expect(droppedRecord(data({ Files: "" }), ORIGIN)).toBeNull();
  });

  it("reads one folder row, refuses several as 'many', and refuses a job lead", () => {
    const rows = (ids: string[]) => droppedRecord(data({ [ROWS_TYPE]: JSON.stringify(ids) }), ORIGIN);
    expect(rows(["cand_7k2"])).toEqual({ kind: "candidate", id: "cand_7k2" });
    expect(rows(["comp_3"])).toEqual({ kind: "company", id: "comp_3" });
    expect(rows(["cont_4q"])).toEqual({ kind: "contact", id: "cont_4q" });
    expect(rows(["cand_1", "cand_2"])).toBe("many");
    expect(rows(["lead_1"])).toBeNull();
    expect(rows([])).toBeNull();
  });
});

describe("askFor", () => {
  const ask = (rec: Dropped) => askFor(rec);
  it("asks the fixed question with only the dropped record as context, marked dropped for every kind (1.241.0)", () => {
    expect(ask({ kind: "candidate", id: "cand_7k2", label: "Dana Lim" })).toEqual({ question: "Summarise this candidate and match them to my open jobs", about: { candidateId: "cand_7k2", dropped: true } });
    expect(ask({ kind: "document", id: "doc_1a", candidateId: "cand_7k2" })).toEqual({ question: "Summarise this CV and match this candidate to my open jobs", about: { candidateId: "cand_7k2", documentId: "doc_1a", dropped: true } });
    expect(ask({ kind: "job", id: "jo_1" })).toEqual({ question: "Find candidates for this job", about: { onScreen: { type: "job", id: "jo_1" }, dropped: true } });
    expect(ask({ kind: "company", id: "comp_3" })).toEqual({ question: "How are we doing with this client?", about: { onScreen: { type: "company", id: "comp_3" }, dropped: true } });
    expect(ask({ kind: "contact", id: "cont_4q" })).toEqual({ question: "What roles is this contact hiring for?", about: { onScreen: { type: "contact", id: "cont_4q" }, dropped: true } });
  });

  it("keeps the wording the server reads by: 'this candidate' or 'this CV', never 'candidates' or 'who' for a candidate", () => {
    expect(DROP_QUESTION.candidate).toMatch(/this candidate/);
    expect(DROP_QUESTION.document).toMatch(/this CV/);
    for (const q of [DROP_QUESTION.candidate, DROP_QUESTION.document]) expect(q).not.toMatch(/candidates|\bwho\b|\bwhich\b/i);
  });
});

describe("mayDrop", () => {
  it("is true for a record, a link or folder rows, and false for files or text alone", () => {
    expect(mayDrop([RECORD_TYPE])).toBe(true);
    expect(mayDrop(["text/uri-list", "text/plain"])).toBe(true);
    expect(mayDrop([ROWS_TYPE])).toBe(true);
    expect(mayDrop(["Files"])).toBe(false);
    expect(mayDrop(["text/plain"])).toBe(false);
    expect(mayDrop(["text/html", "text/plain"])).toBe(false);
  });
});

describe("dragRecord", () => {
  it("carries the record, its address as a link and as text, to be copied", () => {
    const set = new Map<string, string>();
    const dt = { setData: (t: string, v: string) => { set.set(t, v); }, effectAllowed: "all" };
    const grip = dragRecord({ kind: "job", id: "jo_1", label: "Senior Auditor" }, "#/jobs/jo_1");
    expect(grip.draggable).toBe(true);
    grip.onDragStart({ dataTransfer: dt } as never);
    const url = `${window.location.origin}${window.location.pathname}#/jobs/jo_1`;
    expect(JSON.parse(set.get(RECORD_TYPE) ?? "")).toEqual({ kind: "job", id: "jo_1", label: "Senior Auditor" });
    expect(set.get("text/uri-list")).toBe(url);
    expect(set.get("text/plain")).toBe(url);
    expect(dt.effectAllowed).toBe("copy");
    expect(droppedRecord(data(Object.fromEntries(set)), window.location.origin), "Bola reads it back").toEqual({ kind: "job", id: "jo_1", label: "Senior Auditor" });
  });
});
