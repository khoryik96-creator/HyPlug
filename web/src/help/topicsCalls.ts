// Help on the calls with a candidate: what is beside the notes (the CV, and a
// job's description since 1.255.0), the notice period and salary an update
// call takes too (1.257.0), a reference check from a file, and what is saved
// of a call's salary (1.307.1); sections of
// "A candidate's page and CVs" (topicsRecruiting.ts).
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
  {
    heading: "Notice period and salary on an update call",
    needs: ["candidates:update"],
    points: [
      "An Update call with a candidate has the screening call's Notice period and Salary, filled in with what their profile has now. Change what you hear on the call and save: only what you changed goes on the profile, the notice period, current salary, expected salary and salary notes each on their own.",
      "Left as they were, they change nothing. Emptied, they change nothing either: a line beside the part says what the profile keeps. To clear a notice period or salary, edit the profile.",
      "The Salary part shows only to roles that may see and change salaries. No salary is ever written in the note; it is kept with the call: open the call in Notes and activity and press its Salary details tab.",
      "Someone may have changed the candidate during your call: it is saved over their version, unless you both changed the same thing. Then you are asked to reload, with what you typed kept.",
    ],
  },
  REFERENCE_FILE_HELP,
  {
    heading: "Save a call when its salary cannot be read",
    needs: ["candidates.compensation:update"],
    points: [
      "The salary never stops a call: Save works without one, and with one that shows a warning or an error. HyPlug keeps the figures as they stand; change any that is wrong beside the wording, or later on the profile.",
      "Words with no figure in them, such as confidential or negotiable, go to Salary notes as you typed them, and the profile keeps the figure it has. A line on the profile says so once the call is saved.",
      "Join the parts of the pay with + or &: basic, fixed allowance and AWS are added up. A total typed beside them is only compared. With two salaries in one box, such as nett and gross, HyPlug asks which one counts.",
      "A figure is taken for a month's pay unless you say it is for a year, half a year or a quarter. Reviewed annually, with annual medical or with quarterly targets is not said of the pay, so the figure stays a month's. Where the words can mean either, HyPlug asks: write per month or per year right after the figure.",
    ],
  },
];
