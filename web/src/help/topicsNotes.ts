// Help topic on notes and the replies under them (1.305.0), one of the
// recruiting topics (topicsRecruiting.ts), after the candidate's page.
// Summarised from docs/features.md.
import type { HelpTopic } from "./help";

export const NOTES_TOPIC: HelpTopic = {
  id: "notes",
  title: "Notes and replies",
  summary: "Write a note on a record, answer a colleague's, and who is told.",
  words: "note notes answer comment remark conversation thread discuss private sensitive find search",
  needs: ["notes:read"],
  links: [{ label: "Your account", href: "#/account" }],
  sections: [
    {
      heading: "Add a note",
      needs: ["notes:create"],
      points: [
        "Open a candidate, contact or company and its Activity tab (on a job, Notes & activity), write in the box and press Add note. The panel beside a list has a box for a note too.",
        "Type @ and pick a name to tag a teammate: their bell tells them. Type /date and pick a day: your bell reminds you on it.",
        "Tick Sensitive to keep a note private: only roles that may read sensitive notes see it.",
        "The pencil changes a note where it is and the bin deletes it: your own, or anyone's if your role may.",
      ],
    },
    {
      heading: "Reply to a note",
      needs: ["notes:create"],
      points: [
        "Open the note on the candidate, contact, company or job, write in the line under it and press Send. Every note, call and meeting has that line, whoever wrote it.",
        "Replies stay under the note they answer, the oldest first. The note's row in the list says how many there are.",
        "Type @ to tag a teammate in a reply. What is said under a sensitive note is only for those who may read that note.",
        "A reply you began is kept while you read other notes: that note's row says Reply not sent yet.",
        "The pencil and the bin beside a reply change or delete your own; owners and admins may do it to anyone's.",
        "A reply counts as no call, meeting or contact in the dashboard and the reports.",
      ],
    },
    {
      heading: "Find a note or a call",
      points: [
        "Notes and activity opens on Calls, the newest first. After it come Reference checks, Notes and Changes (what was edited on the record), as far as there are any, and All at the end has everything together.",
        "The search beside them looks through everything. Press a tab first, and it looks through that one.",
        "A note you are editing stays open while you look at another tab. Pick another note and HyPlug asks before it drops what you changed.",
      ],
    },
    {
      heading: "Who is told of a reply",
      points: [
        "The bell tells whoever wrote the note, is tagged in it, joined that meeting or replied before you: \"X replied to your note on Y\". It opens the note at that reply.",
        "It is one line for each note, however many reply. It goes once you have replied too, or after seven days.",
        "Settings › Your account › Notifications has a switch for it. The morning email says which notes have replies, never the words.",
      ],
    },
  ],
};
