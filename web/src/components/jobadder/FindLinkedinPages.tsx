// Find LinkedIn pages (1.271.0): for the waiting companies JobAdder gave no
// LinkedIn page, the companion looks each up by its name in this browser and
// the pages found are shown to choose from; one of the very same name is
// chosen already. Nothing is saved until Save, which also fills in what
// JobAdder left empty from the page. At Make live it all goes into HyPlug.
import { useState } from "react";

import { useCompanion } from "../../companion";
import { ErrorMessage } from "../ErrorMessage";
import { companionLacks, whatHappened } from "../linkedin/byHandWords";
import { LinkedinFoundList, SEARCH_NEEDS } from "../LinkedinPageFinder";
import { AT_ONCE, type From, type Row, useFindPages } from "./useFindPages";
import { countOf, type Narrow, RUN_GOING } from "./waitingQuery";
import "./findPages.css";

interface Props {
  /** How many companies have no page, and what the list shown is narrowed to. */
  left: number; narrow: Narrow; q: string;
  /** Those ticked one by one, to look up only them. */
  ticked: string[];
  running: boolean;
  gap?: () => Promise<void>;
}

export function FindLinkedinPages(props: Props) {
  const [open, setOpen] = useState(false);
  if (!open) {
    if (props.left === 0) return null;
    return (
      <p className="find-pages-offer">
        <button type="button" onClick={() => { setOpen(true); }}>Find LinkedIn pages</button>
        <span className="muted small">{countOf(props.left, "companies")} {props.left === 1 ? "has" : "have"} no LinkedIn page. HyPlug can look them up and suggest one for each.</span>
      </p>
    );
  }
  return <Finder {...props} onClose={() => { setOpen(false); }} />;
}

function Finder({ left, narrow, q, ticked, running, gap, onClose }: Props & { onClose: () => void }) {
  const companion = useCompanion();
  const lacks = companionLacks(companion, SEARCH_NEEDS);
  const { rows, busy, why, error, isAll, look, save, stop, choose } = useFindPages(gap);
  const chosen = rows.filter((r) => r.state === "found" && r.pick);
  const unsaved = chosen.filter((r) => r.said).length;
  const undecided = rows.filter((r) => r.state === "found" && !r.pick).length;
  const saved = rows.filter((r) => r.state === "saved").length;
  const looked = rows.filter((r) => r.state !== "waiting" && r.state !== "looking").length;
  const from: From = ticked.length > 0 ? { ids: ticked } : { narrow, q };
  const noMore = isAll(from);
  const n = Math.min(AT_ONCE, left);
  const all = q ? `Look up those that match “${q}”` : n === left ? `Look up ${countOf(n, "companies")}` : `Look up the first ${n}`;
  const lookWords = ticked.length > 0 ? `Look up ${ticked.length > AT_ONCE ? `${AT_ONCE} of the` : "the"} ${ticked.length} ticked` : rows.length > 0 ? "Look up more" : all;
  const close = () => {
    if (chosen.length > 0 && !window.confirm(`Close without saving ${chosen.length === 1 ? "the page" : `the ${chosen.length} pages`} chosen?`)) return;
    stop();
    onClose();
  };
  return (
    <section className="find-pages" aria-label="Find LinkedIn pages">
      <div className="row spread">
        <h4>Find LinkedIn pages</h4>
        <button type="button" onClick={close}>Close</button>
      </div>
      <p className="muted small">Your browser looks up each company on LinkedIn by its name, one at a time with a short pause, at most {AT_ONCE} at a go. Check the page suggested, then Save:
        {" "}the page goes on the company, with what it says for the fields JobAdder left empty (industry, size, website, city, country and about). Make live then brings it all into HyPlug.</p>
      {lacks && <p className="warning" role="note">{whatHappened("find", lacks)} <a href="#/companion">{lacks === "missing" ? "Set up the companion" : "Update the companion"}</a>, sign in to LinkedIn in this browser, then try again.</p>}
      <ErrorMessage error={error} />
      {why && <p className="warning" role="alert">{why}</p>}
      {rows.length > 0 && (
        <ul className="find-pages-rows" aria-label="Companies looked up">
          {rows.map((r) => <FoundRow key={r.item.id} row={r} also={alsoFor(r, rows)} busy={busy === "saving"} onChoose={(url) => { choose(r.item.id, url); }} />)}
        </ul>
      )}
      <div className="row find-pages-foot">
        {busy ? <button type="button" onClick={stop}>Stop</button> : (
          <>
            {chosen.length > 0 && <button type="button" className="primary" disabled={running || lacks !== null} onClick={save}>Save {chosen.length === 1 ? "1 page" : `${chosen.length} pages`}</button>}
            {(left > 0 || ticked.length > 0) && !noMore && (
              <button type="button" className={chosen.length > 0 ? undefined : "primary"} disabled={companion.ready !== true || lacks !== null} onClick={() => { look(from); }}>{lookWords}</button>
            )}
          </>
        )}
        <span className="muted small" role="status">
          {busy === "looking" && (rows.length === 0 ? "Starting…" : `Looking on LinkedIn: ${looked} of ${rows.length} done. You can go on working in another tab.`)}
          {busy === "saving" && `Saving: ${saved} done, ${chosen.length + rows.filter((r) => r.state === "saving").length} to go.`}
          {!busy && unsaved > 0 && `${countOf(unsaved, "companies")} could not be saved: ${unsaved === 1 ? "its row says" : "their rows say"} why, and Save tries again. `}
          {!busy && undecided > 0 && `${countOf(undecided, "companies")} with nothing chosen: nothing is saved for ${undecided === 1 ? "it" : "them"}.`}
          {!busy && noMore && " All of these have been looked up."}
          {!busy && running && ` ${RUN_GOING}`}
        </span>
      </div>
    </section>
  );
}

/** Others here the same page is chosen for: at Make live they become one company. */
const alsoFor = (row: Row, rows: Row[]) => (row.pick ? rows.filter((r) => r !== row && r.pick === row.pick).map((r) => r.item.name) : []);

function FoundRow({ row, also, busy, onChoose }: { row: Row; also: string[]; busy: boolean; onChoose: (url: string) => void }) {
  const { item, state, found, pick } = row;
  const [all, setAll] = useState(false);
  // One of the very same name is shown alone, chosen; the others on asking.
  const one = !all && found.length > 1 ? found.find((c) => c.url === pick) : undefined;
  const beside = [item.location, item.website].filter(Boolean).join(" · ");
  return (
    <li>
      <div>
        <strong>{item.name}</strong>
        {beside && <span className="muted small find-pages-beside">{beside}</span>}
      </div>
      <div>
        {state === "waiting" && <span className="muted small">Waiting…</span>}
        {state === "looking" && <span className="muted small">Looking on LinkedIn…</span>}
        {state === "none" && <span className="muted small">LinkedIn found no company by this name.</span>}
        {(state === "failed" || state === "saving") && <span className={state === "failed" ? "warning small" : "muted small"}>{row.said}{row.theirs && <> <a href={row.theirs} target="_blank" rel="noreferrer">See that page</a></>}</span>}
        {state === "saved" && (
          <span className="small">{row.said}{row.inHyplug && <> <a href={`#/companies/${row.inHyplug.id}`} target="_blank" rel="noreferrer">Already in HyPlug</a>: Make live fills in that one.</>}</span>
        )}
        {state === "found" && (
          <>
            {row.said && <p className="warning small find-pages-ask">{row.said}</p>}
            {!pick && <p className="small find-pages-ask">Which one is it?</p>}
            <LinkedinFoundList found={one ? [one] : found} value={pick} disabled={busy} onPick={(c) => { setAll(true); onChoose(c.url === pick ? "" : c.url); }} />
            {one && <button type="button" className="link small" onClick={() => { setAll(true); }}>Another one? {found.length - 1} more</button>}
            {pick && <button type="button" className="link small" disabled={busy} onClick={() => { setAll(true); onChoose(""); }}>None of these</button>}
            {also.length > 0 && <p className="warning small">Also chosen for {also.join(" and ")}: Make live would make them one company.</p>}
          </>
        )}
      </div>
    </li>
  );
}
