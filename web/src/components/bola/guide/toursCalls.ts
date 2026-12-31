// Bola's tutorials on calls and notes (1.268.0); tours.ts says how they are written.
import type { WrittenTour } from "./guideTypes";

/** A call by itself, whatever its kind. */
const CALL = ["call", "calls", "calling", "phone call", "phone calls"];
const OTHERS = ["contact", "contacts", "client", "clients", "company", "bd", "business development"]; // a contact's calls have a tutorial of their own
const EDIT = ["edit", "change", "correct", "fix", "update", "tukar"];
const NOTE = ["note", "notes", "nota", "comment", "remark", "call note", "call notes", "saved call", "a call"];

export const CALL_TOURS: readonly WrittenTour[] = [
  {
    id: "calls", title: "Make a call and log it", on: "candidate", needs: ["notes:create"],
    words: [CALL, ["make", "making", "do", "doing", "start", "log", "logging", "candidate", "candidates", "calon", "someone", "save", "saving", "call", "calls", "calling", "kinds"]],
    not: [...OTHERS, "screening", "template", "templates", "question", "questions", "delete", "remove", "sound", "microphone", "target", "targets", "report", "update call", "update calls", "reference", "internal", "many", "my calls", "reminder", "remind",
      "summary", "summarise", "summarize", "transcript", "transcribe", "record", "recording", "edit", "change", "note", "notes", "past", "see", "colleague", "brief", "briefs"],
    steps: [
      { at: { role: "link", name: "Screening call" }, say: "There are four kinds. The phone is a screening call, the full first talk, with their CV beside your notes." },
      { at: { role: "link", name: "Update call" }, say: "This is an update call, a quick catch-up. Their notice period and salary are filled in, to correct as you talk." },
      { at: { role: "link", name: "Internal interview" }, say: "This is an internal interview: your own interview of them, with the colleagues who joined." },
      { at: { role: "link", name: "Reference check" }, say: "And this is a reference check, with the questions for their referee." },
      { say: "On each page, type as you talk or press Record call, then Save. It is kept under Activity and counted in your numbers." }],
  },
  {
    id: "record-call", title: "Record a call and have the notes written", on: "candidate", needs: ["notes:create"],
    words: [["record", "recording", "transcribe", "transcript", "transcription", "rakam"], [...CALL, "conversation", "notes", "teams", "zoom"]], not: [...OTHERS, "reference", "internal", "delete", "see", "placement", "offer"],
    steps: [
      { at: { role: "link", name: "Screening call" }, press: true, into: "screening", say: "Open the call page first. An update call or a reference check records the same way." },
      { at: { role: "button", name: "Record call" }, say: "Press this when the call starts. It listens, and the words go into Call notes.", missing: "I can't see Record call here. Your role may not dictate, or the server has no speech reader." },
      { at: { role: "button", name: "How to share the call" }, maybe: true, say: "For Teams, Zoom or Meet, this shows what to share, so that both sides are heard." },
      { at: { role: "button", name: "Sort into the boxes" }, maybe: true, say: "Afterwards, this puts what was said into the right boxes." },
      { at: { role: "button", name: "Save the call" }, say: "Save the call ends the recording too, and keeps it all under Activity." }],
  },
  {
    id: "job-brief", title: "Choose the brief of a job", on: "job", needs: ["notes:read", "contacts:read"],
    words: [["brief", "briefs"]], not: ["ad", "ads", "cv", "email"],
    steps: [
      { at: { role: "tab", name: "Job brief" }, press: true, say: "Calls with this client that are tagged Job brief are under this tab." },
      { at: { role: "button", name: "Use for this job*" }, maybe: true, say: "Press the ones about this job. Possible candidates and the scores then go by what the client asked for." },
      { say: "To tag a call, open it on the contact's page and press Job brief: a business development call, an update call or a client meeting." }],
  },
  {
    id: "tag-brief", title: "Tag a call with a client as a job brief", on: "contact", needs: ["notes:create"],
    words: [["brief", "briefs"], ["tag", "tags", "tagged", "tagging", "mark", "call", "calls", "meeting", "meetings"]], not: ["ad", "ads", "cv", "email"],
    steps: [
      { at: { role: "tab", name: "Activity" }, press: true, say: "Calls and meetings with them are under Activity. Press the one in which they say what a job asks for." },
      { at: { role: "button", name: "Job brief" }, maybe: true, say: "This tags the call that is open. Press it again to take the tag off." },
      { say: "A new call has it too, on its own page. Then open the job: its Job brief tab lists the call, and Use for this job puts it to work." }],
  },
  {
    id: "call-summary", title: "Read the summary of a past call", on: "candidate", needs: ["notes:read"],
    words: [["summary", "summarise", "summarize", "salary details", "full call", "past", "previous", "last", "old", "read", "see", "view", "transcript"], CALL], not: ["cv", "contact", "contacts", "many", "my calls", "report", "record", "delete", "team", "target", "cvs", "interviews"],
    steps: [
      { at: { role: "tab", name: "Activity" }, press: true, say: "Every call and note is under Activity." },
      { at: { role: "button", name: "Calls" }, press: true, maybe: true, say: "Calls shows only the calls. Press one to read it." },
      { at: { role: "tab", name: "Summary" }, maybe: true, say: "Summary is what was noted, box by box." },
      { at: { role: "tab", name: "Salary details" }, maybe: true, say: "Salary details has the pay talked about, for those who may see it." },
      { say: "A recorded call has a third tab, Full call, with every word that was said." }],
  },
  {
    id: "edit-note", title: "Edit a note or a saved call", on: "candidate", needs: ["notes:read"],
    words: [EDIT, NOTE], not: ["delete", "cv", "add"],
    steps: [
      { at: { role: "tab", name: "Activity" }, press: true, say: "Notes and calls are under Activity. Press one in the list to read it." },
      { at: { role: "button", name: "Edit", near: ".shell-page" }, maybe: true, say: "The pencil changes it. A call opens in the boxes it was written in." },
      { say: "You can change your own; admins can change anyone's. Its date stays, and it says who edited it." }],
  },
  {
    id: "delete-note", title: "Delete a note or a call", on: "candidate", needs: ["notes:read"],
    words: [["delete", "remove", "padam", "erase"], [...NOTE, ...CALL]],
    steps: [
      { at: { role: "tab", name: "Activity" }, press: true, say: "Notes and calls are under Activity. Press one in the list to read it." },
      { at: { role: "button", name: "Delete note" }, maybe: true, say: "This deletes the note that is open. You are asked first." },
      { say: "If you see no bin there, your role may not delete that one: ask an admin." }],
  },
  {
    id: "find-note", title: "Find an old note", on: "candidate", needs: ["notes:read"],
    words: [["find", "search", "see", "view", "read", "look", "check", "history", "cari"], ["note", "notes", "nota", "history", "activity", "timeline", "what happened", "changed"]], not: ["cv", "my activity", "team activity", "target", "company's", "audit", "candidate list"],
    steps: [
      { at: { role: "tab", name: "Activity" }, press: true, say: "Everything that happened with them is under Activity: calls, notes, emails and changes." },
      { at: { role: "button", name: "Notes" }, maybe: true, say: "These show one kind only: calls, notes or changes." },
      { at: { role: "box", name: "Search notes" }, maybe: true, say: "And this finds a word in any of them." },
      { say: "Jobs, companies and contacts have the same list." }],
  },
  {
    id: "sensitive-note", title: "Keep a note private", on: "candidate", needs: ["notes:create"],
    words: [["private", "sensitive", "confidential", "hide", "secret", "sulit"], ["note", "notes", "nota", "comment", "remark"]],
    steps: [
      { at: { role: "tab", name: "Activity" }, press: true, say: "Notes are written under Activity." },
      { at: { role: "tick", name: "Sensitive" }, say: "Tick Sensitive before you add it: only roles that see salaries can read it.", missing: "Your role may not write sensitive notes. Ask your admin." }],
  },
  {
    id: "speak-note", title: "Speak a note instead of typing", on: "candidate", needs: ["notes:create"],
    words: [["speak", "dictate", "dictation", "voice", "talk", "say", "microphone"], ["note", "notes", "nota"]],
    steps: [
      { at: { role: "tab", name: "Activity" }, press: true, say: "Notes are written under Activity." },
      { at: { role: "button", name: "Speak the note" }, say: "Press the microphone and talk. Your words are typed for you, in English or Malay.", missing: "I can't see the microphone here. Your role may not dictate." },
      { at: { role: "button", name: "Add note" }, say: "Read it over, then press Add note." }],
  },
];
