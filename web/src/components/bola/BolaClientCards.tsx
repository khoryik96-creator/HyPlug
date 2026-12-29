// What is saved of a client, under Bola's answer (1.299.0): its terms of
// business or its benefits as on its own page, fitted to the chat. Read when
// the card comes into view, as the recruiter, and never kept with the chat.
import { useQuery } from "@tanstack/react-query";
import { type RefObject, useEffect, useRef, useState } from "react";

import { ApiError, type Permission, type Schemas } from "../../api/client";
import { formatDay } from "../../labels";
import type { Benefit, Row, Step } from "../benefitRows";
import { BenefitsView } from "../BenefitsView";
import { ErrorMessage } from "../ErrorMessage";
import { benefitsQuery, termsQuery } from "../ofCompany";
import { TermsView } from "../TermsView";
import { useBenefitRows } from "../useBenefitRows";
import { giveAgain } from "./bolaFound";
import { benefitAsked, type ClientCard, clientCards, stepAsked } from "./clientCards";
import "./bola-client-cards.css";

/** Asked for all of them, more rows than this show folded: Bola's chat is a small panel. */
const LONG = 7;
const SHOWN = 5;

/** What the chat does with a card: onRead, it has its data and with it its full height; onOpen, the client's page is opened from it. */
export type CardTold = { onRead?: () => void; onOpen?: () => void };

/** A card for each client the answer is about; nothing for any other answer. */
export function BolaClientCards({ actions, permissions, ...told }: { actions: Schemas["AssistantAction"][]; permissions: Permission[] } & CardTold) {
  return <>{clientCards(actions).map((c) => <Client key={c.id} card={c} mayChange={permissions.includes("companies:update")} {...told} />)}</>;
}

/** Whether it has been in view: a chat full of answers reads only the clients that are looked at. */
function useSeen(el: RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const card = el.current;
    if (seen || !card) return undefined;
    const watch = new IntersectionObserver((all) => { if (all.some((x) => x.isIntersecting)) setSeen(true); }, { root: card.closest(".bola-chat-body"), rootMargin: "120px 0px" });
    watch.observe(card);
    return () => { watch.disconnect(); };
  }, [seen, el]);
  return seen;
}

function Client({ card: c, mayChange, onRead, onOpen }: { card: ClientCard; mayChange: boolean } & CardTold) {
  const el = useRef<HTMLDivElement>(null);
  const seen = useSeen(el);
  const terms = useQuery({ ...termsQuery(c.id), enabled: seen && c.terms });
  const benefits = useQuery({ ...benefitsQuery(c.id), enabled: seen && c.benefits });
  const rows = useBenefitRows(benefits.data);
  const error = (c.terms && !terms.data && terms.error) || (c.benefits && !benefits.data && benefits.error);
  const reading = !error && ((c.terms && !terms.data) || (c.benefits && !rows));
  useEffect(() => { if (!reading) onRead?.(); }, [reading, onRead]);
  const t = terms.data;
  const none = (c.terms && t?.version === 0) || (c.benefits && benefits.data?.version === 0);
  const page = `#/companies/${c.id}`, panel = `${page}?tab=terms`;
  const what = [c.terms && "terms of business", c.benefits && "benefits"].filter(Boolean).join(" and ");
  return (
    <div ref={el} className="bola-client" role="group" aria-label={`${c.name}: ${what}`} aria-busy={reading}>
      <p className="bola-client-name"><a href={page} onClick={onOpen}>{c.name}</a></p>
      {reading && <p className="muted small">Reading the {what}…</p>}
      {error && (gone(error) ? <p className="muted">This client is no longer in HyPlug.</p> : <ErrorMessage error={error} />)}
      {c.terms && t && !reading && (
        <section>
          <h4>Terms of business{t.signedOn && <small> · signed {formatDay(t.signedOn)}</small>}</h4>
          {t.version === 0 ? <p className="muted">None saved yet.</p> : <TermsView t={t} />}
        </section>
      )}
      {c.benefits && benefits.data && rows && !reading && (
        <Benefits key={String(benefits.data.version)} grades={benefits.data.grades} rows={rows} items={c.items} saved={benefits.data.version > 0} />
      )}
      {!reading && !error && <a className="small" href={panel} onClick={() => { giveAgain(panel); onOpen?.(); }}>{none && mayChange ? "Add them on the client's page" : "Open Terms & benefits"}</a>}
    </div>
  );
}

const gone = (e: unknown) => e instanceof ApiError && e.code === "NOT_FOUND";

/** The benefits asked for, or all that is saved of them, with the steps before an offer. */
function Benefits({ grades, rows, items, saved }: { grades: string[]; rows: { benefits: Row<Benefit>[]; steps: Row<Step>[] }; items?: string[]; saved: boolean }) {
  const [all, setAll] = useState(false);
  const benefits = rows.benefits.filter((r) => benefitAsked(r.item, items)).map((r) => ({ ...r, retired: false }));
  const steps = rows.steps.filter((r) => stepAsked(r.item, items));
  const count = benefits.length + steps.length;
  const folds = !items && count > LONG && benefits.length > SHOWN;
  const shown = folds && !all ? benefits.slice(0, SHOWN) : benefits;
  return (
    <section>
      <h4>Benefits</h4>
      {count === 0 ? <p className="muted">{saved ? "Nothing is saved about this." : "None saved yet."}</p> : <>
        <BenefitsView grades={shown.some((r) => r.item.byGrade?.length) ? grades : []} benefits={shown} steps={folds && !all ? [] : steps} empty={false} />
        {folds && <button type="button" className="bola-more" aria-expanded={all} onClick={() => { setAll(!all); }}>{all ? "Show fewer" : `Show all ${String(count)}`}</button>}
      </>}
    </section>
  );
}
