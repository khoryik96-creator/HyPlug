// Help on a client link with any of a candidate's CVs (1.253.19), a section of
// "Jobs and the pipeline" (topicsRecruiting.ts).
import type { HelpSection } from "./help";

export const CLIENT_LINK_HELP: HelpSection = {
  heading: "Client link: send CVs to the client",
  needs: ["shortlists:share"],
  points: [
    "Tick people on the pipeline and choose Client link: pick each one's CV, add a note if you like, then Make the link and copy it, or have it emailed to the hiring contact.",
    "Any of their CVs can go: made by HyPlug (blind or with the name), edited in HyPlug, or uploaded, their own included. Look at it opens the one chosen.",
    "Beside your choice it says at once if that CV shows their email, phone, LinkedIn profile or salary. A CV HyPlug made with the salary goes only from people who may see salaries.",
    "Tick \"Hide their name\" and the client sees a reference (Candidate C-...) instead, and a CV without the name in its own title and author; a blind CV made by HyPlug always goes that way.",
    "The client needs no account: they approve, reject or ask a question, which shows on the job's Client links. If a CV is deleted or replaced later, the client is told it is no longer available: make a new link.",
  ],
};
