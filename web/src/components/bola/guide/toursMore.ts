// Bola's tutorials on jobs, clients, leads and the day's work beyond the
// everyday ones (1.268.0); tours.ts says how they are written.
import type { WrittenTour } from "./guideTypes";

const SEE = ["see", "view", "find", "check", "look", "show", "read", "where", "get", "list", "tengok"];
const JOB = ["job", "jobs", "vacancy", "role", "kerja"];
const MANY = ["several", "bulk", "many", "multiple", "mass", "batch", "at once", "all at once", "together"];

export const MORE_TOURS: readonly WrittenTour[] = [
  // Candidates
  {
    id: "many-candidates", title: "Do something for several candidates at once", on: "#/candidates", needs: ["candidates:read"],
    words: [[...MANY, "select", "selected", "tick"], ["candidate", "candidates", "calon", "people", "email", "emails", "cvs", "select"]], not: ["upload", "import", "reject", "move", "pipeline", "stage", "client", "delete", "drop"],
    steps: [
      { at: { role: "button", name: "Choose *", near: ".cvs-people" }, maybe: true, say: "The circle beside a name picks it. Pick as many as you like: their CVs stay open beside the list." },
      { at: { role: "record", name: "#/candidates/cand_", near: "table" }, maybe: true, say: "Click beside a name, on its row, to pick it. Shift and click picks all up to there; Ctrl and A picks them all." },
      { at: { role: "button", name: ["✉ Email each separately", "Email each"] }, maybe: true, say: "This writes to all of them. Each gets a copy of their own, with their own name in it." },
      { say: "With people picked, a bar shows here: Email each separately, Add to folder, Add to a job and Format CVs." }],
  },
  {
    id: "read-cvs", title: "Read CVs straight from the list", on: "#/candidates", needs: ["documents:read"],
    words: [["read", "see", "view", "browse", "preview", "flip through", "look"], ["cvs", "cv", "resume", "resumes"], ["without opening", "from the list", "in the list", "beside the list", "one by one", "full resume", "quickly", "straight", "preview", "browse"]],
    steps: [{ at: { role: "button", name: "CVs", near: ".two-views" }, say: "CVs shows each one's CV beside the list, with their notes and jobs. Previous and Next, or the arrow keys, go through them." }],
  },
  {
    id: "review-cv", title: "Check what was read from a CV", on: "candidate", needs: ["documents:read", "candidates:update"],
    words: [["review", "read from", "re read", "reread", "read again", "autofill", "auto fill", "read details", "details read", "parse", "fill the profile", "update the profile", "update a profile", "profile from"], ["cv", "resume", "profile", "details"]], not: ["company", "bulk"],
    steps: [
      { at: { role: "tab", name: "CV & files" }, press: true, say: "Their CVs are under CV & files. Pick one in the list." },
      { at: { role: "button", name: ["Review details", "Read details"] }, say: "This reads the CV, and puts what it says beside the profile. Tick what is right, and only that is saved.",
        missing: "I can't see it here. It needs a CV of theirs, not a formatted one." }],
  },
  {
    id: "catch-up", title: "Catch up on a candidate", on: "candidate", needs: ["assistant:use"],
    words: [["catch up", "catch me up", "summarise", "summarize", "sum up", "red flags", "gaps", "ask the ai", "ai assistant", "use ai", "ai", "up to speed", "brief me"], ["candidate", "candidates", "calon", "profile", "person", "ai assistant", "red flags", "them"]], not: ["search", "find", "call", "calls", "jd", "score", "rank", "match", "key", "provider", "usage", "job"],
    steps: [
      { say: "With their page open, open my chat. Catch me up is above the box: where things stand, in a few lines." },
      { say: "Gaps and red flags beside it says what to ask them about. Or ask me anything about them: I know whose page you have open." },
      { say: "A job's page has the same. Names and salaries are never sent to the AI." }],
  },
  {
    id: "score-fit", title: "Check how well someone fits a job", on: "candidate", needs: ["matching:create"],
    words: [["fit", "fits", "score", "scoring", "suits"], ["candidate", "candidates", "someone", "job", "check", "score", "calon", "person"]], not: ["rank", "possible", "find", "all"],
    steps: [
      { at: { role: "tab", name: "Jobs" }, press: true, say: "The jobs they are on are under Jobs." },
      { at: { role: "button", name: "Score fit" }, say: "Score fit gives a mark out of 100 for that job, with the reasons and the gaps.", missing: "They are not on a job yet. Put them on one with Add to a job, then Score fit shows beside it." }],
  },
  {
    id: "consent", title: "Record a candidate's consent", on: "candidate", needs: ["privacy:record"],
    words: [["consent", "pdpa", "permission to keep", "persetujuan"], ["record", "add", "get", "ask", "log", "candidate", "for", "set", "give"]], not: ["withdrawn", "withdrew", "setting", "settings", "retention"],
    steps: [
      { at: { role: "tab", name: "Details" }, press: true, say: "Their consent is at the end of Details, under Data protection." },
      { at: { role: "button", name: "Record consent" }, say: "Record consent keeps what they agreed to, and when. A request about their data is logged beside it." }],
  },
  {
    id: "leads-for-candidate", title: "Find openings for a candidate", on: "candidate", needs: ["leads:read"],
    words: [["opening", "openings", "leads for", "jobs for", "job for", "market a candidate", "spec a candidate", "spec cv"], ["candidate", "candidates", "calon", "someone", "find"]], not: ["add", "put"],
    steps: [{ at: { role: "link", name: "Find leads" }, say: "Find leads reads their CV and looks for companies hiring for that, in your leads and on the internet." }],
  },
  {
    id: "find-by-phone", title: "Find someone by phone number or email", needs: ["candidates:read"],
    words: [["find", "search", "look up", "who", "cari"], ["by phone", "phone number", "by number", "by email", "by name", "mobile number", "unknown number"]],
    steps: [{ at: { role: "list", name: "Search everything", near: ".topbar" }, say: "Type or paste it here, in any form: 012-345 6789 or +60123456789. Old and alternate ones are found too." }],
  },
  // Jobs
  {
    id: "see-pipeline", title: "See the pipeline of a job", on: "job", needs: ["pipeline:read"],
    words: [["pipeline", "kanban", "board", "funnel", "progress of a job"], [...SEE, "switch", "use", "open", "kanban"]], not: ["stages", "stage", "setting", "settings", "template", "forecast"],
    steps: [
      { at: { role: "button", name: "Steps" }, say: "Steps shows one stage at a time, with those waiting longest first." },
      { at: { role: "button", name: "Board" }, say: "Board shows every stage side by side. Drag a card to move someone." }],
  },
  {
    id: "move-many", title: "Move, reject or email several people on a job", on: "job", needs: ["pipeline:update"],
    words: [MANY, ["move", "reject", "rejecting", "email", "send", "people on a job", "shortlist"], ["candidate", "candidates", "people", "reject", "move", "job", "client", "calon"]],
    steps: [
      { at: { role: "button", name: ["Steps", "Board"] }, say: "On the pipeline, click each person's row or card to pick them. Click again to let go." },
      { say: "A bar then shows at the top: move them all, reject them, email the client about them, or make one client link." }],
  },
  {
    id: "undo-reject", title: "Bring back someone who was rejected", on: "job", needs: ["pipeline:update"],
    words: [["undo", "bring back", "reopen", "restore", "put back", "unreject", "reconsider", "un reject", "mistake"], ["reject", "rejected", "rejection", "withdrawn", "withdrew"]],
    steps: [
      { at: { role: "fold", name: "Rejected or withdrawn*" }, say: "They are all kept in here. Open it, find the person, and choose a stage for them again.", missing: "Nobody was rejected on this job." }],
  },
  {
    id: "score-job", title: "Rank the candidates on a job", on: "job", needs: ["matching:create"],
    words: [["rank", "ranking", "score", "best fit", "compare", "order"], ["candidates", "everyone", "pipeline", "applicants", "calon"]], not: ["jd", "ai search", "cv", "cvs", "column", "columns"],
    steps: [
      { at: { role: "button", name: "Score" }, say: "Score has the AI mark everyone on the job out of 100, with the reasons. Then they can be ordered best first.", missing: "I can't see Score here. It shows for an open job, when the AI is on." }],
  },
  {
    id: "applicants", title: "See who applied for a job", on: "job", needs: ["pipeline:read"],
    words: [["applicant", "applicants", "applied", "applications", "application", "applies"], [...SEE, "who", "new", ...JOB]], not: ["entra", "microsoft", "reject", "score", "rank"],
    steps: [
      { at: { role: "tab", name: "Applied" }, say: "People who apply come in here by themselves, at Applied. The bell tells you of each one." },
      { say: "They come from the careers page and from the links in your ads." }],
  },
  {
    id: "client-feedback", title: "See what the client said", on: "job", needs: ["pipeline:read"],
    words: [["client feedback", "client said", "client says", "client s feedback", "client s answer", "client s reply", "client answered", "client replied", "client think", "feedback from the client", "feedback from client", "client opened"]],
    steps: [
      { at: { role: "tab", name: "Client links" }, press: true, say: "Every link you sent is here, with when it was opened." },
      { say: "Beside each person is the client's answer: approved, rejected or a question. It is in your Today list and the bell too." }],
  },
  {
    id: "job-details", title: "Change a job's openings, place or hiring contact", on: "job", needs: ["jobs:update"],
    words: [["openings", "headcount", "hiring contact", "work type", "intake date", "remote", "hybrid", "job location", "location of a job"], ["add", "change", "edit", "set", "update", "put", "enter"]], not: ["candidate", "find"],
    steps: [
      { at: { role: "button", name: "Edit job" }, press: true, say: "Edit job opens its details." },
      { at: { role: "list", name: "Hiring contact" }, maybe: true, say: "Who at the client is hiring: they are the one Email client writes to." },
      { at: { role: "box", name: "Openings" }, maybe: true, say: "How many people they need. The place and the work type are here too." },
      { at: { role: "button", name: "Save", near: ".shell-page form" }, say: "Then press Save." }],
  },
  {
    id: "job-description", title: "Change the job description of a job", on: "job", needs: ["jobs:read"],
    words: [["edit", "change", "update", "replace", "see", "read", "view", "correct"], ["jd", "job description", "description"]], not: ["ai", "company", "candidate"],
    steps: [
      { at: { role: "tab", name: "Job details" }, press: true, say: "The description, and the client's own file, are under Job details." },
      { at: { role: "box", name: "Drop a job description" }, maybe: true, say: "Drop a newer file here to replace or add to it." },
      { at: { role: "button", name: "Edit job" }, maybe: true, say: "The words themselves are changed here, in Edit job." },
      { say: "Everyone who writes an ad or scores a candidate for this job works from that description." }],
  },
  {
    id: "job-budget", title: "Add the salary budget of a job", on: "job", needs: ["jobs.salary:read"],
    words: [["budget", "salary range", "retainer", "salary"], [...JOB, "job s salary"], ["add", "change", "set", "update", "edit", "enter", "see", "put", "budget", "retainer"]], not: ["candidate", "who can see", "candidate s", "expected", "current"],
    steps: [
      { at: { role: "tab", name: "Budget & retainer" }, press: true, say: "The budget is under Budget & retainer, seen only by those who may see salaries." },
      { at: { role: "button", name: ["Add budget", "Edit budget"] }, maybe: true, say: "This adds it: from, to, and by month or year." },
      { say: "A retainer, paid in parts before anyone is placed, is kept here too." }],
  },
  {
    id: "market", title: "Get market and salary insights for a job", on: "job", needs: ["market:read"],
    words: [["market", "salary insights", "salary benchmark", "benchmark", "market rate", "market map", "going rate"], ["insight", "insights", "map", "get", "see", "rate", "job", "salary", "check", "make", "benchmark"]], not: ["candidate"],
    steps: [
      { at: { role: "tab", name: "Market map" }, press: true, say: "Market map shows who does this work, where, and what it pays." },
      { at: { role: "button", name: "Get insights" }, maybe: true, say: "Get insights has the AI write it up, to download as Word or PDF for the client." },
      { say: "It counts your own candidates and jobs first, so it gets better the more you have." }],
  },
  {
    id: "interview-prep", title: "Prepare a candidate for an interview", on: "job", needs: ["interviews:read"],
    words: [["prep", "prepare", "preparation", "interview questions", "interview insights", "questions the client asks"], ["interview", "interviews", "candidate", "client", "job"]], not: ["screening"],
    steps: [
      { at: { role: "tab", name: "Interview insights" }, press: true, say: "Interview insights keeps the questions this client asks." },
      { at: { role: "button", name: "Record a question" }, maybe: true, say: "Add each question a candidate was asked, after their interview." },
      { at: { role: "button", name: "Write prep with AI" }, say: "And this writes a page to prepare the next one, from the job and those questions.", missing: "The AI writes the prep here once it is switched on." }],
  },
  {
    id: "careers-page", title: "Open your careers page", on: "#/jobs", needs: ["jobs:read"],
    words: [["careers page", "career page", "careers site", "careers website"], [...SEE, "open", "set up", "setup", "share", "link", "use"]], not: ["publish", "post", "ad", "ads"],
    steps: [
      { at: { role: "link", name: "Careers page" }, say: "This is your own careers page, with every ad you published. Share its address anywhere." },
      { say: "To put a job on it: open the job, then Job ads, and publish an ad. Its address is set in Settings, under General." }],
  },
  // Companies and contacts
  {
    id: "company-jobs", title: "See the jobs and contacts of a company", on: "company", needs: ["companies:read"],
    words: [["jobs", "contacts", "people"], ["company", "company s", "client", "client s"], SEE], not: ["export", "merge", "add", "hr", "column", "columns", "hiring", "linkedin", "link", "duplicate"],
    steps: [
      { at: { role: "tab", name: "Jobs" }, say: "Their jobs, open and closed, are here." },
      { at: { role: "tab", name: "Contacts" }, say: "And their people here. Each has an Add button, with the company already filled in." }],
  },
  {
    id: "follow-company", title: "Follow a client's own job ads", on: "#/leads", needs: ["leads:read"],
    words: [["follow", "watch", "track", "pull", "job ads of", "monitor"], ["company", "companies", "client", "clients", "client s"]], not: ["candidate", "up"],
    steps: [
      { at: { role: "tab", name: "Clients" }, press: true, say: "Under Clients are the companies you marked as clients." },
      { at: { role: "button", name: "Follow" }, maybe: true, say: "Follow the ones you want to watch." },
      { at: { role: "button", name: "Pull job ads*" }, maybe: true, say: "Tick up to 15, and this reads what they advertise on LinkedIn, with the companion." },
      { say: "The ads you pick become leads." }],
  },
  {
    id: "delete-company", title: "Delete a company", on: "company", needs: ["companies:read"],
    words: [["delete", "remove", "padam", "erase"], ["company", "companies", "client", "syarikat"]], not: ["contact", "duplicate", "category", "categories", "candidate", "document", "note", "job", "benefit", "benefits", "folder", "from", "restore", "deleted"],
    steps: [{ at: { role: "button", name: "Delete" }, say: "Delete moves it to the Bin, and asks you first. An admin can put it back from Settings, under Bin.", missing: "Your role may not delete companies. Ask your admin." }],
  },
  {
    id: "delete-contact", title: "Delete a contact", on: "contact", needs: ["contacts:read"],
    words: [["delete", "remove", "padam", "erase"], ["contact", "contacts"]], not: ["duplicate", "candidate", "note", "folder", "from", "details", "blind", "restore", "deleted", "role", "roles"],
    steps: [{ at: { role: "button", name: "Delete" }, say: "Delete moves them to the Bin, and asks you first. If they only changed jobs, choose No under Still works there instead.", missing: "Your role may not delete contacts. Ask your admin." }],
  },
  {
    id: "verify-email", title: "Check that a contact's email works", on: "contact", needs: ["contacts:read"],
    words: [["verify", "check", "valid", "works", "bounce", "bounced"], ["email", "emails", "email address"]], not: ["candidate", "inbox", "mailbox", "signature", "template"],
    steps: [{ at: { role: "button", name: "Verify email" }, say: "This asks their mail server if the address exists. Nothing is sent to them.", missing: "I can't see it here. The contact needs an email address first." }],
  },
  {
    id: "whatsapp-contact", title: "WhatsApp a contact", on: "contact", needs: ["contacts:read"],
    words: [["whatsapp", "wa", "wassap", "whats app"], ["contact", "contacts", "client", "hr", "hiring manager"]], not: ["template", "templates", "candidate"],
    steps: [{ at: { role: "button", name: "WhatsApp" }, say: "WhatsApp opens a chat with them, with one of your messages ready to send.", missing: "I can't see WhatsApp here: they need a mobile number first." }],
  },
  // Leads
  {
    id: "save-lead", title: "Save a lead you found", on: "#/leads", needs: ["leads:manage"],
    words: [["save", "add", "key in", "enter", "create"], ["lead", "leads"]], not: ["folder", "folders", "job from", "into", "turn", "convert", "company"],
    steps: [{ at: { role: "button", name: "+ Save a lead" }, say: "Paste the ad's link here, or type the company and the job. The companion also saves the ad you are looking at in one click." }],
  },
  {
    id: "lead-status", title: "Mark a lead as contacted", on: "#/leads", needs: ["leads:manage"],
    words: [["status", "mark", "contacted", "ignore", "not for us", "assign"], ["lead", "leads"]],
    steps: [
      { at: { role: "list", name: "Status of *" }, say: "Choose where it stands: to contact, contacted, became a client and so on.", missing: "There is no lead here yet. Find new ads brings some in." },
      { say: "Contacted sets a follow-up four days on, which shows under Today when it is due." }],
  },
  {
    id: "lead-folders", title: "Keep leads in a folder", on: "#/leads", needs: ["leads:manage"],
    words: [["folder", "folders"], ["lead", "leads"]],
    steps: [{ at: { role: "button", name: "+ New folder" }, say: "New folder makes one. Then tick leads and add them, or drag one onto it. You can share a folder with your team." }],
  },
  {
    id: "lead-to-company", title: "Turn a lead into a company or a job", on: "#/leads", needs: ["leads:manage"],
    words: [["turn", "convert", "create", "make", "add", "into"], ["lead", "leads"], ["job", "job order", "company", "client"]], not: ["folder"],
    steps: [
      { at: { role: "button", name: "*to HyPlug*" }, maybe: true, say: "This adds the company to HyPlug, with its LinkedIn page." },
      { say: "For a job: press the ad's title to open it beside the list, then Create job from this lead. The ad's words are filled in." }],
  },
  {
    id: "lead-hr", title: "Find who to call about a lead", on: "#/leads", needs: ["leads:read", "companion:use"],
    words: [["hr", "who to call", "decision maker", "contact person", "pitch", "approach a lead", "contact", "call", "who"], ["lead", "leads"]], not: ["contacted", "status"],
    steps: [
      { at: { role: "button", name: "Find HR for *" }, say: "Find HR looks for the company's HR people on LinkedIn, and saves the ones you pick as contacts.", missing: "There is no lead here yet. Find new ads brings some in." },
      { at: { role: "tab", name: "Today" }, say: "Then Today has a note to them drafted for you, with who you have for the job." }],
  },
  {
    id: "lead-sources", title: "Have new job ads come in every day", on: "#/leads", needs: ["leads:manage"],
    words: [["job alert", "job alerts", "alerts", "automatic", "automatically", "every day", "daily", "come in", "sources", "source of leads", "job board"], ["lead", "leads", "job", "ads", "job alerts", "alerts", "companies"]], not: ["candidate", "candidates", "report", "backup", "post"],
    steps: [
      { at: { role: "tab", name: "Sources" }, press: true, say: "Sources are the job boards and careers pages HyPlug reads every day." },
      { at: { role: "button", name: "Add source" }, say: "Choose the kind, give its address and add it. Its new ads then come in by themselves." }],
  },
  // Placements, the Dashboard, the calendar and the team
  {
    id: "placements-list", title: "Follow your placements, guarantees and payments", on: "#/placements", needs: ["placements:read"],
    words: [["placement", "placements", "guarantee", "guarantees", "commission", "billings", "overdue"], [...SEE, "track", "follow", "ending", "my", "company", "overdue"]], not: ["record", "report", "reports", "export", "terms", "make"],
    steps: [
      { at: { role: "button", name: "This year" }, maybe: true, say: "Choose the dates first: this year, last year or your own." },
      { at: { role: "list", name: "Guarantee" }, say: "Filter by guarantee, company, recruiter or invoice. The tiles above count who is ending soon and what is overdue." }],
  },
  {
    id: "placement-change", title: "Mark an invoice paid, or a placement that fell through", on: "#/placements", needs: ["placements:manage"],
    words: [["paid", "fell through", "fall through", "left in guarantee", "replacement", "start date", "guarantee period"], ["invoice", "placement", "mark", "candidate", "record", "add", "change", "set", "client"]], not: ["claim", "claims"],
    steps: [
      { at: { role: "box", name: "Search placements" }, say: "Find the placement here first." },
      { say: "Its three dots have Change: the start date, the guarantee, Paid on for the invoice, and What happened if they left." }],
  },
  {
    id: "tasks", title: "Work through your Today list", on: "#/", needs: ["candidates:read"],
    words: [["task", "tasks", "to do", "todo", "today list", "reminders", "snooze", "due", "tugasan"], ["see", "view", "my", "check", "do", "find", "finish", "complete", "tick", "snooze", "a", "list", "mark"]], not: ["assign", "add", "create", "lead", "leads", "automation", "email", "set"],
    steps: [
      { at: { role: "button", name: "All *" }, maybe: true, say: "Today lists what needs you, best first: tasks, reminders, interviews, answers from clients." },
      { at: { role: "button", name: "Later*" }, maybe: true, say: "Later puts one off: this afternoon, tomorrow or next week." },
      { at: { role: "button", name: "Done*" }, maybe: true, say: "Done takes it off your list. Archive has it if you need it back." },
      { say: "To add one of your own, tell me: \"remind me to call Dana on Friday\"." }],
  },
  {
    id: "dashboard-order", title: "Arrange your Dashboard", on: "#/",
    words: [["dashboard", "widget", "widgets", "home page"], ["arrange", "customise", "customize", "move", "order", "rearrange", "change", "add", "personalise", "reorder", "set up"]],
    steps: [
      { at: { role: "button", name: "Move *" }, say: "Each block has a handle like this one. Drag it to put the block where you want it.", missing: "On a phone the blocks stay in one order. On a computer each has a handle to drag it by." },
      { say: "Reset order puts them all back. Only your own Dashboard changes." }],
  },
  {
    id: "change-appointment", title: "Move, change or cancel an appointment", on: "#/calendar", needs: ["calendars:use"],
    words: [["move", "drag", "change", "edit", "cancel", "delete", "reschedule", "remove"], ["appointment", "appointments", "calendar event", "event", "meeting", "invite"]], not: ["candidate", "interview"],
    steps: [
      { at: { role: "button", name: ["Week", "Month"] }, say: "Drag an appointment to another time to move it. In week and day, its edge makes it longer." },
      { say: "Press it once for Edit and Cancel appointment. Anyone invited is told, after you confirm." }],
  },
  {
    id: "online-meeting", title: "Add a Teams, Meet or Zoom link", on: "#/calendar", needs: ["calendars:use"],
    words: [["teams", "zoom", "google meet", "meet link", "online meeting", "video call", "meeting link", "video link"], ["link", "add", "make", "create", "set", "send", "meeting", "invite"]], not: ["my team", "invite someone", "record"],
    steps: [
      { at: { role: "button", name: "New appointment" }, press: true, say: "Start an appointment. For a candidate's interview, use Schedule interview on their page instead." },
      { at: { role: "box", name: "Title" }, say: "Give it a title and a time, then choose Teams, Google Meet or Zoom under Meeting. The link is made and goes in the invite." }],
  },
  {
    id: "dock", title: "Keep the calendar, mail or a CV beside your work", on: "#/calendar", needs: ["calendars:use"],
    words: [["dock", "beside", "side panel", "pin", "same time", "split screen"], ["calendar", "mail", "outlook", "cv", "page", "work", "screen", "dock"]], not: ["compare", "note"],
    steps: [
      { at: { role: "button", name: "Dock calendar" }, say: "Dock keeps the calendar at the side while you work on another page. Outlook Mail has the same button.", missing: "This screen is too narrow for two things side by side." },
      { say: "On a candidate, CV beside does it for their CV." }],
  },
  {
    id: "tabs", title: "Keep several records open", words: [["tab", "tabs", "several records", "many records"], ["open", "close", "keep", "several", "switch", "use"]], not: ["setting", "settings", "salary", "cv", "browser", "job ads"], on: "#/candidates",
    steps: [
      { at: { role: "record", name: "#/candidates/cand_" }, say: "Every candidate, job or company you open stays as a tab along the top, with what you were typing." },
      { say: "Go back and forth by pressing them, and close one with its cross. Close all, at the end, clears them." }],
  },
  {
    id: "remove-user", title: "Remove a user, or reset their sign-in", on: "#/team", needs: ["identity.team:manage"],
    words: [["remove", "deactivate", "delete", "reset", "left", "disable", "block"], ["user", "users", "teammate", "colleague", "colleague s", "staff", "recruiter", "team member", "someone s", "their password", "two step"]], not: ["candidate", "contact", "job", "my", "company", "client", "note", "permission", "folder"],
    steps: [
      { at: { role: "fold", name: "Actions for *" }, say: "Each person's three dots have Deactivate, which signs them out for good and keeps all their records.", missing: "You are the only one here so far." },
      { say: "Reset two-step is there too. For a forgotten password they press Forgot your password on the sign-in page." }],
  },
  {
    id: "user-role", title: "Change what someone may do", on: "#/team", needs: ["identity.team:manage"],
    words: [["role", "permission", "permissions", "access", "rights", "admin", "may do", "allowed to do"], ["user", "users", "teammate", "colleague", "someone", "someone s", "staff", "recruiter", "give", "team member", "make"]], not: ["candidate", "contact", "job", "salary", "see", "consent"],
    steps: [
      { at: { role: "list", name: "Role of *" }, say: "Their role decides what they see and do. Choose another here: it is saved at once.", missing: "You are the only one here so far. Invite someone first." },
      { say: "What each role may do is in Roles and access, in the menu at the side." }],
  },
];
