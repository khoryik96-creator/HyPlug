// The tutorials Bola flies through (1.266.0), for what recruiters ask most.
// Each step names things as the screen does (tours.test.ts fails when a name
// is no longer in the app). Bola opens pages, tabs and forms by itself; what
// sends, saves, formats or deletes it only points at.
import type { Step, WrittenTour } from "./guideTypes";

const CV = ["cv", "cvs", "resume", "resumes", "résumé"];
const HOW_FORMAT: Step[] = [
  { at: { role: "tab", name: "CV & files" }, press: true, say: "Their CVs are under CV & files." },
  { at: { role: "button", name: "Format a CV" }, press: true, say: "This spark formats a CV in your agency's look.", missing: "There is no CV to format here yet. Upload one first, then ask me again." },
  { at: { role: "button", name: "Format another" }, press: true, maybe: true, say: "One is formatted already, so I choose Format another." },
];

export const TOURS: readonly WrittenTour[] = [
  {
    id: "blind-cv", title: "Make a blind CV", on: "candidate", needs: ["cvformats:create", "documents:read"],
    words: [["blind", "blinded", "blinding", "anonymous", "anonymise", "anonymize", "hide name", "hide the name", "remove name", "hide contact", "without name", "without the name"], [...CV, "candidate", "name", "profile"]],
    steps: [...HOW_FORMAT,
      { at: { role: "tick", name: "Blind CV" }, say: "Tick Blind CV: no name or contact details, and employers are described instead of named." },
      { at: { role: "button", name: ["Format CV", "Format again", "Make formatted CV"] }, say: "Then press this, and the blind CV is made and kept with their files. I leave that one to you." }],
  },
  {
    id: "align-cv", title: "Align the paragraphs of a CV", on: "candidate", needs: ["cvformats:create", "documents:read"],
    words: [["align", "aligned", "alignment", "justify", "justified", "justification", "paragraph", "paragraphs"], [...CV, "paragraph", "paragraphs", "text", "summary", "formatted"]],
    steps: [...HOW_FORMAT,
      { at: { role: "button", name: "Change", near: ".summary-options" }, press: true, maybe: true, say: "HyPlug remembers what you chose last time. Change opens the choices." },
      { at: { role: "list", name: "Paragraphs" }, say: "Paragraphs: choose Aligned left, or Justified for straight edges on both sides. Your choice is kept for the next CV." },
      { at: { role: "button", name: ["Format CV", "Format again"] }, say: "Then press this to make the CV that way." }],
  },
  {
    id: "format-cv", title: "Format a CV", on: "candidate", needs: ["cvformats:create", "documents:read"],
    words: [["format", "formatted", "formatting", "reformat", "template", "agency look"], CV], not: ["blind", "align", "edit the template", "change the template"],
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
    words: [["salary", "salaries", "package", "expected", "gaji"], ["candidate", "change", "edit", "update", "add", "key in", "enter", "record", "calon", "put"]], not: ["job", "offer", "see", "email", "invoice", "setting", "settings"],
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
    id: "email-new", title: "Write an email in Outlook Mail", on: "#/outlook", needs: ["emails:send"],
    words: [["email", "mail", "emel", "outlook", "message"], ["send", "write", "compose", "new", "reply", "client", "outlook"]], not: ["signature", "template", "templates", "connect", "candidate", "calon", "whatsapp", "linkedin"],
    steps: [
      { at: { role: "button", name: "New mail" }, maybe: true, say: "New mail starts an email. Pick a message first to reply to it instead." },
      { at: { role: "link", name: "Email connection", near: ".shell-page main" }, maybe: true, say: "Your mailbox is not connected yet. Connect it here first." },
      { say: "To email a candidate, open them and press the envelope: the email is then kept with their record." }],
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
      { at: { role: "box", name: "Note" }, say: "Write it here. Type / for more, such as a date to be reminded on." },
      { at: { role: "button", name: "Add note" }, say: "Then press Add note." }],
  },
  {
    id: "screening-call", title: "Do a screening call", on: "candidate", needs: ["notes:create"],
    words: [["screening", "screen", "call", "interview call"], ["do", "make", "start", "log", "record", "candidate", "new", "screening", "begin"]], not: ["contact", "client", "company", "template", "question", "questions", "delete", "sound", "microphone", "target", "report"],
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
    id: "add-to-job", title: "Put a candidate on a job", on: "job", needs: ["pipeline:update"],
    words: [["add", "put", "shortlist", "submit", "attach", "tag", "tambah"], ["candidate", "candidates", "someone", "calon", "person"], ["job", "jobs", "pipeline", "role", "vacancy", "kerja"]], not: ["client", "reject"],
    steps: [
      { at: { role: "box", name: "Add a candidate" }, say: "Type their name here and pick them: they start at the first stage." },
      { at: { role: "fold", name: "Possible candidates" }, maybe: true, say: "Possible candidates lists people you already know who could fit." }],
  },
  {
    id: "move-candidate", title: "Move or reject a candidate on a job", on: "job", needs: ["pipeline:update"],
    words: [["move", "reject", "rejecting", "withdraw", "stage", "stages", "progress", "pindah"], ["candidate", "candidates", "stage", "stages", "pipeline", "job", "someone", "calon"]], not: ["rename", "template", "setting", "settings", "add a stage", "new stage", "categories"],
    steps: [
      { at: { role: "button", name: "Board" }, maybe: true, say: "Steps shows one stage at a time. Board shows them all, and you can drag a card to another stage." },
      { at: { role: "list", name: "Move *" }, say: "Or choose the stage here. Rejected and Withdrawn are at the end; a reason is optional.", missing: "Nobody is on this job yet. Add a candidate first, then each one has a Move to list here." }],
  },
  {
    id: "add-job", title: "Add a job", on: "#/jobs", needs: ["jobs:create"],
    words: [["add", "create", "new", "post", "open", "make", "tambah"], ["job", "jobs", "vacancy", "job order", "requisition", "role", "jd", "kerja", "jawatan"]], not: ["candidate", "candidates", "ad", "ads", "advert", "lead", "folder", "user", "access"],
    steps: [
      { at: { role: "button", name: "Add job" }, press: true, say: "Add job opens the form. You can also drop the client's JD on this page, and I read it for you." },
      { at: { role: "box", name: ["Job title *", "Job title"] }, say: "The job title and the company are all it needs. The rest can wait." },
      { at: { role: "button", name: "Add job", near: ".shell-page form" }, say: "Press Add job when it is right." }],
  },
  {
    id: "job-ad", title: "Write a job ad", on: "job", needs: ["jobs:update"],
    words: [["ad", "ads", "advert", "advertisement", "careers page"], ["job", "write", "make", "create", "post", "new", "add", "publish"]], not: ["lead", "leads", "find"],
    steps: [
      { at: { role: "tab", name: "Job ads" }, press: true, say: "The ads of a job are under Job ads." },
      { at: { role: "fold", name: "New ad" }, maybe: true, say: "New ad writes one, for LinkedIn, JobStreet or your careers page." },
      { at: { role: "button", name: "New ad" }, maybe: true, say: "New ad writes one, for LinkedIn, JobStreet or your careers page." }],
  },
  {
    id: "client-link", title: "Send a client a shortlist link", on: "job", needs: ["shortlists:share"],
    words: [["link", "shortlist", "share"], ["client", "clients", "shortlist", "customer"]], not: ["linkedin"],
    steps: [
      { at: { role: "tab", name: "Client links" }, press: true, say: "Client links are pages your client opens to see the shortlist and answer." },
      { at: { role: "button", name: "New link*" }, maybe: true, say: "This makes one. Choose who is on it, and whether their names are hidden." }],
  },
  {
    id: "add-company", title: "Add a company", on: "#/companies", needs: ["companies:create"],
    words: [["add", "create", "new", "make", "tambah"], ["company", "companies", "client", "clients", "prospect", "syarikat"]], not: ["contact", "candidate", "job", "note", "link", "benefit", "benefits", "category", "categories"],
    steps: [
      { at: { role: "button", name: "Add company" }, press: true, say: "Add company opens the form." },
      { at: { role: "box", name: ["Name *", "Name"] }, say: "Its name is all it needs. With the website, HyPlug can tell it from another of the same name." },
      { at: { role: "button", name: "Add company", near: ".shell-page form" }, say: "Then press Add company." }],
  },
  {
    id: "add-contact", title: "Add a contact", on: "#/contacts", needs: ["contacts:create"],
    words: [["add", "create", "new", "make", "tambah"], ["contact", "contacts", "hiring manager", "hr person"]], not: ["note", "job", "folder", "role", "roles"],
    steps: [
      { at: { role: "button", name: "Add contact" }, press: true, say: "Add contact opens the form." },
      { at: { role: "box", name: "First name" }, say: "Their name and company are all it needs. A phone number makes WhatsApp work too." },
      { at: { role: "button", name: "Add contact", near: ".shell-page form" }, say: "Then press Add contact." }],
  },
  {
    id: "columns", title: "Choose the columns, and sort a list", on: "#/contacts", needs: ["contacts:read"],
    words: [["column", "columns", "sort", "sorting"], ["contact", "contacts", "company", "companies", "column", "columns", "list", "sort", "hide", "show", "role", "status", "category"]], not: ["candidate", "candidates", "job", "email table"],
    steps: [
      { at: { role: "button", name: "Columns" }, say: "Columns: tick what you want to see. The Companies list has it too." },
      { at: { role: "button", name: "Role" }, maybe: true, say: "Press a heading to sort by it, again for Z to A, and once more for newest first." }],
  },
  {
    id: "folders", title: "Keep candidates in a folder", on: "#/candidates", needs: ["folders:use"],
    words: [["folder", "folders"], ["candidate", "candidates", "add", "create", "make", "new", "use", "folder", "share", "put"]], not: ["lead", "leads", "outlook", "mail"],
    steps: [
      { at: { role: "button", name: "+ New folder" }, say: "New folder makes one. Then drag people onto it, or tick several and add them together." }],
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
    id: "appointment", title: "Open the calendar and add an appointment", on: "#/calendar", needs: ["calendars:use"],
    words: [["calendar", "kalendar", "appointment", "appointments", "meeting", "event", "schedule an interview", "book"], ["open", "add", "create", "new", "make", "book", "use", "schedule", "set", "calendar", "go", "tambah"]], not: ["booking hours", "feed", "subscribe", "connect", "bookings", "sync"],
    steps: [
      { at: { role: "button", name: ["Month", "Week"] }, maybe: true, say: "See it by month, week or day here." },
      { at: { role: "button", name: "New appointment" }, press: true, say: "New appointment adds one. Pressing a time in the calendar does too." },
      { at: { role: "box", name: "Title" }, say: "Give it a title, then who comes, the day and the time. Teams, Meet or Zoom adds a link by itself." },
      { at: { role: "button", name: ["Save", "Send"], near: "[role='dialog']" }, say: "Then press this. With people invited, it sends them the invite." }],
  },
  {
    id: "export", title: "Export a list to Excel", on: "#/candidates", needs: ["candidates:export"],
    words: [["export", "excel", "csv", "spreadsheet", "eksport"], ["candidate", "candidates", "list", "export", "download", "to", "calon", "excel"]], not: ["import", "job", "jobs", "company", "companies", "contact", "contacts", "placement", "placements", "report", "reports", "bola", "can you"],
    steps: [{ at: { role: "fold", name: "Export candidates" }, say: "Export makes an Excel or CSV file of what the list shows. Jobs, Companies, Contacts and Placements have one too." }],
  },
  {
    id: "duplicates", title: "Merge duplicate candidates", on: "#/candidates", needs: ["candidates:merge"],
    words: [["merge", "duplicate", "duplicates", "gabung", "pendua"], ["candidate", "candidates", "merge", "duplicate", "duplicates", "find", "calon"]], not: ["company", "companies", "contact", "contacts", "undo", "unmerge"],
    steps: [{ at: { role: "link", name: "Possible duplicates" }, say: "Possible duplicates lists people who look the same, side by side, to merge or keep apart." }],
  },
  {
    id: "find-ads", title: "Find companies that are hiring", on: "#/leads", needs: ["leads:read"],
    words: [["lead", "leads", "hiring companies", "new ads", "job leads"], ["find", "get", "new", "add", "search", "use", "work", "save", "leads"]],
    steps: [
      { at: { role: "button", name: "Find new ads" }, maybe: true, say: "Find new ads reads LinkedIn and JobStreet for companies hiring now." },
      { at: { role: "button", name: "+ Save a lead" }, maybe: true, say: "Or save one you found yourself." }],
  },
];
