// Help on a reference check recorded from the file the referee sent
// (1.158.0), a section of "A candidate's page and CVs" (topicsRecruiting.ts).
import type { HelpSection } from "./help";

export const REFERENCE_FILE_HELP: HelpSection = {
  heading: "A reference check from a file",
  needs: ["notes.sensitive:read", "documents:create"],
  points: [
    "On the Reference check page, choose Upload a file instead: drop the form, letter or email the referee sent (PDF, Word, text, or a photo), add their name, role and a note if you like, and save.",
    "It is saved as one: a sensitive Reference check note by you, counted as a call like a typed one, and the file under References on CV & files.",
    "Deleting the reference check deletes its file too, from CV & files or the Bin; you are asked first.",
    "References on CV & files lists the files referees sent: only roles that see sensitive notes see them, and they are never read or used as a CV. Deleting one (⋯) keeps its reference check, which then says the file was removed.",
  ],
};
