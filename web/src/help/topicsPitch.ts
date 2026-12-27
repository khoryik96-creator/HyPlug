// Help on pitching candidates to companies that are hiring (1.283.0), a
// section of "Leads" (topicsLeads.ts).
import type { HelpSection } from "./help";

export const PITCH_HELP: HelpSection = {
  heading: "Pitching to companies that are hiring",
  needs: ["leads:manage", "candidates:read"],
  points: [
    "Under a lead's Your candidates, press Pitch beside a candidate who fits the ad: an email to the company opens, already written from their profile, without their name, employer, contact details or pay. Read it, change it and send it. HyPlug never writes to a company by itself, and no AI is used.",
    "It goes to the company's HR contact in HyPlug. None yet: press Find HR, or Copy the message, send it another way and press I sent it. To add a CV, attach a blind one yourself.",
    "Once sent, the lead says who was pitched and when, turns to Contacted, and you are reminded to follow up four days later. When they say yes, Create job from this lead fills in the job from the ad and puts whom you pitched on it.",
    "Your Dashboard's Today list tells you about new ads your candidates fit (Worth a pitch), your clients first, three at a time, and so does Bola. One person is told of each ad: the client's owner, else the candidate's recruiter, else who saved the ad.",
    "Never suggested: their own employer, a company that has seen them on one of its jobs, one they were pitched to in the last 90 days, anyone Placed, Not looking or who withdrew consent, other recruitment agencies' ads, and a job the client has open with you already (put them on it instead).",
    "Ask Bola \"who can I pitch\", their name and \"to\": it names up to five companies with an open ad they fit, your clients first, says why, and gives a Write email button for each.",
  ],
};
