// Help on people worth a call again for a job (1.278.0), a section of "Jobs
// and the pipeline" (topicsRecruiting.ts).
import type { HelpSection } from "./help";

export const CALL_AGAIN_HELP: HelpSection = {
  heading: "Worth a call again: people you already know",
  needs: ["matching:read"],
  points: [
    "On a job's page, Possible candidates has a tab Worth a call again: people already in HyPlug, or brought in from JobAdder, who fit the job and may be ready to move. No AI is used to find them.",
    "They have been in the same role for 2 years or more, or are marked Looking out, and nobody has been in touch for 6 months: no call, note, meeting, email or new CV, and not put on a job.",
    "Each row says where they work and since when, when they were last contacted, and how old their CV is: ask for a new one if it is old. Add puts them on the job, Not for this job takes them off its list.",
    "Left out: people marked Not looking or Placed, those still at the client you placed them with, those who work for this job's client, and anyone who withdrew consent.",
    "Your Dashboard's Today list tells you about them for the open jobs you own, three jobs at a time (Worth a call), and so does Bola. Ask Bola too: \"who is worth a call again for\" and the job's title. It takes a role that may read notes and emails.",
  ],
};
