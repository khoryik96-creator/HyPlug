// Files the companion hands this page to import, answered once for the whole
// app (PageSlots): a CV or job description from a WhatsApp Web chat (1.117.0),
// a LinkedIn message or dropped on Owl (1.177.0),
// and a LinkedIn profile's PDF from the companion's side panel (1.150.0); and
// the side panel's Save this job ad, a LinkedIn job ad saved as a lead (1.159.0),
// its Owl chat (1.162.0), and the companion's own asks (1.187.0): its page
// locations and off switches, how its reads went, and Add to HyPlug's open jobs.
import type { QueryClient } from "@tanstack/react-query";

import { answerCompanionImports, answerCompanionOwn, answerJobAds, answerOwl } from "../companion";
import { answerCompanionAsk } from "./linkedin/companionAsks";
import { answerJobAd } from "./linkedin/linkedinJobAds";
import { answerLinkedInImport, checkLinkedIn } from "./linkedin/linkedinImports";
import { owlAsk, owlChat, owlFind, owlListen, owlRate } from "./owl/owlAsks";
import { answerImport } from "./whatsapp/whatsappImports";

/** Answers the companion's imports while signed in. Returns the way to stop. */
export function answerCompanionFiles(client: QueryClient): () => void {
  const stopImports = answerCompanionImports(
    (ask) => (ask.from === "linkedin" ? answerLinkedInImport(client, ask) : answerImport(client, ask)),
    checkLinkedIn,
  );
  const stopJobAds = answerJobAds((ask) => answerJobAd(client, ask));
  // Owl, the side panel's chat with the AI (1.162.0), and a question asked aloud (1.177.0).
  const stopOwl = answerOwl((ask) => (ask.step === "owlChat" ? owlChat(client) : ask.step === "owlAsk" ? owlAsk(client, ask)
    : ask.step === "owlListen" ? owlListen(ask) : ask.step === "owlRate" ? owlRate(ask) : owlFind(client, ask.q)));
  const stopOwn = answerCompanionOwn(answerCompanionAsk);
  return () => { stopImports(); stopJobAds(); stopOwl(); stopOwn(); };
}
