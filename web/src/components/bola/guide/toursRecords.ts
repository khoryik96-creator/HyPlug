// Bola's tutorials on what several lists or records have alike (1.267.0): made once, one for each; tours.ts says how they are written.
import { tableFirst, type WrittenTour } from "./guideTypes";

/** The lists besides Candidates that make a file of what they show. */
const exported = (["jobs", "companies", "contacts", "placements"] as const).map((list): WrittenTour => ({
  id: `export-${list}`, title: `Export ${list} to Excel`, on: `#/${list}`, needs: [`${list}:export`],
  words: [["export", "excel", "csv", "spreadsheet", "eksport", "download"], [list, list === "companies" ? "company" : list.slice(0, -1)]],
  not: ["import", "add", "create", "upload", "candidate", "candidates", "cv", "report", "reports", "invoice"],
  steps: [{ at: { role: "fold", name: [`Export ${list}`, "More for this list"] }, say: `Export makes an Excel or CSV file of the ${list} the list shows. Filter it first for fewer.` }],
}));

const merged = (["companies", "contacts"] as const).map((list): WrittenTour => ({
  id: `merge-${list}`, title: `Merge duplicate ${list}`, on: `#/${list}`, needs: [`${list}:merge`],
  words: [["merge", "duplicate", "duplicates", "combine", "gabung"], [list, list === "companies" ? "company" : "contact"]], not: ["candidate", "candidates", "undo", "unmerge"],
  steps: [
    tableFirst("Possible duplicates are", "Details"),
    { at: { role: "link", name: "Possible duplicates" }, say: `Possible duplicates lists ${list} that look the same, side by side, to merge or keep apart.` }],
}));

/** Asked of no list ("how do I sort by status?"): the list open now, else Candidates, the first of them. */
const ANY_LIST = ["column", "columns", "list", "sort"];
const columns = ([
  ["candidates", ["candidate", "candidates", "calon"], ["Can start", "Name"]],
  ["contacts", ["contact", "contacts", "role", "roles"], ["Role"]],
  ["companies", ["company", "companies", "category", "client", "clients"], ["Category"]],
] as const).map(([list, own, headings], i, all): WrittenTour => ({
  id: `columns-${list}`, title: `Choose the columns of ${list.charAt(0).toUpperCase()}${list.slice(1)}, and sort it`, on: `#/${list}`, needs: [`${list}:read`],
  words: [["column", "columns", "sort", "sorting"], [...own, ...ANY_LIST]],
  not: ["job", "jobs", "email", "table", "lead", "leads", "placement", "placements", ...all.flatMap(([, others], k) => (k === i ? [] : [...others]))],
  steps: [
    tableFirst("Columns are", list === "candidates" ? "CVs" : "Details"),
    { at: { role: "button", name: "Columns" }, say: "Columns: tick what you want to see. Drag a name in it, or a heading, to move a column. Candidates, Contacts and Companies each remember theirs." },
    { at: { role: "button", name: headings }, maybe: true, say: "Press a heading to sort by it, and again for the other way round." }],
}));

const RECORDS = [
  ["candidate", ["candidate", "candidates", "calon"], "Activity", "candidates:update"], ["job", ["job", "jobs", "vacancy", "kerja"], "Notes & activity", "jobs:update"],
  ["company", ["company", "companies", "client", "clients"], "Activity", "companies:update"], ["contact", ["contact", "contacts", "hiring manager"], "Activity", "contacts:update"],
] as const;

/** Said of no kind ("how do I change the owner?"): the record open now, else a candidate. */
const owner = RECORDS.map(([kind, own, , needs], i): WrittenTour => ({
  id: `owner-${kind}`, title: `Change who owns a ${kind}`, on: kind, needs: [needs],
  words: [["owner", "ownership", "owns", "assign", "reassign", "hand over", "handover", "transfer", "in charge", "assign a recruiter"], [...own, "owner", "ownership"]],
  not: ["filter", "folder", "candidate to a job", "candidate to the job", "someone to a job", "task", "role", ...RECORDS.flatMap(([, others], k) => (k === i ? [] : [...others]))],
  steps: [{ at: { role: "list", name: `Owner of this ${kind}` }, say: "Choose the teammate who looks after it from now on. It is saved at once.", missing: "I can't see its owner here. Your role may not change it." }],
}));

const NOTE = ["note", "notes", "nota", "comment", "remark"], WRITE = ["add", "write", "new", "create", "leave", "put", "key in", "save", "make", "tambah"];
const notes = RECORDS.map(([kind, own, tab], i): WrittenTour => ({
  id: kind === "candidate" ? "note" : `note-${kind}`, title: kind === "candidate" ? "Add a note" : `Add a note to a ${kind}`, on: kind, needs: ["notes:create"],
  words: [NOTE, WRITE, [...own, ...NOTE]], not: ["delete", "edit", "voice", "linkedin", "tag", "mention", ...RECORDS.flatMap(([, others], k) => (k === i ? [] : [...others]))],
  steps: [
    { at: { role: "tab", name: tab }, press: true, say: `Notes and calls are under ${tab}.` },
    { at: { role: "box", name: "Note" }, say: "Write it here. Type /date to pick a day to be reminded on, or @ to tag a teammate." },
    { at: { role: "button", name: "Add note" }, say: "Then press Add note." }],
}));

/** Asked of no kind ("how do I reply to a note?"): the record open now, else a candidate. */
const replies = RECORDS.map(([kind, own, tab], i): WrittenTour => ({
  id: kind === "candidate" ? "reply-note" : `reply-note-${kind}`, title: kind === "candidate" ? "Reply to a note" : `Reply to a note on a ${kind}`, on: kind, needs: ["notes:create"],
  words: [["reply", "replies", "respond", "answer", "balas", "jawab"], NOTE, [...own, ...NOTE]], not: ["email", "whatsapp", "linkedin", "delete", ...RECORDS.flatMap(([, others], k) => (k === i ? [] : [...others]))],
  steps: [
    { at: { role: "tab", name: tab }, press: true, say: `Notes and calls are under ${tab}. Press the one to answer in the list.` },
    { at: { role: "box", name: "Reply" }, say: "Write your reply under it, then press Send. Type @ to tag a teammate.", missing: "I see no note to reply to here. Add one first." },
    { say: "Whoever wrote the note, is tagged in it or replied before is told in the bell." }],
}));

const tagged: WrittenTour = {
  id: "tag-teammate", title: "Tag a teammate in a note", on: "candidate", needs: ["notes:create"],
  words: [["tag", "mention", "notify", "tagging"], ["teammate", "teammates", "colleague", "colleagues", "team", "coworker", "someone in a note", "in a note", "in notes"]],
  steps: [
    { at: { role: "tab", name: "Activity" }, press: true, say: "Notes are under Activity. Jobs, companies and contacts have them too." },
    { at: { role: "box", name: "Note" }, say: "Type @ and pick their name. They are told, and it opens your note." }],
};

export const RECORD_TOURS: readonly WrittenTour[] = [...notes, ...replies, tagged, ...owner, ...exported, ...merged, ...columns];
