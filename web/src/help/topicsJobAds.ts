// Help on a job's ads and on the Jobs list (1.307.0), parts of the topic
// "Jobs and the pipeline" (topicsRecruiting.ts). Summarised from docs/features.md.
import type { HelpSection } from "./help";

export const JOB_ADS_HELP: HelpSection = {
  heading: "Advertise it: write, publish and share the ad",
  needs: ["jobs:update"],
  points: [
    "On the job, Job ads › New ad writes one from the job's JD, from a blank page or from another file. Beside the ad as you wrote it (the original ad) HyPlug keeps a blind ad, which does not name the client.",
    "The AI writes a new ad's blind version, and HyPlug then puts it on your careers page by itself. To stop that and read it first, choose Keep it as a draft in the form. Without the AI, HyPlug only takes the client's name and details out, and you press Publish.",
    "Publish asks which one candidates see: the blind ad, or the original, which names the client. Once it is up the button says On your careers page: change the version there, take it down, or close the ad.",
    "Edit asks the same: the blind ad or the original ad. If the original changes after the blind ad was written, HyPlug offers to write the blind ad again.",
    "Share copies the ad's link, or its link for JobStreet, LinkedIn, Indeed or Facebook; whoever applies comes straight into the job. The dots beside it show both ads together, download them and write the blind ad again in another tone.",
    "An ad that could not go up by itself stays a draft and says why (the job is not open, the closing date has passed, or the ad was changed meanwhile). The bell tells you that, and when an ad is up.",
  ],
};

export const JOBS_LIST_HELP: HelpSection = {
  heading: "The Jobs list: mine or everyone's",
  points: [
    "Jobs opens on Mine, where you see only the open jobs you own. A job belongs to whoever made it, until its owner is changed on its page. All open shows everyone's, and Status the ones on hold, filled or closed.",
    "Needs attention keeps only those where nobody was found in 2 weeks, someone has waited over 7 days in a stage, or nothing moved for 7 days: among your own jobs, or among everyone's when All open is on.",
    "The Careers page button there opens your careers page, with every ad you published.",
  ],
};
