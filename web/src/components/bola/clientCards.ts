// What is saved of a client under one of Bola's answers (1.299.0: "what rate
// did we sign with Northwind?"). The answer says only whose terms or benefits
// to show and, for benefits, which of them: they are read where they are shown,
// as the recruiter and as they are saved now. Pure: unit tested.
import type { Schemas } from "../../api/client";
import { type Benefit, filled, type Step } from "../benefitRows";

type Action = Schemas["AssistantAction"];

/** What to show of one client; items: the benefits and steps asked for, by their keys (left out: all of them, in short unless asked for in full). */
export type ClientCard = { id: string; name: string; terms: boolean; benefits: boolean; items?: string[]; full?: boolean };

export const showsClient = (a: Pick<Action, "kind">) => a.kind === "client_terms" || a.kind === "client_benefits";

/** A card for each client an answer shows, in its order. */
export function clientCards(actions: readonly Action[]): ClientCard[] {
  const out: ClientCard[] = [];
  for (const a of actions) {
    if (!showsClient(a) || !a.companyId) continue;
    let card = out.find((c) => c.id === a.companyId);
    if (!card) {
      card = { id: a.companyId, name: a.company ?? "This client", terms: false, benefits: false };
      out.push(card);
    }
    if (a.kind === "client_terms") card.terms = true;
    else {
      card.benefits = true;
      if (a.items?.length) card.items = a.items;
      if (a.full) card.full = true;
    }
  }
  return out;
}

const asked = (key: string, items: readonly string[] | undefined) => !items || items.includes(key);
/** The benefits to show: those asked for, as far as something is saved. */
export const benefitAsked = (b: Benefit, items?: readonly string[]) => asked(b.key, items) && filled(b);
/** And the steps before an offer. */
export const stepAsked = (s: Step, items?: readonly string[]) => asked(s.key, items) && (s.applies !== null || Boolean(s.remarks));
