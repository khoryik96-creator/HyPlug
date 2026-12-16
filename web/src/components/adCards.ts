// Which of a job's ad cards are open, and which version each shows (1.209.0:
// kept by the Job ads panel, not each card, so the panel's Download and Edit
// act on the open ad). An ad is first seen open if a link names it, else if it
// is the newest; it first shows the version the careers page shows.
import { useState } from "react";

import type { Schemas } from "../api/client";
import type { Shown } from "./AdVersions";

type Ad = Schemas["JobAd"];
export type CardState = { open: boolean; view: Shown };

export function useAdCards(list: Ad[], linkedAd: string) {
  const [cards, setCards] = useState<Record<string, CardState>>({});
  const linked = linkedAd !== "" && list.some((a) => a.id === linkedAd);
  const first = (a: Ad, i: number): CardState => ({ open: linked ? a.id === linkedAd : i === 0, view: a.publishBlind ? "blind" : "original" });
  // An ad seen for the first time keeps how it started, so a newer ad coming in does not fold the one that was open.
  if (list.some((a) => !(a.id in cards))) {
    setCards((c) => {
      const next = { ...c };
      list.forEach((a, i) => { next[a.id] ??= first(a, i); });
      return next;
    });
  }
  const stateOf = (a: Ad): CardState => cards[a.id] ?? first(a, list.indexOf(a));
  const change = (id: string, to: Partial<CardState>) => {
    setCards((c) => {
      const was = c[id];
      return was ? { ...c, [id]: { ...was, ...to } } : c;
    });
  };
  return {
    stateOf,
    setOpen: (id: string, open: boolean) => { change(id, { open }); },
    setView: (id: string, view: Shown) => { change(id, { view }); },
    /** The ad the panel's Download and Edit act on: the first one open. */
    current: list.find((a) => stateOf(a).open),
  };
}
