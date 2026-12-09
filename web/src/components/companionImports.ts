// Files the companion hands this page to import, answered once for the whole
// app (PageSlots): a CV or job description from a WhatsApp Web chat (1.117.0),
// and a LinkedIn profile's PDF from the companion's side panel (1.150.0); and
// the side panel's Save this job ad, a LinkedIn job ad saved as a lead (1.159.0).
import type { QueryClient } from "@tanstack/react-query";

import { answerCompanionImports, answerJobAds } from "../companion";
import { answerJobAd } from "./linkedin/linkedinJobAds";
import { answerLinkedInImport, checkLinkedIn } from "./linkedin/linkedinImports";
import { answerImport } from "./whatsapp/whatsappImports";

/** Answers the companion's imports while signed in. Returns the way to stop. */
export function answerCompanionFiles(client: QueryClient): () => void {
  const stopImports = answerCompanionImports(
    (ask) => (ask.from === "linkedin" ? answerLinkedInImport(client, ask) : answerImport(client, ask)),
    checkLinkedIn,
  );
  const stopJobAds = answerJobAds((ask) => answerJobAd(client, ask));
  return () => { stopImports(); stopJobAds(); };
}
