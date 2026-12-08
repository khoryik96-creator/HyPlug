// Files the companion hands this page to import, answered once for the whole
// app (PageSlots): a CV or job description from a WhatsApp Web chat (1.117.0),
// and a LinkedIn profile's PDF from the companion's side panel (1.150.0).
import type { QueryClient } from "@tanstack/react-query";

import { answerCompanionImports } from "../companion";
import { answerLinkedInImport, checkLinkedIn } from "./linkedin/linkedinImports";
import { answerImport } from "./whatsapp/whatsappImports";

/** Answers the companion's imports while signed in. Returns the way to stop. */
export function answerCompanionFiles(client: QueryClient): () => void {
  return answerCompanionImports(
    (ask) => (ask.from === "linkedin" ? answerLinkedInImport(client, ask) : answerImport(client, ask)),
    checkLinkedIn,
  );
}
