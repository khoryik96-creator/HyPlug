// Help on reading CVs beside the list of candidates (1.285.0), a section of
// "Search for candidates" (topicsRecruiting.ts).
import type { HelpSection } from "./help";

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
