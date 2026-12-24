// Help on a candidate's card and Details tab, where their industries, skills,
// tags and source are changed (since 1.261.6 Edit profile does not have them);
// sections of "A candidate's page and CVs" (topicsRecruiting.ts).
import type { HelpSection } from "./help";

export const PROFILE_HELP: HelpSection[] = [
  {
    heading: "The card",
    points: [
      "The banner is coloured by the candidate's status: looking out, passive, not looking or placed. Click a status to change it. The stripe on the right shows their work rights (Local, PR, Spousal / RP-T, Needs pass, Not known); click to change.",
      "Under the name: the jobs they are on now (job · client, stage, days in it, red after 14, the next interview booked), two at most (+ more opens Jobs; a job opens its pipeline), then the last contact: what, when and by whom.",
      "Click an email or phone number to copy it. A second email or number goes in Alternate email and Alternate phone. Notes and activity are right under the banner.",
      "A note has no kind to choose: it is a note, and one you record a call into (Record call) is kept as a call. A call opens in Notes and activity with small tabs: Summary (its notes), Salary details (the salary given on it) and Full call (the whole call as recorded, with its summary).",
    ],
  },
  {
    heading: "Details and Edit profile",
    needs: ["candidates:update"],
    points: [
      "Change a candidate's specialization, industries, IT skills, certifications, tags and source on the Details tab itself: the small dropdown beside each picks or adds one, × on a chip takes it off. Each change is saved at once.",
      "Tags: press + Add, then type a new tag and press Enter, or pick one used before.",
      "Industries: + Add opens your favourites and every industry (press one for its subindustries, or type). It stays open for the next one; press a chosen one again to take it out.",
      "Press the name of another industry to make it the current one. A dashed chip there is the industry of their employer: press it to add it as the current one.",
      "Edit profile (the pencil above the card) has the rest: name, email, phone, LinkedIn, nationality, country of residence, work authorization, notice period, current title, current company and location.",
    ],
  },
];
