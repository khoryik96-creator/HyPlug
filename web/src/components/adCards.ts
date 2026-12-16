// Which of a job's ad cards are open, and which version each shows (1.209.0:
// kept by the Job ads panel, not each card, so the panel's Download and Edit
// act on the open ad: the one opened last, 1.209.1). An ad is first seen open
// if a link names it, else if it is the newest; it first shows the version the
// careers page shows.
import { useState } from "react";

import type { Schemas } from "../api/client";
import type { Shown } from "./AdVersions";

type Ad = Schemas["JobAd"];
export type CardState = { open: boolean; view: Shown };

export function useAdCards(list: Ad[], linkedAd: string) {
  const [cards, setCards] = useState<Record<string, CardState>>({});
  const [opened, setOpened] = useState<string[]>([]); // the ads opened by a click, the latest last
  const linked = linkedAd !== "" && list.some((a) => a.id === linkedAd);
  const first = (a: Ad, i: number): CardState => ({ open: linked ? a.id === linkedAd : i === 0, view: a.publishBlind ? "blind" : "original" });
  // An ad seen for the first time keeps how it started, so a newer ad coming in does not fold the one that was open.
  const unseen = list.filter((a) => !(a.id in cards));
  if (unseen.length > 0) {
    setCards((c) => {
      const next = { ...c };
      list.forEach((a, i) => { next[a.id] ??= first(a, i); });
      return next;
    });
    // An ad that comes in open once the panel has its ads (one just written) is the one opened last.
    const arrived = Object.keys(cards).length > 0 ? unseen.filter((a) => first(a, list.indexOf(a)).open).map((a) => a.id) : [];
    if (arrived.length > 0) setOpened((o) => [...o, ...arrived]);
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
    setOpen: (id: string, open: boolean) => {
      change(id, { open });
      if (open) setOpened((o) => [...o.filter((x) => x !== id), id]);
    },
    setView: (id: string, view: Shown) => { change(id, { view }); },
    /**
     * The ad the panel's Download and Edit act on: the one opened last, while
     * it is open, else the first one open (1.209.1: it was always the first,
     * so opening an older ad under the newest and pressing Download gave the newest).
     */
    current: [...opened].reverse().map((id) => list.find((a) => a.id === id)).find((a) => a && stateOf(a).open)
      ?? list.find((a) => stateOf(a).open),
  };
}
