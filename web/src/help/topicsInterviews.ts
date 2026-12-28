// Help on scheduling an interview and its invitation in Outlook, a section of
// "Interviews and the calendar" (topicsRecruiting.ts).
import type { HelpSection } from "./help";

export const INTERVIEW_HELP: HelpSection = {
  heading: "Schedule an interview",
  needs: ["interviews:schedule"],
  points: [
    "On the candidate's job choose Interview: the date and time, Teams, Google Meet, Zoom, in person or by phone, the interviewers and instructions.",
    "An interviewer already busy at that time shows as a clash; \"Schedule anyway\" overrides it.",
    "Interviewers get an email reminder the day before. The calendar icon on an interview (Add to calendar) gives an .ics file for Outlook, Google or Apple Calendar; the icons beside it edit the interview, email the candidate, and mark it done, did not come or cancelled.",
    "Changing an interview changes the candidate's Outlook invitation with it, its message too: press Send update. One saved without an invitation offers Send or Save without inviting. The interview says whether its invitation is in Outlook; if it is not, you see why, with Send again.",
  ],
};
