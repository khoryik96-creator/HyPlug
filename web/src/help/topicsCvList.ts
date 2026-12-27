// Help on the list of candidates: its table (1.287.0) and the CVs beside it
// (1.285.0), sections of "Search for candidates" (topicsRecruiting.ts).
import type { HelpSection } from "./help";

export const TABLE_HELP: HelpSection = {
  heading: "The table: what each row tells you",
  points: [
    "Under each name is their job and company. Then come their status (press it to change it), when they can start, what they earn and what they want with the difference between the two, where they live with their work pass, and the last contact.",
    "Last contact is the newest call, meeting, WhatsApp, email or note with them that you may see. More than 60 days ago is in amber, and \"Not yet\" means nobody has.",
    "At the end of each row: the phone rings them or opens the page to write a call down, then WhatsApp, email, and their CV beside the list.",
    "Click anywhere on a row to choose them: their initials turn into a tick. Shift+click takes everyone in between. The bar at the foot then emails each, or puts them in a folder or on a job.",
    "Above the table are views, such as Looking out and Free within a month, each with how many it finds; Save a view keeps your own. At the row's end are Possible duplicates, AI search (with the AI set up), and small icons for your folders, Columns (what is shown, and in which order) and Export.",
  ],
};

export const CV_LIST_HELP: HelpSection = {
  heading: "Table or CVs: read each CV beside the list",
  needs: ["documents:read"],
  points: [
    "On Candidates, Table and CVs are two looks at the same people. CVs opens each one's CV beside the list, as it looks, with the words you searched for marked on it. Press a name, or go on with Previous and Next or the arrow keys. HyPlug remembers the look you chose on this computer.",
    "In this look, words typed in the search box are looked for in the CVs too, not only in names and job titles. AND, OR, NOT, Meaning and Filters work as over the table.",
    "Their CV and Formatted, above the CV, switch between their own CV and the formatted one, and the next person opens on the same side. No formatted CV yet: make it there. The same bar zooms, shows the CV's text, downloads it and opens it in a window of its own.",
    "On the right are Details (pay, when they can start, where they live, last contact), Notes, Activity and Jobs (every job they are on, and the stage). Write a note at the foot and press Save: one you have not saved yet stays with that person. The Details button above the CV hides this side, for a wider CV.",
    "The circle beside a name chooses them. The bar at the foot then emails each, puts them on a job or in a folder, or formats their CVs. AI search, Possible duplicates and Export are under the three dots; folders are made and shared over the table.",
  ],
};
