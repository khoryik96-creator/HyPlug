// Help on the calls with a candidate: what is beside the notes (the CV, and a
// job's description since 1.255.0), and a reference check from a file; two
// sections of "A candidate's page and CVs" (topicsRecruiting.ts).
import type { HelpSection } from "./help";
import { REFERENCE_FILE_HELP } from "./topicsReferenceFile";

export const CALL_HELP: HelpSection[] = [
  {
    heading: "A job description beside a call",
    needs: ["jobs:read"],
    points: [
      "A Screening call, an Update call and an Internal interview have two tabs on the left: CV, and Job description, to read what the client asks for while you talk.",
      "The jobs the candidate is on come first, the latest open one chosen for you. For any other job, type its title or company in the search beside it: open jobs first, then closed ones. Your choice is kept for this candidate until you close the browser tab, after a reload too.",
      "It shows the job's description file (with several, the newest; pick another from its list), else the text on the job, else its ad. Open job opens the job in a new browser tab. The budget and fees are never shown there.",
      "Go back and forth as you like: your notes, a recording and where you were in the CV and the description stay as they are.",
    ],
  },
  REFERENCE_FILE_HELP,
];
