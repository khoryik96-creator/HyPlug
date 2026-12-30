// Bola's tutorials on CVs and files (1.266.0, more in 1.267.0); tours.ts says how they are written.
import type { Step, WrittenTour } from "./guideTypes";

const CV = ["cv", "cvs", "resume", "resumes", "résumé"];
const NO_CV = "This needs a CV of theirs first. Upload one here, under CV & files, then ask me again.";
const HOW_FORMAT: Step[] = [
  { at: { role: "tab", name: "CV & files" }, press: true, say: "Their CVs are under CV & files." },
  { at: { role: "button", name: "Done", near: ".docs-actions" }, press: true, maybe: true, say: "The last one you formatted is ready. Done puts the format button back." },
  { at: { role: "button", name: "Format a CV" }, press: true, say: "This spark formats a CV in your agency's look.",
    missing: "I can't see the format button. If a CV is being formatted now, ask me again when it is done. If they have no CV yet, upload one first." },
  { at: { role: "button", name: "Format another" }, press: true, maybe: true, say: "One is formatted already, so I choose Format another." },
];

export const CV_TOURS: readonly WrittenTour[] = [
  {
    id: "blind-cv", title: "Make a blind CV", on: "candidate", needs: ["cvformats:create", "documents:read"],
    words: [["blind", "blinded", "blinding", "anonymous", "anonymise", "anonymize", "hide name", "hide the name", "remove name", "hide contact", "without name", "without the name"], [...CV, "candidate", "name", "profile"]],
    steps: [...HOW_FORMAT,
      { at: { role: "tick", name: "Blind CV" }, say: "Tick Blind CV: no name or contact details, and employers are described instead of named.", missing: NO_CV },
      { at: { role: "button", name: ["Format CV", "Format again", "Make formatted CV"] }, say: "Then press this, and the blind CV is made and kept with their files. I leave that one to you." }],
  },
  {
    id: "align-cv", title: "Align the paragraphs of a CV", on: "candidate", needs: ["cvformats:create", "documents:read"],
    words: [["align", "aligned", "alignment", "justify", "justified", "justification", "paragraph", "paragraphs"], [...CV, "alignment", "align", "paragraph", "paragraphs", "text", "summary", "formatted"]], not: ["email", "signature", "note", "photo", "logo", "table"],
    steps: [...HOW_FORMAT,
      { at: { role: "button", name: "Change", near: ".summary-options" }, press: true, maybe: true, say: "HyPlug remembers what you chose last time. Change opens the choices." },
      { at: { role: "list", name: "Paragraphs" }, say: "Paragraphs: choose Aligned left, or Justified for straight edges on both sides. Your choice is kept for the next CV.", missing: NO_CV },
      { at: { role: "button", name: ["Format CV", "Format again"] }, say: "Then press this to make the CV that way." }],
  },
  {
    id: "format-cv", title: "Format a CV", on: "candidate", needs: ["cvformats:create", "documents:read"],
    words: [["format", "formatted", "formatting", "reformat", "template", "agency look"], CV], not: ["blind", "align", "download", "print", "edit", "change", "logo", "email"],
    steps: [...HOW_FORMAT,
      { at: { role: "tick", name: "Blind CV" }, say: "Tick this if the client must not see the name yet.", missing: NO_CV },
      { at: { role: "button", name: ["Format CV", "Format again", "Make formatted CV"] }, say: "Press this, and the formatted CV is ready in a minute or so, with their other files." }],
  },
  {
    id: "upload-cv", title: "Add candidates from CVs", on: "#/candidates", needs: ["intake:create"],
    words: [["upload", "import", "add", "drop", "create", "new", "tambah"], [...CV, "candidate", "candidates", "calon"]],
    not: ["job", "folder", "tag", "tags", "skill", "skills", "company", "contact", "note", "bullet", "bullets", "bullet points", "shortlist", "existing", "phone", "number", "photo", "picture", "salary", "address", "language", "certification", "reference", "interview", "template", "status", "owner", "spreadsheet", "excel", "csv", "linkedin", "file", "files", "document", "main"],
    steps: [{ at: { role: "box", name: "Add CVs" }, say: "Drop CVs anywhere on this page, or press here to pick files. Each CV becomes a candidate, filled in from it." }],
  },
  {
    id: "attach-cv", title: "Add a CV or file to a candidate you already have", on: "candidate", needs: ["documents:create"],
    words: [["upload", "add", "attach", "put", "drop", "new", "replace", "update", "save"], [...CV, "file", "files", "document", "documents", "certificate", "certificates"], ["candidate", "candidate's", "existing", "profile", "calon", "their", "another", "second", "newer", "already"]],
    not: ["from", "import", "candidates", "create", "job", "company", "contact", "email", "template", "note"],
    steps: [
      { at: { role: "tab", name: "CV & files" }, press: true, say: "Everything of theirs is under CV & files." },
      { at: { role: "button", name: "Upload", near: ".docs-actions" }, say: "Upload adds a newer CV, a certificate or any other file. A CV is read, and what is new in it is offered to their profile.",
        missing: "I can't see Upload here. A candidate holds 8 files: move one to the Bin first." }],
  },
  {
    id: "edit-cv", title: "Edit a formatted CV", on: "candidate", needs: ["cvformats:create", "documents:read"],
    words: [["edit", "change", "update", "correct", "fix", "tukar", "bullet", "bullets", "bullet points", "font", "bold", "put the", "put their"], [...CV, "formatted cv"]], not: ["template", "templates", "align", "alignment", "logo", "look", "blind", "main", "existing", "email", "owner"],
    steps: [
      { at: { role: "tab", name: "CV & files" }, press: true, say: "Their CVs are under CV & files." },
      { at: { role: "button", name: "*Formatted CV*", near: ".cv-library" }, press: true, maybe: true, say: "I pick the formatted one in the list." },
      { at: { role: "button", name: "Edit this CV" }, say: "The pencil opens it as its page: type on it, then press Save. It is laid out again by itself.",
        missing: "Only a CV you formatted can be edited, and there is none here yet. Ask me \"how do I format a CV\"." }],
  },
  {
    id: "compare-cvs", title: "Compare two CVs side by side", on: "candidate", needs: ["documents:read"],
    words: [["compare", "side by side", "difference", "differences"], CV],
    steps: [
      { at: { role: "tab", name: "CV & files" }, press: true, say: "Their CVs are under CV & files." },
      { at: { role: "button", name: "Compare side by side" }, say: "This shows two CVs beside each other, and what they disagree on. Good to check before you send a formatted one.",
        missing: "It takes two CVs, theirs and a formatted one for example. There is only one here, or none." }],
  },
  {
    id: "main-cv", title: "Choose a candidate's main CV", on: "candidate", needs: ["documents:create"], words: [["main cv", "primary cv", "default cv", "main resume"]],
    steps: [
      { at: { role: "tab", name: "CV & files" }, press: true, say: "Their CVs are under CV & files." },
      { at: { role: "fold", name: "More for *" }, say: "Their first CV is the main one by itself. For another, pick it in the list, open this, and choose Make this the main CV.", missing: "There is no file here yet." }],
  },
  {
    id: "delete-file", title: "Delete a CV or file", on: "candidate", needs: ["documents:delete"],
    words: [["delete", "remove", "padam", "erase"], [...CV, "file", "files", "document", "documents", "attachment"]], not: ["job", "name", "blind", "photo", "template", "contact details", "company", "restore", "from the"],
    steps: [
      { at: { role: "tab", name: "CV & files" }, press: true, say: "Their files are under CV & files." },
      { at: { role: "fold", name: "More for *" }, say: "Pick the file in the list, open this, and choose Move to Bin. An admin can put it back.", missing: "There is no file here yet." }],
  },
  {
    id: "download-cv", title: "Download a CV", on: "candidate", needs: ["documents:read"],
    words: [["download", "print", "muat turun"], CV], not: ["template"],
    steps: [
      { at: { role: "tab", name: "CV & files" }, press: true, say: "Their CVs, yours and the formatted ones, are under CV & files. Pick one in the list." },
      { at: { role: "button", name: "Download *", near: ".docs-actions" }, maybe: true, say: "This downloads the file as it is." },
      { at: { role: "button", name: "Download as PDF*" }, maybe: true, say: "And this downloads it as a PDF, ready to send or print." },
      { say: "Pressing a CV in the list shows it here first." }],
  },
];
