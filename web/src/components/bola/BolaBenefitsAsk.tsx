import { type MouseEvent, useId, useState } from "react";

import { CompanyPicker } from "../CompanyPicker";
import type { BenefitsOn, BenefitsTurn } from "./BolaBenefits";
import type { Company } from "./benefitsCompany";
import { type Kind, KIND_NAME } from "./benefitsIntent";
import "./benefitsCard.css";

const KINDS: Kind[] = ["benefits", "terms"];
/** A button pressed with the keyboard goes when it is pressed: back to the chat's box (a click or a tap leaves the focus, and a phone's keyboard, alone). */
const backToBox = (e: MouseEvent<HTMLElement>) => { if (e.detail === 0) e.currentTarget.closest("#bola-chat")?.querySelector("textarea")?.focus(); };

/**
 * Bola's question before it reads a client's benefits (1.256.0) or terms of
 * business (1.270.0): put them into HyPlug, and for which company? The company is picked when Bola can
 * tell; another can be searched for. Nothing is read until the recruiter
 * says yes. The focus stays in the chat's box, so Enter never says it for them.
 */
export function BolaBenefitsAsk({ turn, on }: { turn: BenefitsTurn; on: BenefitsOn }) {
  const id = useId();
  const [searching, setSearching] = useState<boolean | null>(null); // null: as the card needs
  const { choices, picked, named, problem, slip } = turn.ask ?? { choices: null, picked: null };
  const file = "file" in turn.what, { kind } = turn;
  const chosen = choices?.find((c) => c.id === picked);
  const search = choices !== null && (searching ?? (choices.length === 0 || (named !== undefined && !chosen)));
  const pick = (c: Company) => { on.pick(turn, c); };
  const another = !search && (
    <button type="button" className="link" onClick={() => { setSearching(true); requestAnimationFrame(() => { document.getElementById(`${id}-search`)?.focus(); }); }}>Another company</button>
  );
  return (
    <div className="bola-action bola-benefits-ask" role="group" aria-labelledby={`${id}-q`}>
      <p id={`${id}-q`}>{turn.unsure || !kind ? "Are these a client's benefits, or its terms of business?" : `These look like a client's ${KIND_NAME[kind]}.`} Put them into HyPlug?</p>
      {turn.unsure && (
        <span className="segmented" role="radiogroup" aria-label="What are they?">
          {KINDS.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? "on" : undefined} onClick={() => { on.is(turn, k); }}>{k === "terms" ? "Terms of business" : "Benefits"}</button>
          ))}
        </span>
      )}
      {choices === null && <p className="muted small" role="status">Looking for the company…</p>}
      {problem && <p className="warning">{problem}</p>}
      {named && !chosen && <p className="small">Bola found no company called “{named}”.</p>}
      {slip && chosen && <p className="small">Bola found no company called “{slip}”, only this one like it. Check that it is the one.</p>}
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
        <button type="button" disabled={!chosen || !kind} onClick={(e) => { if (chosen) { backToBox(e); on.read(turn, chosen); } }}>
          {!chosen ? "Choose the company first" : kind ? `Read into ${chosen.name}` : "Choose what they are first"}</button>
        <button type="button" className="link" onClick={(e) => { backToBox(e); on.decline(turn); }}>{file ? "No, leave it" : "No, just chat"}</button>
      </div>
      {kind && !turn.unsure && <p className="small"><button type="button" className="link" onClick={() => { on.is(turn, kind === "terms" ? "benefits" : "terms"); }}>No, these are its {KIND_NAME[kind === "terms" ? "benefits" : "terms"]}</button></p>}
      <p className="muted small">Nothing is saved until you review it and press Save.</p>
    </div>
  );
}

/** A file that says it is something else: nothing is read, unless the recruiter says it is a client's benefits or terms after all. */
export function BolaNotBenefits({ turn, on }: { turn: BenefitsTurn; on: BenefitsOn }) {
  return (
    <>
      <p>{turn.note}</p>
      <div className="row">
        <button type="button" className="link" onClick={(e) => { backToBox(e); on.mean(turn, "benefits"); }}>It is a client&apos;s benefits</button>
        <button type="button" className="link" onClick={(e) => { backToBox(e); on.mean(turn, "terms"); }}>It is its terms of business</button>
      </div>
    </>
  );
}
