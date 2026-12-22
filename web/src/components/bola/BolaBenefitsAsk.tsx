import { type MouseEvent, useEffect, useId, useRef, useState } from "react";

import { CompanyPicker } from "../CompanyPicker";
import type { BenefitsOn, BenefitsTurn } from "./BolaBenefits";
import type { Company } from "./benefitsCompany";
import "./bolaBenefitsAsk.css";

/** A button pressed with the keyboard goes when it is pressed: back to the chat's box (a click or a tap leaves the focus, and a phone's keyboard, alone). */
const backToBox = (e: MouseEvent<HTMLElement>) => { if (e.detail === 0) e.currentTarget.closest("#bola-chat")?.querySelector("textarea")?.focus(); };

/** The card grows as its companies are found: with the chat's end in view, its buttons stay in view. */
function useKeptInView() {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = card.current, chat = el?.closest(".bola-chat-body");
    if (!el || !chat || typeof ResizeObserver === "undefined") return; // no ResizeObserver in jsdom
    let height = el.offsetHeight;
    const seen = new ResizeObserver(() => {
      const grown = el.offsetHeight - height;
      height = el.offsetHeight;
      if (grown > 0 && chat.scrollHeight - chat.scrollTop - chat.clientHeight <= grown + 20) chat.scrollTop = chat.scrollHeight;
    });
    seen.observe(el);
    return () => { seen.disconnect(); };
  }, []);
  return card;
}

/**
 * Bola's question before it reads a client's benefits (1.256.0): put them
 * into HyPlug, and for which company? The company is picked when Bola can
 * tell; another can be searched for. Nothing is read until the recruiter
 * says yes. The focus stays in the chat's box, so Enter never says it for them.
 */
export function BolaBenefitsAsk({ turn, on }: { turn: BenefitsTurn; on: BenefitsOn }) {
  const id = useId();
  const card = useKeptInView();
  const [searching, setSearching] = useState<boolean | null>(null); // null: as the card needs
  const { choices, picked, named, problem } = turn.ask ?? { choices: null, picked: null };
  const file = "file" in turn.what;
  const chosen = choices?.find((c) => c.id === picked);
  const search = choices !== null && (searching ?? (choices.length === 0 || (named !== undefined && !chosen)));
  const pick = (c: Company) => { on.pick(turn, c); };
  const another = !search && (
    <button type="button" className="link" onClick={() => { setSearching(true); requestAnimationFrame(() => { document.getElementById(`${id}-search`)?.focus(); }); }}>Another company</button>
  );
  return (
    <div ref={card} className="bola-action bola-benefits-ask" role="group" aria-labelledby={`${id}-q`}>
      <p id={`${id}-q`}>{turn.unsure ? "Are these a client's benefits?" : "These look like a client's benefits."} Put them into HyPlug?</p>
      {choices === null && <p className="muted small" role="status">Looking for the company…</p>}
      {problem && <p className="warning">{problem}</p>}
      {named && !chosen && <p className="small">No company called “{named}” in HyPlug yet.</p>}
      {choices?.length === 1 && chosen ? <p className="bola-ask-company"><strong>{chosen.name}</strong> {another}</p>
        : choices && choices.length > 0 && (
          <fieldset className="bola-ask-which"><legend>Which company?</legend>
            {choices.map((c) => (
              <label key={c.id} className="check"><input type="radio" name={`${id}-company`} checked={c.id === picked} onChange={() => { pick(c); }} />
                <span>{c.name}{c.detail && <span className="muted"> · {c.detail}</span>}</span></label>
            ))}
            {another}
          </fieldset>
        )}
      {search && (
        <div className="bola-ask-search"><label htmlFor={`${id}-search`}>{choices.length > 0 ? "Another company" : "Which company?"}</label>
          <CompanyPicker key={named} id={`${id}-search`} value={null} start={named}
            onChange={(c) => { if (c) { setSearching(false); pick({ id: c.id, name: c.name.replace(/ \[[A-Z]{2}\]$/, "") }); } }} /></div>
      )}
      <div className="row">
        <button type="button" disabled={!chosen} onClick={(e) => { if (chosen) { backToBox(e); on.read(turn, chosen); } }}>
          {chosen ? `Read into ${chosen.name}` : "Choose the company first"}</button>
        <button type="button" className="link" onClick={(e) => { backToBox(e); on.decline(turn); }}>{file ? "No, leave it" : "No, just chat"}</button>
      </div>
      <p className="muted small">Nothing is saved until you review it and press Save.</p>
    </div>
  );
}

/** A file that says it is something else: nothing is read, unless the recruiter says it is a client's benefits after all. */
export function BolaNotBenefits({ turn, on }: { turn: BenefitsTurn; on: BenefitsOn }) {
  return (
    <>
      <p>{turn.note}</p>
      <button type="button" className="link" onClick={(e) => { backToBox(e); on.mean(turn); }}>It is a client&apos;s benefits</button>
    </>
  );
}
