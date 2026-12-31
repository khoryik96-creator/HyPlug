// Bola's tutorials on jobs, clients, the calendar and the rest (1.266.0); tours.ts says how they are written.
import type { WrittenTour } from "./guideTypes";

export const WORK_TOURS: readonly WrittenTour[] = [
  {
    id: "email-new", title: "Write an email in Outlook Mail", on: "#/outlook", needs: ["emails:send"],
    words: [["email", "mail", "emel", "outlook", "message"], ["send", "write", "compose", "new", "client", "outlook"]], not: ["reply", "forward", "schedule", "later", "attach", "attachment", "mass", "bulk", "sync", "calendar", "cv", "profile", "shortlist", "signature", "template", "templates", "connect", "candidate", "calon", "whatsapp", "linkedin"],
    steps: [
      { at: { role: "button", name: "New mail" }, maybe: true, say: "New mail starts an email. Pick a message first to reply to it instead." },
      { at: { role: "link", name: "Email connection", near: ".shell-page main" }, maybe: true, say: "Your mailbox is not connected yet. Connect it here first." },
      { at: { role: "button", name: "Enable sync" }, maybe: true, say: "Your mail is not in HyPlug yet. Enable sync brings it in, and New mail shows then." },
      { say: "To email a candidate, open them and press the envelope: the email is then kept with their record." }],
  },
  {
    id: "email-reply", title: "Reply to an email", on: "#/outlook", needs: ["emails:send"],
    words: [["reply", "replying", "answer", "respond", "forward", "balas"], ["email", "emails", "mail", "mails", "emel", "message", "client", "outlook"]], not: ["whatsapp", "linkedin", "template", "lead", "ad"],
    steps: [
      { say: "Pick the email in the list first. It opens beside the list, with its buttons on top." },
      { at: { role: "button", name: "Reply" }, maybe: true, say: "Reply answers the one who wrote. Beside it are Reply all and Forward." },
      { say: "Replying from a candidate's page works too: their emails are under Activity, and your answer is kept there." }],
  },
  {
    id: "email-later", title: "Send an email later, or attach a file", on: "#/outlook", needs: ["emails:send"],
    words: [["schedule", "later", "tomorrow", "attach", "attachment", "attachments", "timed"], ["email", "emails", "mail", "emel"]], not: ["cv", "calendar", "interview", "template", "signature", "logo"],
    steps: [
      { at: { role: "button", name: "New mail" }, press: true, maybe: true, say: "Start with New mail, and write it as usual." },
      { at: { role: "button", name: "Attach *" }, maybe: true, say: "Files are attached here." },
      { at: { role: "box", name: "Send at *" }, maybe: true, say: "Pick a day and time here, and it goes out by itself then." },
      { say: "Once the draft is saved, files and a time to send it are at the bottom of it. Emails waiting to go are under Scheduled." }],
  },
  {
    id: "email-template", title: "Save an email template", on: "#/email-templates", needs: ["emails.templates:create"],
    words: [["add", "create", "make", "new", "save", "keep", "change", "edit", "update", "delete", "remove", "share", "own", "personal"], ["email", "emails", "mail", "emel"], ["template", "templates"]],
    not: ["whatsapp", "cv", "benefit", "benefits", "terms", "invoice", "stage", "stages", "field", "fields"],
    steps: [
      { at: { role: "button", name: "Add template" }, maybe: true, say: "Add one here: a name, a subject and the message. Insert field puts in things such as their first name." },
      { say: "Your own templates are seen by you alone. Company templates are everyone's, and those who may change them pick who sees each one." },
      { say: "While you write an email, the plus beside Template keeps what you wrote as your own template. The pencil here changes one, and the bin deletes it." }],
  },
  {
    id: "add-to-job", title: "Put a candidate on a job", on: "job", needs: ["pipeline:update"],
    words: [["add", "put", "shortlist", "submit", "attach", "assign", "tag", "tambah"], ["candidate", "candidates", "someone", "calon", "person"], ["job", "jobs", "pipeline", "role", "vacancy", "kerja"]], not: ["client", "reject"],
    steps: [
      { at: { role: "box", name: "Add a candidate" }, say: "Type their name here and pick them: they start at the first stage." },
      { at: { role: "fold", name: "Possible candidates" }, maybe: true, say: "Possible candidates lists people you already know who could fit." }],
  },
  {
    id: "reject-candidate", title: "Reject a candidate on a job", on: "job", needs: ["pipeline:update"],
    words: [["reject", "rejecting", "rejected", "turn down", "tolak"], ["candidate", "candidates", "someone", "them", "person", "calon", "job", "pipeline", "one press", "quickly", "button"]],
    not: ["undo", "bring back", "reopen", "restore", "back", "mistake", "why", "reason", "email", "claim", "claims", "expense", "leave", "client", "many", "several", "bulk", "multiple", "cv", "stage"],
    steps: [
      { at: { role: "button", name: "Steps" }, say: "Steps shows one stage at a time, with everyone in it. If you see columns instead, press it.", missing: "I can't see the pipeline here. Your role may not have it." },
      { at: { role: "button", name: "Rejected" }, say: "Press Rejected beside them. No reason is asked, and Undo then shows above the list in case it was the wrong person.", missing: "Rejected is beside each person on the job. Nobody is on this one yet." },
      { at: { role: "list", name: "Move *" }, maybe: true, say: "To keep a reason with it, choose Rejected here instead." }],
  },
  {
    id: "move-candidate", title: "Move a candidate to another stage", on: "job", needs: ["pipeline:update"],
    words: [["move", "reject", "rejecting", "withdraw", "progress", "pindah", "take off", "take out", "remove", "stage", "from the job", "from a job"], ["stage", "stages", "pipeline", "someone", "candidate", "candidates", "calon"]], not: ["edit", "cv", "file", "interview", "bin", "delete", "folder", "duplicate", "tag", "skill", "photo", "note", "rename", "template", "setting", "settings", "add a stage", "new stage", "add a pipeline stage", "new pipeline stage", "create a stage", "create a pipeline stage", "categories"],
    steps: [
      { at: { role: "button", name: "Steps" }, say: "Steps shows one stage at a time, with everyone in it. If you see columns instead, press it.", missing: "I can't see the pipeline here. Your role may not have it." },
      { at: { role: "list", name: "Move *" }, maybe: true, say: "Choose their stage here. Rejected, Withdrawn and Take off this job are at its end. A reason is optional." },
      { at: { role: "button", name: "Board" }, say: "Board shows every stage side by side, and you drag a card to another one. With nobody on the job yet, add a candidate first." }],
  },
  {
    id: "add-job", title: "Add a job", on: "#/jobs", needs: ["jobs:create"],
    words: [["add", "create", "new", "post", "open", "make", "upload", "tambah"], ["job", "jobs", "vacancy", "job order", "job description", "requisition", "role", "jd", "kerja", "jawatan"]], not: ["candidate", "candidates", "linkedin", "jobstreet", "careers", "ad", "ads", "advert", "lead", "folder", "user", "access", "closed", "existing", "contact", "note", "stage", "stages", "brief"],
    steps: [
      { at: { role: "button", name: "Add job" }, press: true, say: "Add job opens the form. You can also drop the client's JD on this page, and I read it for you." },
      { at: { role: "box", name: ["Job title *", "Job title"] }, say: "The job title and the company are all it needs. The rest can wait." },
      { at: { role: "button", name: "Add job", near: ".shell-page form" }, say: "Press Add job when it is right." }],
  },
  {
    id: "job-ad", title: "Write a job ad", on: "job", needs: ["jobs:update"],
    words: [["ad", "ads", "advert", "advertise", "advertisement", "careers page", "linkedin", "jobstreet"], ["job", "write", "make", "create", "post", "new", "add", "publish"]], not: ["lead", "leads", "find", "every day", "come in", "message", "companion", "profile", "candidate", "cv"],
    steps: [
      { at: { role: "tab", name: "Job ads" }, press: true, say: "The ads of a job are under Job ads." },
      { at: { role: "button", name: "New ad" }, maybe: true, say: "New ad writes one. The AI makes a blind version of it, which goes on your careers page by itself." },
      { at: { role: "button", name: ["Publish", "Publish again", "On your careers page", "Now on your careers page"] }, maybe: true,
        say: "Here you choose what candidates see, the blind ad or the original one, or take it down." }],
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
    words: [["add", "create", "new", "tambah"], ["contact", "contacts", "hiring manager", "hr person"]], not: ["note", "job", "folder", "role", "roles", "phone", "number", "inactive", "existing", "status", "left"],
    steps: [
      { at: { role: "button", name: "Add contact" }, press: true, say: "Add contact opens the form." },
      { at: { role: "box", name: "First name" }, say: "Their name and company are all it needs. A phone number makes WhatsApp work too." },
      { at: { role: "button", name: "Add contact", near: ".shell-page form" }, say: "Then press Add contact." }],
  },
  {
    id: "appointment", title: "Open the calendar and add an appointment", on: "#/calendar", needs: ["calendars:use"],
    words: [["calendar", "kalendar", "appointment", "appointments", "meeting", "event", "book"], ["open", "add", "create", "new", "make", "book", "use", "schedule", "set", "calendar", "go", "tambah"]], not: ["booking hours", "feed", "subscribe", "connect", "bookings", "booking link", "booking links", "sync", "interview", "pick a time", "book a time", "book time", "slot", "with me"],
    steps: [
      { at: { role: "button", name: ["Month", "Week"] }, maybe: true, say: "See it by month, week or day here." },
      { at: { role: "button", name: "New appointment" }, press: true, say: "New appointment adds one. Pressing a time in the calendar does too." },
      { at: { role: "box", name: "Title" }, say: "Give it a title, then who comes, the day and the time. Teams, Meet or Zoom adds a link by itself." },
      { at: { role: "button", name: ["Save", "Send"], near: "[role='dialog']" }, say: "Then press this. With people invited, it sends them the invite." }],
  },
  {
    id: "find-ads", title: "Find companies that are hiring", on: "#/leads", needs: ["leads:read"],
    words: [["lead", "leads", "hiring companies", "are hiring", "who is hiring", "new ads", "job leads"], ["find", "get", "new", "search", "use", "work", "leads"]], not: ["folder", "status", "mark", "turn", "convert", "delete", "who to call"],
    steps: [
      { at: { role: "button", name: "Find new ads*" }, maybe: true, say: "Find new ads reads LinkedIn and JobStreet for companies hiring now." },
      { at: { role: "button", name: "+ Save a lead" }, maybe: true, say: "Or save one you found yourself." }],
  },
  {
    id: "edit-company", title: "Edit a company", on: "company", needs: ["companies:update"],
    words: [["edit", "change", "update", "correct", "fix", "tukar"], ["company", "companies", "client", "syarikat", "company details"]], not: ["candidate", "candidate s", "current company", "employer", "contact", "benefit", "benefits", "category", "categories", "template", "status", "owner", "owns", "my", "our", "email", "job", "terms"],
    steps: [
      { at: { role: "button", name: "Edit company" }, press: true, say: "Edit company opens its details." },
      { at: { role: "button", name: "Save", near: ".shell-page form" }, say: "Change what you need, then press Save." }],
  },
  {
    id: "company-category", title: "Mark a company as a signed client", on: "company", needs: ["companies.category:update"],
    words: [["signed", "prospect", "prospective", "vip", "category", "status"], ["company", "companies", "client", "clients"]], not: ["candidate", "contact", "job", "template", "categories", "add a category", "new category", "column", "columns", "sort"],
    steps: [{ at: { role: "button", name: "Signed client" }, say: "Press what they are to you: Signed client, Prospective client and so on. In the Companies list you can pick it on their row, too." }],
  },
  {
    id: "benefits", title: "Fill in a client's benefits", on: "company", needs: ["companies:update"],
    words: [["benefit", "benefits", "leave", "medical"], ["company", "client", "add", "fill", "edit", "change", "update", "enter", "put", "upload", "drop", "attach", "file", "document", "brochure", "read", "import", "record"]], not: ["template", "candidate", "salary"],
    steps: [
      { at: { role: "tab", name: "Terms & benefits" }, press: true, say: "A client's benefits are under Terms & benefits. You can give them a file, give it to me, or type." },
      { at: { role: "box", name: "Drop a benefits document here*" }, maybe: true, say: "One: drop their file in this box, or press it to choose one. PDF, Word or a picture. I read it, and the form opens filled in." },
      { say: "Two: from any page, drop the file on me, or paste the benefits into my chat. I ask which company they are for, then read them in." },
      { at: { role: "button", name: ["Fill in", "Edit"], near: ".benefits" }, say: "Three: type them in yourself here. Whichever way, check each one: nothing is saved until you press Save. After that, just ask me what they give." }],
  },
  {
    id: "find-hr", title: "Find the HR people of a company", on: "company", needs: ["companies:read", "companion:use"],
    words: [["hr", "hiring manager", "decision maker"], ["find", "search", "get", "look for", "contact", "contacts", "who"]], not: ["add", "create"],
    steps: [{ at: { role: "tab", name: "Find HR" }, press: true, say: "Find HR looks for this company's HR people on LinkedIn." },
      { say: "Start it here, with the LinkedIn companion on. The people it finds can be saved as contacts." }],
  },
  {
    id: "edit-contact", title: "Edit a contact", on: "contact", needs: ["contacts:update"],
    words: [["edit", "change", "update", "correct", "fix", "tukar", "inactive", "phone", "number"], ["contact", "contacts", "hiring manager"]], not: ["candidate", "column", "columns", "roles", "my", "owner", "owns"],
    steps: [
      { at: { role: "button", name: "Edit contact" }, press: true, say: "Edit contact opens their details." },
      { at: { role: "box", name: ["First name *", "First name"] }, say: "Change what you need: name, job title, email, phones, role." },
      { at: { role: "button", name: "Save", near: ".shell-page form" }, say: "Then press Save." }],
  },
  {
    id: "contact-call", title: "Log a call with a contact", on: "contact", needs: ["notes:create"],
    words: [["bd call", "bd calls", "business development call", "client call", "client calls", "client meeting", "client meetings", "call", "calls", "meeting", "meetings"], ["contact", "contacts", "client", "clients", "bd", "hr", "business development"]], not: ["candidate", "template", "target", "calendar", "report", "lead", "leads", "edit", "delete", "summary", "brief"],
    steps: [
      { at: { role: "link", name: "Business development call" }, say: "A first call with them: the questions to ask are on the page." },
      { at: { role: "link", name: "Update call" }, say: "A catch-up call." },
      { at: { role: "link", name: "Client meeting" }, say: "Or a meeting. Each is kept under their Activity." },
      { say: "When they tell you what a job asks for, press Job brief on that page: the job can then use what they said." }],
  },
  {
    id: "edit-job", title: "Edit a job", on: "job", needs: ["jobs:update"],
    words: [["edit", "change", "update", "correct", "fix", "tukar"], ["job", "jobs", "job details", "job order", "role", "vacancy", "jd", "kerja"]], not: ["candidate", "status", "stage", "stages", "ad", "ads", "lead", "permission", "permissions", "contact", "access", "my", "title of", "owner", "owns", "brief"],
    steps: [
      { at: { role: "button", name: "Edit job" }, press: true, say: "Edit job opens its details." },
      { at: { role: "button", name: "Save", near: ".shell-page form" }, say: "Change what you need, then press Save." }],
  },
  {
    id: "job-status", title: "Close a job, or put it on hold", on: "job", needs: ["jobs:update"],
    words: [["close", "closed", "hold", "reopen", "status", "cancel", "tutup", "delete", "remove", "archive"], ["job", "jobs", "vacancy", "job order", "role", "kerja"]], not: ["candidate", "candidates", "someone", "calon", "from", "lead", "leads", "ad", "ads", "contact", "description", "jd", "folder", "brief"],
    steps: [{ at: { role: "list", name: "Job status" }, say: "Choose its status here: on hold, filled or closed. A job is closed, never deleted: it leaves the open ones, and can be opened again." }],
  },
  {
    id: "invoice", title: "Send an invoice", on: "#/placements", needs: ["placements:read"],
    words: [["invoice", "invoices", "bill"], ["send", "create", "make", "add", "issue", "new", "client", "download"]], not: ["template", "number", "sst", "bank", "logo", "setting", "settings", "details"],
    steps: [{ at: { role: "box", name: "Search placements" }, say: "An invoice goes out by itself on the start date. To send it sooner, find the placement here and press Invoice, then Send invoice now." }],
  },
  {
    id: "claim", title: "Send in a claim", on: "#/claims", needs: ["claims:create"],
    words: [["claim", "claims", "expense", "expenses", "receipt", "receipts", "tuntutan"]], not: ["storage", "approve", "approval", "approvals", "reject", "setting", "settings"],
    steps: [{ at: { role: "box", name: "Drop receipts here" }, say: "Drop your receipts here, or press to pick them. Each becomes a draft claim with its date and total read in; check it, then submit." }],
  },
  {
    id: "invite", title: "Invite someone to your team", on: "#/team", needs: ["identity.team:manage"],
    words: [["invite", "add", "new", "create", "jemput"], ["user", "users", "team member", "colleague", "teammate", "recruiter", "staff", "to the team", "to my team", "someone to"]], not: ["candidate", "contact", "job", "folder", "note", "client", "company"],
    steps: [
      { at: { role: "box", name: "Email", near: ".settings-body form" }, say: "Their work email and name go here." },
      { at: { role: "list", name: "Role", near: ".settings-body form" }, say: "Their role decides what they can see and do." },
      { at: { role: "button", name: "Invite" }, say: "Then press Invite. They get an email to choose a password." }],
  },
  {
    id: "bola-look", title: "Change how Bola looks", on: "#/settings/bola", needs: ["assistant:use"],
    words: [["change", "choose", "pick", "switch", "set", "customise", "customize", "different", "another", "new", "edit", "select", "make", "tukar"], ["bola", "bola's", "ball", "orb", "your"],
      ["look", "looks", "look like", "colour", "colours", "color", "colors", "design", "designs", "style", "theme", "appearance", "trail", "skin", "aurora", "northern lights", "silk light", "liquid colour", "pearl"]],
    not: ["cv", "cvs", "candidate", "candidates", "template", "templates", "job", "company", "client", "email", "contact"],
    steps: [{ at: { role: "tick", name: "Northern lights" }, say: "These are my looks. Press the ball you like and its trail comes with it. It is saved at once, for you alone." }],
  },
  {
    id: "bola-size", title: "Change Bola's size", on: "#/settings/bola", needs: ["assistant:use"],
    words: [["change", "choose", "pick", "set", "adjust", "make", "increase", "enlarge", "reduce", "shrink", "edit", "tukar"], ["bola", "bola's", "ball", "orb", "yourself"],
      ["size", "large", "larger", "big", "bigger", "small", "smaller", "besar", "kecil"]],
    not: ["cv", "cvs", "candidate", "candidates", "template", "templates", "job", "company", "client", "email", "contact", "text", "font", "file", "photo", "logo", "column", "columns", "chat", "team"],
    steps: [{ at: { role: "box", name: "Bola's size" }, say: "Slide this and watch me in the top bar. The size is saved when you let go, for you alone." }],
  },
  {
    id: "sign-out", title: "Sign out", words: [["sign out", "log out", "logout", "signout", "log keluar"]],
    steps: [
      { at: { role: "button", name: "Menu", near: ".topbar-tools" }, press: true, maybe: "phone", say: "On a phone, it is in this menu." },
      { at: { role: "fold", name: "Your account", near: ".profile-menu" }, press: true, say: "Your name opens your own menu." },
      { at: { role: "button", name: "Sign out", near: ".profile-menu" }, say: "Sign out is at the end of it." }],
  },
  {
    id: "email-contact", title: "Email a contact", on: "contact", needs: ["emails:send"],
    words: [["email", "mail", "emel", "write to"], ["contact", "contacts", "hiring manager"]], not: ["signature", "template", "templates", "connect", "cv", "profile", "shortlist", "add", "change", "edit", "update", "verify", "check"],
    steps: [{ at: { role: "button", name: "Email" }, say: "The envelope writes to them, with your templates. What you send is kept on their page.", missing: "I can't see the envelope here. The contact needs an email address first." }],
  },
  {
    id: "terms", title: "Add a client's fee and terms", on: "company", needs: ["companies:update"],
    words: [["fee", "fees", "fee percentage", "terms", "terms of business", "tob", "agreement", "contract", "rate card", "guarantee"], ["company", "client", "clients", "add", "set", "change", "enter", "upload", "drop", "attach", "edit", "update", "fill", "put", "read", "import", "document", "file"]], not: ["benefit", "benefits", "placement", "job", "candidate", "invoice", "template"],
    steps: [
      { at: { role: "tab", name: "Terms & benefits" }, press: true, say: "What you agreed with the client is under Terms & benefits. Drop the signed terms in their box, give them to me, or type them in." },
      { at: { role: "box", name: "Drop the signed terms here" }, maybe: true, say: "One: drop the signed terms in this box, or press it to choose the file. I read the fee, guarantee and payment days, and the form opens filled in. The file is kept." },
      { say: "Two: from any page, drop the file on me, or paste the terms into my chat. I ask which company they are for, then read them in." },
      { at: { role: "button", name: ["Add terms", "Edit"] }, maybe: true, say: "Three: type them in yourself here. Nothing is saved until you press Save terms, and a placement's fee then starts from them. After that, just ask me what rate we signed." }],
  },
  {
    id: "job-stages", title: "Change the stages of a job", on: "job", needs: ["jobs:update"],
    words: [["stage", "stages"], ["add", "change", "edit", "rename", "customise", "customize", "set", "different"], ["job", "job's", "one job", "this job"]], not: ["candidate", "candidates", "someone", "calon", "all jobs", "every job"],
    steps: [{ at: { role: "button", name: "Stages: *" }, say: "Stages shows the steps this job goes through. Open it to choose another set, or to make some for this job alone." }],
  },
  {
    id: "approve-claims", title: "Approve a claim", on: "#/claims", needs: ["claims:approve"],
    words: [["approve", "approval", "approvals", "pay", "reject", "lulus"], ["claim", "claims", "expense", "expenses", "tuntutan"]],
    steps: [{ at: { role: "tab", name: "Approvals" }, say: "Claims waiting for you are under Approvals. Approve them there, or reject one with a reason." }],
  },
];
