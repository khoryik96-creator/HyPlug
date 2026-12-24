// Bola's tutorials on candidates and their CVs (1.266.0); tours.ts says how they are written.
import type { Step, WrittenTour } from "./guideTypes";

const CV = ["cv", "cvs", "resume", "resumes", "résumé"];
const HOW_FORMAT: Step[] = [
  { at: { role: "tab", name: "CV & files" }, press: true, say: "Their CVs are under CV & files." },
  { at: { role: "button", name: "Format a CV" }, press: true, say: "This spark formats a CV in your agency's look.", missing: "There is no CV to format here yet. Upload one first, then ask me again." },
  { at: { role: "button", name: "Format another" }, press: true, maybe: true, say: "One is formatted already, so I choose Format another." },
];

export const CANDIDATE_TOURS: readonly WrittenTour[] = [
  {
    id: "blind-cv", title: "Make a blind CV", on: "candidate", needs: ["cvformats:create", "documents:read"],
    words: [["blind", "blinded", "blinding", "anonymous", "anonymise", "anonymize", "hide name", "hide the name", "remove name", "hide contact", "without name", "without the name"], [...CV, "candidate", "name", "profile"]],
    steps: [...HOW_FORMAT,
      { at: { role: "tick", name: "Blind CV" }, say: "Tick Blind CV: no name or contact details, and employers are described instead of named." },
      { at: { role: "button", name: ["Format CV", "Format again", "Make formatted CV"] }, say: "Then press this, and the blind CV is made and kept with their files. I leave that one to you." }],
  },
  {
    id: "align-cv", title: "Align the paragraphs of a CV", on: "candidate", needs: ["cvformats:create", "documents:read"],
    words: [["align", "aligned", "alignment", "justify", "justified", "justification", "paragraph", "paragraphs"], [...CV, "alignment", "align", "paragraph", "paragraphs", "text", "summary", "formatted"]], not: ["email", "signature", "note", "photo", "logo", "table"],
    steps: [...HOW_FORMAT,
      { at: { role: "button", name: "Change", near: ".summary-options" }, press: true, maybe: true, say: "HyPlug remembers what you chose last time. Change opens the choices." },
      { at: { role: "list", name: "Paragraphs" }, say: "Paragraphs: choose Aligned left, or Justified for straight edges on both sides. Your choice is kept for the next CV." },
      { at: { role: "button", name: ["Format CV", "Format again"] }, say: "Then press this to make the CV that way." }],
  },
  {
    id: "format-cv", title: "Format a CV", on: "candidate", needs: ["cvformats:create", "documents:read"],
    words: [["format", "formatted", "formatting", "reformat", "template", "agency look"], CV], not: ["blind", "align", "download", "print", "edit", "change", "logo", "email"],
    steps: [...HOW_FORMAT,
      { at: { role: "tick", name: "Blind CV" }, say: "Tick this if the client must not see the name yet." },
      { at: { role: "button", name: ["Format CV", "Format again", "Make formatted CV"] }, say: "Press this, and the formatted CV is ready in a minute or so, with their other files." }],
  },
  {
    id: "upload-cv", title: "Add candidates from CVs", on: "#/candidates", needs: ["intake:create"],
    words: [["upload", "import", "add", "drop", "create", "new", "tambah"], [...CV, "candidate", "candidates", "calon"]], not: ["job", "folder", "tag", "company", "note", "shortlist"],
    steps: [{ at: { role: "box", name: "Drop CVs anywhere to upload" }, say: "Drop CVs anywhere on this page, or press here to pick files. Each CV becomes a candidate, filled in from it." }],
  },
  {
    id: "edit-candidate", title: "Edit a candidate's profile", on: "candidate", needs: ["candidates:update"],
    words: [["edit", "change", "update", "correct", "fix", "tukar"], ["candidate", "candidates", "profile", "details", "phone", "name", "calon", "notice period", "nationality"]],
    not: ["job", "status", "salary", "note", "stage", "company", "contact", "password", "account", "column", "columns", "photo", "picture", "signature", "owner", "my"],
    steps: [
      { at: { role: "button", name: "Edit profile" }, press: true, say: "Edit profile opens their details." },
      { at: { role: "box", name: "First name" }, say: "Change whatever you need in these boxes." },
      { at: { role: "button", name: "Save", near: ".shell-page form" }, say: "Then press Save. Every change is kept under Activity." }],
  },
  {
    id: "candidate-status", title: "Change a candidate's status", on: "candidate", needs: ["candidates.status:update"],
    words: [["status", "availability", "passive", "actively looking", "active", "not looking"], ["candidate", "candidates", "change", "set", "update", "mark", "status", "calon"]], not: ["job", "lead", "contact", "work"],
    steps: [{ at: { role: "list", name: "Availability" }, say: "Choose their status here, such as actively looking or passive. The circle around their initials takes its colour." }],
  },
  {
    id: "salary", title: "Change a candidate's salary", on: "candidate", needs: ["candidates.compensation:update"],
    words: [["salary", "salaries", "package", "expected", "gaji"], ["candidate", "change", "edit", "update", "add", "key in", "enter", "record", "calon", "put", "see", "view"]], not: ["who", "job", "offer", "email", "invoice", "setting", "settings"],
    steps: [
      { at: { role: "button", name: ["Change current salary", "Add current salary"] }, maybe: true, say: "Press here for what they are paid now." },
      { at: { role: "button", name: ["Change expected salary", "Add expected salary"] }, maybe: true, say: "And here for what they expect." },
      { at: { role: "tab", name: "Salary" }, say: "The whole package, with bonus and allowances, is under Salary." }],
  },
  {
    id: "email-candidate", title: "Send a candidate an email", on: "candidate", needs: ["emails:send"],
    words: [["email", "mail", "emel", "write to"], ["candidate", "candidates", "calon", "applicant", "someone", "them", "him", "her"]], not: ["signature", "template", "templates", "connect", "client", "clients", "contact", "company", "attach", "schedule", "outlook", "campaign"],
    steps: [
      { at: { role: "button", name: "Email" }, press: true, say: "The envelope starts an email to them.", missing: "I can't see the envelope here. The candidate needs an email address first." },
      { at: { role: "box", name: "Subject" }, maybe: true, say: "Write the subject here, or pick one of your templates." },
      { at: { role: "box", name: "Message" }, maybe: true, say: "Then your message." },
      { at: { role: "button", name: "Send" }, maybe: true, say: "And press Send when you are happy with it. I never send for you." },
      { at: { role: "tab", name: "Email" }, say: "Everything you sent them stays here, under Email. If it says no mailbox is connected, ask me \"how do I connect my email\"." }],
  },
  {
    id: "whatsapp", title: "WhatsApp a candidate", on: "candidate", needs: ["candidates:read"],
    words: [["whatsapp", "wa", "wassap", "whats app"], ["send", "message", "candidate", "candidates", "open", "chat", "text", "calon"]], not: ["template", "templates", "import"],
    steps: [{ at: { role: "button", name: "WhatsApp" }, say: "WhatsApp opens a chat with them, with one of your messages ready to send.", missing: "I can't see WhatsApp here: they need a phone number first." }],
  },
  {
    id: "note", title: "Add a note", on: "candidate", needs: ["notes:create"],
    words: [["note", "notes", "nota", "comment", "remark"], ["add", "write", "new", "create", "leave", "put", "key in", "save", "make", "tambah"]], not: ["delete", "edit", "job", "company", "contact"],
    steps: [
      { at: { role: "tab", name: "Activity" }, press: true, say: "Notes and calls are under Activity." },
      { at: { role: "box", name: "Note" }, say: "Write it here. Type /date to pick a day to be reminded on." },
      { at: { role: "button", name: "Add note" }, say: "Then press Add note." }],
  },
  {
    id: "screening-call", title: "Do a screening call", on: "candidate", needs: ["notes:create"],
    words: [["screening", "screen", "call"], ["do", "make", "start", "log", "record", "candidate", "candidates", "calon", "someone", "screening"]], not: ["contact", "client", "company", "bd", "business development", "template", "question", "questions", "delete", "sound", "microphone", "target", "report"],
    steps: [
      { at: { role: "link", name: "Screening call" }, press: true, say: "Screening call opens the call page, with their CV beside your notes." },
      { at: { role: "button", name: "Record call" }, maybe: true, say: "Record call listens and writes the notes for you. Or type them yourself as you talk." },
      { at: { role: "button", name: "Save*" }, maybe: true, say: "Press Save at the end, and the call is kept under their Activity." }],
  },
  {
    id: "reference-check", title: "Do a reference check", on: "candidate", needs: ["notes:create"],
    words: [["reference", "references", "referee"], ["check", "do", "make", "start", "candidate", "add", "call"]],
    steps: [{ at: { role: "link", name: "Reference check" }, say: "Reference check opens a page with the questions to ask their referee." }],
  },
  {
    id: "search", title: "Search in HyPlug", needs: ["candidates:read"],
    words: [["search", "searching", "look for", "find", "cari"], ["search", "candidate", "candidates", "someone", "people", "person", "anything", "hyplug", "ats", "calon", "name", "everything"]], not: ["setting", "settings", "hr", "job leads", "leads", "duplicate", "duplicates", "saved", "email address", "email", "phone"],
    steps: [
      { at: { role: "list", name: "Search everything", near: ".topbar" }, say: "This box searches everything: a name, a company, a job, an email or a phone. Ctrl and K brings you here from any page." },
      { at: { role: "link", name: "Candidates", near: "#topbar-menu" }, press: true, maybe: true, opens: "#/candidates", say: "To find people by skill, go to Candidates." },
      { at: { role: "box", name: "Search candidates" }, say: "Type skills or a job title here. AND, OR, NOT and \"exact words\" work." },
      { at: { role: "button", name: ["Meaning", "≈ Meaning"] }, maybe: true, say: "Meaning finds people by the work they did, even in other words." },
      { at: { role: "button", name: "Filters" }, say: "And Filters narrows it down: location, notice period, salary and more." }],
  },
  {
    id: "folders", title: "Keep candidates in a folder", on: "#/candidates", needs: ["folders:use"],
    words: [["folder", "folders"], ["candidate", "candidates", "add", "create", "make", "new", "use", "folder", "share", "put"]], not: ["lead", "leads", "outlook", "mail"],
    steps: [
      { at: { role: "button", name: "+ New folder" }, say: "New folder makes one. Then drag people onto it, or tick several and add them together." }],
  },
  {
    id: "export", title: "Export a list to Excel", on: "#/candidates", needs: ["candidates:export"],
    words: [["export", "excel", "csv", "spreadsheet", "eksport"], ["candidate", "candidates", "list", "calon", "excel", "csv"]], not: ["import", "job", "jobs", "company", "companies", "contact", "contacts", "placement", "placements", "report", "reports", "bola", "can you"],
    steps: [{ at: { role: "fold", name: "Export candidates" }, say: "Export makes an Excel or CSV file of what the list shows. Jobs, Companies, Contacts and Placements have one too." }],
  },
  {
    id: "duplicates", title: "Merge duplicate candidates", on: "#/candidates", needs: ["candidates:merge"],
    words: [["merge", "duplicate", "duplicates", "gabung", "pendua"], ["candidate", "candidates", "duplicate", "duplicates", "calon", "people", "records"]], not: ["company", "companies", "contact", "contacts", "undo", "unmerge"],
    steps: [{ at: { role: "link", name: "Possible duplicates" }, say: "Possible duplicates lists people who look the same, side by side, to merge or keep apart." }],
  },
  {
    id: "download-cv", title: "Download a CV", on: "candidate", needs: ["documents:read"],
    words: [["download", "print", "muat turun"], CV], not: ["template"],
    steps: [
      { at: { role: "tab", name: "CV & files" }, press: true, say: "Their CVs, yours and the formatted ones, are under CV & files. Pick one in the list." },
      { at: { role: "button", name: "Download the Word file*" }, maybe: true, say: "This downloads the file as it is." },
      { at: { role: "button", name: "Download as PDF*" }, maybe: true, say: "And this downloads it as a PDF, ready to send or print." },
      { say: "Pressing a CV in the list shows it here first." }],
  },
  {
    id: "delete-candidate", title: "Delete a candidate", on: "candidate", needs: ["candidates:read"],
    words: [["delete", "remove", "padam", "erase"], ["candidate", "candidates", "calon", "profile"]], not: ["job", "folder", "tag", "note", "cv", "duplicate", "duplicates", "from", "restore", "undo", "deleted"],
    steps: [{ at: { role: "button", name: "Delete" }, say: "Delete moves them to the Bin, and asks you first. An admin can put them back from Settings, under Bin.",
      missing: "Your role may not delete candidates. Ask your admin." }],
  },
  {
    id: "tags", title: "Tag a candidate", on: "candidate", needs: ["candidates:update"],
    words: [["tag", "tags", "skill", "skills", "certification", "label"], ["add", "candidate", "put", "remove", "set", "change", "tag"]], not: ["search", "find", "job", "cv", "colleague", "teammate"],
    steps: [
      { at: { role: "tab", name: "Details" }, press: true, say: "Skills, certifications and tags are under Details." },
      { at: { role: "button", name: "Add an IT skill" }, maybe: true, say: "Add a skill here. The cross on one takes it off." },
      { at: { role: "button", name: "Add a tag" }, say: "And your own tags here, to find them by later." }],
  },
  {
    id: "interview", title: "Schedule an interview", on: "candidate", needs: ["interviews:schedule"],
    words: [["interview", "interviews", "temuduga"], ["schedule", "book", "arrange", "set up", "add", "set", "make", "invite"]], not: ["internal", "insights", "prep", "feedback"],
    steps: [
      { at: { role: "tab", name: "Jobs" }, press: true, say: "Their jobs are here, each with its interviews." },
      { at: { role: "button", name: "Schedule interview" }, say: "Schedule interview sets the time and invites them and the client.",
        missing: "They are not on a job yet. Put them on one with Add to a job, then Schedule interview shows beside it." }],
  },
  {
    id: "placement", title: "Record a placement", on: "candidate", needs: ["placements:read", "pipeline:update"],
    words: [["placement", "placed", "place"], ["add", "record", "create", "make", "new", "candidate", "mark", "set", "someone"]], not: ["invoice", "report", "fee"],
    steps: [
      { at: { role: "tab", name: "Jobs" }, press: true, say: "Start from the job they are placed on: it is under Jobs." },
      { at: { role: "button", name: "Record placement" }, maybe: true, say: "Record placement asks for the start date, the salary and the fee." },
      { at: { role: "list", name: "Move *" }, say: "Record placement shows on the job from the Offer stage on. Move them there first if it isn't here.",
        missing: "They are not on a job yet. Put them on one with Add to a job; Record placement shows at the Offer stage." }],
  },
  {
    id: "email-client", title: "Send a client a candidate's CV", on: "candidate", needs: ["emails:send"],
    words: [["email", "mail", "send", "submit", "emel", "hantar"], ["client", "clients", "hiring manager"], [...CV, "candidate", "candidates", "profile", "shortlist"]], not: ["link", "template"],
    steps: [
      { at: { role: "tab", name: "Jobs" }, press: true, say: "Start from the job you send them for: it is under Jobs." },
      { at: { role: "button", name: "Email client" }, say: "Email client writes to the job's contact, with their CV attached and their details in a table. You check it and press Send.",
        missing: "They are not on a job yet. Put them on one with Add to a job, then Email client shows beside it." }],
  },
  {
    id: "reminder", title: "Set a reminder", on: "candidate", needs: ["notes:create"],
    words: [["reminder", "reminders", "remind", "peringatan"], ["set", "add", "create", "make", "me", "candidate", "get"]], not: ["interview"],
    steps: [
      { at: { role: "tab", name: "Activity" }, press: true, say: "Reminders are written as notes, under Activity." },
      { at: { role: "box", name: "Note" }, say: "Type /date and pick a day: you are reminded then, and it goes on your calendar." },
      { say: "Or just tell me: \"remind me to call them on Friday\"." }],
  },
];
