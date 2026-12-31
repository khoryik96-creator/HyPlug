// Help on a job's brief (1.308.0): a call with the client tagged Job brief,
// used on the job's page and in its possible candidates; a section of "Jobs
// and the pipeline" (topicsRecruiting.ts).
import type { HelpSection } from "./help";

export const JOB_BRIEF_HELP: HelpSection = {
  heading: "Job brief",
  needs: ["notes:read"],
  points: [
    "Press Job brief on a Business development call, an Update call or a Client meeting that says what a job asks for, before you save it or later: open it under Activity on the contact's page and press Job brief there. Press it again to remove the tag.",
    "The job's page has a Job brief tab, beside Notes & activity and Job details, with every call tagged Job brief with that company's contacts. Press Use for this job on the calls that are about it, up to ten; those in use are shown in full. Press again to take one off.",
    "Possible candidates, the AI check and the fit scores then go by the brief as well as the job's description and ad. A brief alone is enough to find candidates.",
    "Change the brief and the scores made before it say outdated, and the people the AI read before it are marked: score or check them again to have the new brief counted.",
    "Contact details, pay, fees and the names of people HyPlug knows are taken out of the calls before CVs are compared with them. A call marked Sensitive can be used on the job's page, but Possible candidates and the scores never go by it.",
    "Ask Bola what the client asked for on a job, and it reads the brief for you.",
  ],
};
