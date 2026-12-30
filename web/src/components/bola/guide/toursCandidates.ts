// Bola's tutorials on a candidate's page (1.266.0); tours.ts says how they are written.
import { tableFirst, type WrittenTour } from "./guideTypes";

const CV = ["cv", "cvs", "resume", "resumes", "résumé"];

export const CANDIDATE_TOURS: readonly WrittenTour[] = [
  {
    id: "edit-candidate", title: "Edit a candidate's profile", on: "candidate", needs: ["candidates:update"],
    words: [["edit", "change", "update", "correct", "fix", "tukar"], ["candidate", "candidates", "profile", "details", "phone", "name", "calon", "notice period", "nationality"]],
    not: ["job", "status", "salary", "note", "stage", "company", "contact", "password", "account", "column", "columns", "photo", "picture", "signature", "owner", "owns", "my", "template", "templates", "tag", "tags", "skill", "skills", "folder", "stages", "filter", "filters", "interview", "cv", "resume", "call", "offer", "feedback"],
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
    id: "whatsapp-job", title: "WhatsApp a candidate about a job", on: "candidate", needs: ["emails:send", "notes:create"],
    words: [["whatsapp", "wa", "wassap", "whats app", "reach out"], ["job", "jobs", "role", "opening", "position", "vacancy", "jawatan", "kerja"], ["candidate", "candidates", "calon", "someone", "them", "him", "her"]],
    not: ["template", "templates", "import", "contact", "contacts", "hr", "hiring manager", "linkedin", "email"],
    steps: [
      { at: { role: "tab", name: "Jobs" }, press: true, say: "Start from the job it is about: it is under Jobs." },
      { at: { role: "button", name: "WhatsApp about this job" }, say: "The green WhatsApp icon types a first message about that job. It never names the client. Read it, then open it in WhatsApp.",
        missing: "They are not on a job yet. Put them on one with Add to a job, then the WhatsApp icon shows beside Email client." }],
  },
  {
    id: "screening-call", title: "Do a screening call", on: "candidate", needs: ["notes:create"],
    words: [["screening", "screenings", "screen", "screening call", "screening calls"], ["do", "make", "start", "log", "record", "candidate", "candidates", "calon", "someone", "screening", "screenings", "screen"]], not: ["contact", "client", "company", "bd", "business development", "template", "question", "questions", "delete", "sound", "microphone", "target", "report", "update call", "reference", "internal", "many", "my calls", "reminder", "remind", "edit", "change", "summary", "transcript", "transcribe", "stage"],
    steps: [
      { at: { role: "link", name: "Screening call" }, press: true, into: "screening", say: "Screening call opens the call page, with their CV beside your notes." },
      { at: { role: "button", name: "Record call" }, maybe: true, say: "Record call listens and writes the notes for you. Or type them yourself as you talk." },
      { at: { role: "button", name: "Save*" }, maybe: true, say: "Press Save at the end, and the call is kept under their Activity." }],
  },
  {
    id: "reference-check", title: "Do a reference check", on: "candidate", needs: ["notes:create"],
    words: [["reference", "references", "referee", "referees"], ["check", "checks", "do", "make", "start", "candidate", "add", "call", "calls", "upload", "record"]],
    steps: [
      { at: { role: "link", name: "Reference check" }, press: true, into: "reference-check", say: "Reference check opens a page of its own for the call to their referee." },
      { at: { role: "button", name: "Upload a file instead" }, maybe: true, say: "Did the referee fill in a form? Upload it here, and the answers go into the boxes." },
      { at: { role: "box", name: "Referee" }, maybe: true, say: "Who the referee is goes here. Under it is each question to ask." },
      { at: { role: "button", name: "Save the reference check" }, say: "Save keeps it under Activity, and as a file with their CVs." }],
  },
  {
    id: "folders", title: "Keep candidates in a folder", on: "#/candidates", needs: ["folders:use"],
    words: [["folder", "folders"], ["candidate", "candidates", "add", "create", "make", "new", "use", "folder", "share", "put"]], not: ["lead", "leads", "outlook", "mail"],
    steps: [
      tableFirst("Folders are made"),
      { at: { role: "button", name: "Folders" }, press: true, maybe: true, say: "This button shows your folders over the list." },
      { at: { role: "button", name: "+ New folder" }, say: "New folder makes one. Then drag people onto it, or click their rows and press Add to folder." }],
  },
  {
    id: "views", title: "Save a view of the candidates", on: "#/candidates", needs: ["candidates:read"],
    words: [["view", "views"], ["save", "saved", "make", "create", "new", "own", "keep", "candidate", "candidates", "list", "search", "filters"]], not: ["cv", "resume", "calendar", "contact", "contacts", "company", "companies"],
    steps: [
      tableFirst("Views are saved"),
      { at: { role: "button", name: "Filters*" }, say: "First search, or choose filters here, until the list shows the people you want." },
      { at: { role: "button", name: "Save a view" }, say: "Then this keeps it under a name you give it. Next time, one press on that name shows the same search." }],
  },
  {
    id: "export", title: "Export a list to Excel", on: "#/candidates", needs: ["candidates:export"],
    words: [["export", "excel", "csv", "spreadsheet", "eksport"], ["candidate", "candidates", "list", "calon", "excel", "csv"]], not: ["import", "job", "jobs", "company", "companies", "contact", "contacts", "placement", "placements", "report", "reports", "bola", "can you"],
    steps: [{ at: { role: "fold", name: ["Export candidates", "AI search and more", "More for this list"] }, say: "Export makes an Excel or CSV file of what the list shows. Jobs, Companies, Contacts and Placements have one too." }],
  },
  {
    id: "duplicates", title: "Merge duplicate candidates", on: "#/candidates", needs: ["candidates:merge"],
    words: [["merge", "duplicate", "duplicates", "gabung", "pendua"], ["candidate", "candidates", "duplicate", "duplicates", "calon", "people", "records"]], not: ["company", "companies", "contact", "contacts", "undo", "unmerge"],
    steps: [
      { at: { role: "fold", name: ["AI search and more", "More for this list"] }, press: true, maybe: true, say: "It is under these three dots." },
      { at: { role: "link", name: "Possible duplicates" }, say: "Possible duplicates lists people who look the same, side by side, to merge or keep apart." }],
  },
  {
    id: "delete-candidate", title: "Delete a candidate", on: "candidate", needs: ["candidates:read"],
    words: [["delete", "remove", "padam", "erase"], ["candidate", "candidates", "calon", "profile"]], not: ["job", "folder", "tag", "tags", "skill", "photo", "note", "cv", "duplicate", "duplicates", "from", "restore", "undo", "deleted"],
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
    words: [["email", "mail", "send", "submit", "share", "emel", "hantar"], ["client", "clients", "hiring manager", "submit", "share"], [...CV, "candidate", "candidates", "profile", "shortlist"]], not: ["link", "template"],
    steps: [
      { at: { role: "tab", name: "Jobs" }, press: true, say: "Start from the job you send them for: it is under Jobs." },
      { at: { role: "button", name: "Email client" }, say: "Email client writes to the job's contact, with their CV attached and their details in a table. You check it and press Send.",
        missing: "They are not on a job yet. Put them on one with Add to a job, then Email client shows beside it." }],
  },
  {
    id: "reminder", title: "Set a reminder", on: "candidate", needs: ["notes:create"],
    words: [["reminder", "reminders", "remind", "peringatan", "task", "a follow up"], ["set", "add", "create", "make", "me", "candidate", "get", "write"]], not: ["interview", "assign", "lead", "leads", "automation", "automations", "follow up call", "follow up calls"],
    steps: [
      { at: { role: "tab", name: "Activity" }, press: true, say: "Reminders are written as notes, under Activity." },
      { at: { role: "box", name: "Note" }, say: "Type /date and pick a day: you are reminded then, and it goes on your calendar." },
      { say: "Or just tell me: \"remind me to call them on Friday\"." }],
  },
  {
    id: "update-call", title: "Do an update call with a candidate", on: "candidate", needs: ["notes:create"],
    words: [["update call", "update calls", "check in call", "check in calls", "follow up call", "follow up calls", "catch up call", "catch up calls", "call back"]], not: ["contact", "client", "company"],
    steps: [
      { at: { role: "link", name: "Update call" }, press: true, into: "update-call", say: "Update call opens the call page, with what you know of them filled in." },
      { at: { role: "button", name: "Record call" }, maybe: true, say: "Record call listens and writes the notes for you. Or type them yourself as you talk." },
      { at: { role: "button", name: "Save*" }, say: "Change what you hear, such as their notice period or salary, and press Save. Only what you changed goes on their profile." }],
  },
  {
    id: "internal-interview", title: "Do an internal interview", on: "candidate", needs: ["notes:create"], words: [["internal interview", "internal interviews", "interview a candidate myself"]],
    steps: [
      { at: { role: "link", name: "Internal interview" }, press: true, into: "internal-interview", say: "Internal interview opens a page for your own interview of them, with their CV beside your notes." },
      { at: { role: "box", name: "Add the colleagues who joined" }, maybe: true, say: "Add the colleagues who joined: each is told in their bell, and it counts for them too." },
      { at: { role: "button", name: "Save the internal interview" }, say: "Write as you talk, or press Record call. Then save it here." }],
  },
  {
    id: "work-rights", title: "Set a candidate's work rights", on: "candidate", needs: ["candidates:update"],
    words: [["work rights", "work right", "work permit", "work pass", "visa", "work authorization", "work authorisation", "employment pass", "local or foreigner", "pr status"]], not: ["filter", "search", "find"],
    steps: [{ at: { role: "button", name: "Local" }, say: "Press what they have, on this stripe: Local, PR, Spousal, or Needs pass. It is saved at once." }],
  },
  {
    id: "reschedule", title: "Change or cancel an interview", on: "candidate", needs: ["interviews:schedule"],
    words: [["reschedule", "cancel", "move", "change", "edit", "postpone"], ["interview", "interviews", "temuduga"]], not: ["internal", "insights", "stage", "categories", "category", "template"],
    steps: [
      { at: { role: "tab", name: "Jobs" }, press: true, say: "Their interviews are under Jobs, each beside its job." },
      { at: { role: "button", name: "Edit interview" }, maybe: true, say: "The pencil changes the time, the place or who comes. A new invitation goes out." },
      { at: { role: "button", name: "Cancel interview" }, maybe: true, say: "And this cancels it. You are asked first." },
      { say: "An interview shows here once it is scheduled. Done and Did not come are beside it too." }],
  },
  {
    id: "feedback", title: "Give feedback on an interview", on: "candidate", needs: ["interviews:feedback"],
    words: [["feedback"], ["interview", "interviews", "candidate", "give", "add", "write", "leave", "enter", "put"]], not: ["client", "bola", "hyplug"],
    steps: [
      { at: { role: "tab", name: "Jobs" }, press: true, say: "Interviews are under Jobs, each beside its job." },
      { at: { role: "button", name: ["Save feedback", "Edit my feedback"] }, maybe: true, say: "Choose yes or no, write why, and save it here." },
      { say: "Your feedback form shows here once you have interviewed them. The Dashboard's Today list reminds you of it too." }],
  },
  {
    id: "offer", title: "Make an offer to a candidate", on: "candidate", needs: ["offers:manage"],
    words: [["offer", "offers"], ["make", "record", "add", "create", "enter", "change", "edit", "candidate", "new", "send"]], not: ["reject", "approve", "counter", "salary of", "move", "stage"],
    steps: [
      { at: { role: "tab", name: "Jobs" }, press: true, say: "Start from the job the offer is for: it is under Jobs." },
      { at: { role: "button", name: "Make offer" }, maybe: true, say: "Make offer keeps the salary, the start date and the day to answer by. It is your own record: HyPlug sends it to nobody." },
      { at: { role: "list", name: "Move *" }, say: "Make offer shows from the Submitted stage on. Move them there first if it isn't here.",
        missing: "They are not on a job yet. Put them on one with Add to a job; Make offer shows from the Submitted stage on." }],
  },
  {
    id: "booking-link", title: "Let a candidate book a time with you", on: "candidate", needs: ["scheduling:use", "emails:send"],
    words: [["booking link", "booking links", "book a time", "pick a time", "choose a time", "book a slot", "book time", "calendly"]], not: ["hours", "template"],
    steps: [
      { at: { role: "button", name: "Email" }, press: true, say: "Start an email to them.", missing: "I can't see the envelope here. The candidate needs an email address first." },
      { at: { role: "button", name: "+ Booking link" }, maybe: true, say: "Booking link puts a link in it: they pick a time that suits them, and it goes on your calendar." },
      { say: "Your free hours for it are in Settings, under Your account, Booking hours. Ask me \"where are my booking hours\"." }],
  },
];
