// Bola's tutorials on the JobAdder import (1.271.0): choosing what goes live,
// companies' files and categories, and finding their LinkedIn pages. tours.ts
// says how they are written.
import type { WrittenTour } from "./guideTypes";

const JOBADDER = ["jobadder", "job adder", "importer", "migratorx", "waiting list"];
const LIST = ".jobadder-waiting";
const EMPTY = "Nothing is waiting here now. Once MigratorX has sent an export, it is listed on this page.";

export const IMPORT_TOURS: readonly WrittenTour[] = [
  {
    id: "jobadder-some", title: "Make only some JobAdder records live", on: "#/settings/jobadder-import", needs: ["jobadder.transfer:manage"],
    words: [JOBADDER, ["some", "only", "specific", "choose", "chosen", "select", "certain", "pick", "live", "bring in", "one by one"]],
    not: ["linkedin", "file", "files", "attachment", "attachments", "document", "documents", "category", "tag", "tags", "vip", "signed", "candidate", "candidates", "everyone"],
    steps: [
      { at: { role: "tab", name: "Companies", near: LIST }, press: true, say: "The Waiting list has a tab each for companies, contacts, jobs and placements.", missing: EMPTY },
      { at: { role: "tick", name: "Select all on this page", near: LIST }, maybe: true, say: "Tick the ones you want. This box ticks the whole page, and a search or a category narrows the list first." },
      { say: "A bar then shows Make live. I say what goes with them first, such as a contact's company. All the rest goes on waiting." }],
  },
  {
    id: "jobadder-files", title: "Bring in JobAdder companies with their files and category", on: "#/settings/jobadder-import", needs: ["jobadder.transfer:manage"],
    words: [JOBADDER, ["file", "files", "attachment", "attachments", "document", "documents", "category", "tag", "tags", "tagged", "vip", "signed"]], not: ["linkedin", "candidate", "candidates", "cv", "cvs"],
    steps: [
      { at: { role: "button", name: "Import again" }, maybe: true, say: "If you imported before files came along, press this once. It reads the export already here, so nothing is sent again." },
      { at: { role: "tab", name: "Companies", near: LIST }, press: true, say: "Under Companies, each shows its category and how many files come with it.", missing: EMPTY },
      { say: "Signed and VIP clients are marked from JobAdder's status, client fields or signed terms. Click a row, then Edit, to change one." },
      { say: "At Make live the files go on the company's page: terms, benefits, or Other files." }],
  },
  {
    id: "jobadder-linkedin", title: "Find LinkedIn pages for JobAdder companies", on: "#/settings/jobadder-import", needs: ["jobadder.transfer:manage"],
    words: [[...JOBADDER, "import", "imported"], ["linkedin", "linkedin page", "linkedin pages", "linkedin url", "linkedin link"], ["company", "companies", "client", "clients", "page", "pages", "url"]],
    not: ["candidate", "candidates", "contact", "contacts", "profile", "cv"],
    steps: [
      { at: { role: "tab", name: "Companies", near: LIST }, press: true, say: "The companies still waiting are under Companies.", missing: EMPTY },
      { at: { role: "button", name: "Find LinkedIn pages" }, press: true, maybe: true, say: "This opens the finder, for those JobAdder gave no page." },
      { at: { role: "button", name: "Look up *" }, maybe: true, say: "This looks each one up by its name, up to 25 at a go. It needs the LinkedIn companion, and you signed in to LinkedIn." },
      { say: "Check the page suggested for each, then Save. The size, website, industry and place are filled in from it too." }],
  },
];
