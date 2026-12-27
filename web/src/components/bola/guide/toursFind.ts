// Bola's tutorials on finding, bringing in and counting (1.267.0); tours.ts says how they are written.
import type { WrittenTour } from "./guideTypes";

export const FIND_TOURS: readonly WrittenTour[] = [
  {
    id: "search", title: "Search in HyPlug", needs: ["candidates:read"],
    words: [["search", "searching", "look for", "find", "cari"], ["search", "candidate", "candidates", "someone", "people", "person", "anything", "hyplug", "ats", "calon", "name", "everything"]], not: ["boolean", "setting", "settings", "hr", "job leads", "leads", "duplicate", "duplicates", "saved", "email address", "email", "phone"],
    steps: [
      { at: { role: "list", name: "Search everything", near: ".topbar" }, say: "This box searches everything: a name, a company, a job, an email or a phone. Ctrl and K brings you here from any page." },
      { way: "#/candidates", say: "To find people by skill, go to Candidates." },
      { at: { role: "box", name: ["Search candidates", "Search candidates by meaning"] }, say: "Type skills or a job title here. AND, OR, NOT and \"exact words\" work." },
      { at: { role: "button", name: ["Meaning", "≈ Meaning"] }, maybe: true, say: "Meaning finds people by the work they did, even in other words." },
      { at: { role: "button", name: "Filters" }, say: "And Filters narrows it down: location, notice period, salary and more." }],
  },
  {
    id: "source", title: "Source candidates, three ways", needs: ["candidates:read"],
    words: [["source", "boolean", "boolean search", "search string", "sourcing", "sourced", "headhunt", "headhunting", "ways of searching", "ways to search"]], not: ["linkedin", "filter", "filters", "lead", "leads", "hr", "report", "reports", "tag", "ad", "ads", "contacts"],
    steps: [
      { way: "#/candidates", say: "Sourcing starts here, on Candidates. There are three ways: Boolean, meaning and AI." },
      { at: { role: "box", name: ["Search candidates", "Search candidates by meaning"] }, say: "One, Boolean: AND, OR and NOT in capitals, like SAP AND (BW OR BPC) NOT intern. The bar turns blue. Best when a skill is a must." },
      { at: { role: "button", name: ["Meaning", "≈ Meaning"] }, maybe: true, say: "Two, meaning: press this, then describe the person, like \"ran payroll for a factory\". It finds who did that work, even in other words." },
      { at: { role: "fold", name: "AI search and more" }, press: true, maybe: true, say: "The third is under these three dots." },
      { at: { role: "link", name: ["✦ AI", "✦ AI search"] }, maybe: true, say: "Three, AI: press this and paste the client's JD. The AI scores your own candidates for it, with the reasons and the gaps." }],
  },
  {
    id: "filters", title: "Filter the candidates", on: "#/candidates", needs: ["candidates:read"],
    words: [["filter", "filters", "filtering", "narrow", "tapis"]], not: ["job", "jobs", "company", "companies", "contact", "contacts", "lead", "leads", "placement"],
    steps: [
      { at: { role: "button", name: "Filters" }, press: true, say: "Filters opens under the search box." },
      { at: { role: "box", name: "Location" }, say: "Choose what you need: where they live, notice period, salary, skills and more." },
      { at: { role: "button", name: "Search", near: ".shell-page form" }, say: "Then press Search. Clear all takes the filters off again." }],
  },
  {
    id: "ai-search", title: "Let the AI find candidates for a JD", on: "#/candidates", needs: ["matching:create"],
    words: [["ai", "jd", "job description", "ai search"], ["search", "find", "match", "rank", "candidate", "candidates", "calon"]], not: ["add", "upload", "key", "provider", "set up", "switch", "turn", "off", "usage", "cost", "leads", "write", "ad"],
    steps: [
      { at: { role: "fold", name: "AI search and more" }, press: true, maybe: true, say: "It is under these three dots." },
      { at: { role: "link", name: ["✦ AI", "✦ AI search"] }, press: true, opens: "#/candidates/ai-search", say: "AI search reads the client's JD, and ranks your own candidates for it." },
      { at: { role: "box", name: "Job description*" }, say: "Paste the JD here, or drop the file above. Names and salaries are never sent to the AI." },
      { at: { role: "button", name: "Find candidates" }, say: "Then press this. Each person gets a score, with the reasons and the gaps." }],
  },
  {
    id: "possible", title: "Find candidates for a job", on: "job", needs: ["matching:read", "candidates:read", "documents:read", "pipeline:read"],
    words: [["find", "search", "suggest", "match", "matching", "look for", "possible", "suitable", "cari"], ["candidate", "candidates", "people", "someone", "calon"], ["job", "jobs", "role", "vacancy", "kerja"]], not: ["jd", "ai", "remove", "move"],
    steps: [{ at: { role: "fold", name: "Possible candidates" }, say: "Possible candidates lists people you already have whose work fits this job, best first. Open it, and add the ones you like." }],
  },
  {
    id: "import-sheet", title: "Import from a spreadsheet", on: "#/import", needs: ["candidates:create"],
    words: [["import", "upload", "add", "bring in", "bulk"], ["spreadsheet", "excel", "csv", "xlsx", "sheet"]], not: ["export", "job", "jobs", "table"],
    steps: [
      { at: { role: "list", name: "What*" }, say: "Choose what the sheet holds: candidates, companies or contacts." },
      { at: { role: "box", name: "Spreadsheet file" }, say: "Then pick your CSV or Excel file. You check the columns before anything is brought in." }],
  },
  {
    id: "linkedin", title: "Add a candidate from LinkedIn", on: "#/import", needs: ["intake:create"],
    words: [["linkedin"], ["add", "import", "save", "profile", "get", "bring in", "candidate", "candidates", "source"]],
    not: ["ad", "ads", "job", "jobs", "company", "hr", "lead", "leads", "companion", "extension", "message", "connect", "connection", "note", "contact"],
    steps: [
      { at: { role: "box", name: "LinkedIn profile link" }, say: "Paste the link of their LinkedIn page here." },
      { at: { role: "button", name: "Get PDF" }, say: "Get PDF reads it into HyPlug. It needs the LinkedIn companion, which also adds the profile you are looking at in one click." }],
  },
  {
    id: "my-activity", title: "See your calls, CVs sent and interviews", on: "#/", needs: ["reports:read"],
    words: [["my activity", "team activity", "my calls", "my numbers", "my performance", "team performance", "how many calls", "cvs sent", "kpi", "kpis", "against target", "calls cvs sent"]], not: ["set"],
    steps: [
      { at: { role: "button", name: "Month" }, say: "Your activity counts your calls, CVs sent, interviews and placements. Choose Week, Month or days of your own.",
        missing: "Your activity is not on your Dashboard. More, then Reports, has it too." },
      { at: { role: "button", name: "Candidate calls*" }, maybe: true, say: "Press a number to see what is behind it." }],
  },
  {
    id: "export-reports", title: "Export the reports", on: "#/reports", needs: ["reports:read"],
    words: [["export", "download", "print", "excel", "csv", "eksport"], ["report", "reports", "laporan"]],
    steps: [{ at: { role: "fold", name: "Export reports" }, say: "Export makes an Excel or CSV file of the reports, for the dates chosen on the page." }],
  },
  {
    id: "leads-today", title: "Follow up your leads", on: "#/leads", needs: ["leads:read"],
    words: [["follow up", "follow ups", "following up", "today", "morning", "fresh", "chase"], ["lead", "leads"]],
    steps: [{ at: { role: "tab", name: "Today" }, say: "Today shows the freshest leads first, and the follow-ups that are due, each with a note drafted for you." }],
  },
  {
    id: "bell", title: "See your notifications", words: [["notification", "notifications", "bell"], ["see", "check", "open", "read", "view", "find", "where", "use"]], not: ["turn off", "stop", "email", "choose", "setting", "settings"],
    steps: [
      { at: { role: "fold", name: "Notifications*", near: ".topbar" }, say: "The bell lists what needs you: new applicants, tasks due, interviews, and teammates who tagged you." },
      { say: "Which ones you get is your choice: Settings, Your account, Notifications." }],
  },
  {
    id: "whats-new", title: "See what's new in HyPlug", words: [["what's new", "whats new", "new features", "latest update", "release notes", "which version"]],
    steps: [{ at: { role: "button", name: "What's new" }, say: "What's new, under the version, lists what every update brought." }],
  },
  {
    id: "bola", title: "Talk to Bola, move it or switch it off", needs: ["assistant:use"],
    words: [["talk to bola", "ask bola", "use bola", "chat with bola", "open bola", "move bola", "hide bola", "turn off bola", "switch off bola", "remove bola", "teach bola", "correct bola", "bola read", "bola read aloud", "bola talk", "bola quiet"]],
    not: ["benefits", "terms", "cv", "candidate", "candidates", "job", "jobs", "reminder", "email"],
    steps: [
      { say: "Double-click me to open the chat, or double-tap on a phone. The microphone by the box takes your voice, and Escape makes me a ball again." },
      { say: "Drag me anywhere on the page, or throw me. The loudspeaker in the chat reads my answers aloud, or stops it." },
      { say: "A thumbs down under an answer lets you write what I should have said, and I learn from it." },
      { say: "I show only for roles that may use the AI assistant: the owner chooses that in Settings, Roles and access." }],
  },
];
