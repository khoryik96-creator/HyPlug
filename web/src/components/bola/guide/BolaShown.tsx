import { useEffect, useState } from "react";

import type { Permission } from "../../../api/client";
import { asksHowTo } from "../../../help/howToAsks";
import { showAsk, showPlace } from "./guideAsk";
import type { Step, Tour } from "./guideTypes";

/** A step in words, for the chat: with what it was about named, as nothing points at it there. What only some screens have (a phone's menu) is left out. */
function inWords(s: Step): { name?: string; say: string } | null {
  if (s.maybe && s.press) return null;
  if (s.pick) return { say: `Open the ${s.pick} you want.` };
  const name = s.at && s.at.role !== "setting" ? [s.at.name].flat()[0]?.replace(/\s*\*$/, "") : undefined;
  return name && !s.say.toLowerCase().includes(name.toLowerCase()) ? { name, say: s.say } : { say: s.say };
}

/** What Bola showed, kept in the chat as steps to read, to see again, or to ask the AI about instead. */
export function BolaShown({ tour, onAgain, onAsk }: { tour: Tour; onAgain: () => void; onAsk?: () => void }) {
  const words = tour.steps.map(inWords).filter((w) => w !== null);
  return (
    <div className="bola-shown">
      <p><strong>{tour.title}</strong></p>
      <ol>{words.map((w) => <li key={w.say}>{w.name && <><strong>{w.name}</strong>: </>}{w.say}</li>)}</ol>
      <p className="row"><button type="button" className="small-button" onClick={onAgain}>Show me again</button>
        {onAsk && <button type="button" className="link" onClick={onAsk}>Not this? Ask Bola</button>}</p>
    </div>
  );
}

/** "Show me" under the AI's answer to a how-to question: the tutorial for it, or the page its Help is about. */
export function BolaShowMe({ question, permissions, onShow }: { question?: string | null; permissions: Permission[]; onShow: (tour: Tour) => void }) {
  const [links, setLinks] = useState<string[]>([]);
  const howTo = question ? asksHowTo(question) === "strong" : false;
  useEffect(() => {
    if (!howTo || !question) return;
    let gone = false;
    void import("../../../help/howTo").then(({ howToMatches }) => {
      if (!gone) setLinks(howToMatches(question)[0]?.topic.links.map((l) => l.href) ?? []);
    });
    return () => { gone = true; };
  }, [howTo, question]);
  if (!howTo || !question) return null;
  const find = () => showAsk(question, window.location.hash, permissions)
    ?? links.map((href) => showPlace(href, window.location.hash, permissions)).find((t) => t !== null) ?? null;
  const tour = find();
  if (!tour) return null;
  return <button type="button" className="small-button bola-show-me" onClick={() => { const now = find(); if (now) onShow(now); }}>Show me: {tour.title}</button>;
}
