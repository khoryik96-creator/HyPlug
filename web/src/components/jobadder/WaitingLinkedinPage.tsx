// The LinkedIn page of a waiting company, in its edit form (1.271.0): pasted,
// or found by the name in the form. A page put in here is read by itself, a
// moment after, and fills in the fields still empty, as Add company does.
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { useCompanion } from "../../companion";
import { GIVE_UP_MS, useLinkedinAsk } from "../linkedin/linkedinAsk";
import { LinkedinByHand } from "../linkedin/LinkedinByHand";
import { companionCan, companyPage, type LinkedinAbout } from "../linkedinCompany";
import { LinkedinPageFinder } from "../LinkedinPageFinder";
import { type Laid, laidWords } from "./waitingLinkedin";

const READ_AFTER_MS = 500;

export function WaitingLinkedinPage({ name, value, error, onChange, onRead }: {
  name: string; value: string; error?: string | undefined; onChange: (url: string) => void;
  /** What its page says, to fill in the form with: what it did. */
  onRead: (about: LinkedinAbout) => Laid;
}) {
  const companion = useCompanion();
  const page = companyPage(value);
  const readFor = useRef(page); // the one there as the form opened is not read again by itself
  const [laid, setLaid] = useState<Laid | null>(null);
  const { ask, stop, slow, hand, byHand } = useLinkedinAsk(GIVE_UP_MS.company);
  const read = useMutation({
    mutationFn: (url: string) => ask<LinkedinAbout>("companyAbout", { company_url: url }),
    onSuccess: (about) => { if (about) setLaid(onRead(about)); },
  });
  const can = companion.ready === true && companionCan(companion.version);
  const { mutate, reset } = read;
  useEffect(() => { // another page, or none: what was said of the last one goes
    if (readFor.current !== page) { stop(); reset(); setLaid(null); }
  }, [page, stop, reset]);
  useEffect(() => {
    if (!can || !page || readFor.current === page) return;
    const t = setTimeout(() => { readFor.current = page; mutate(page); }, READ_AFTER_MS);
    return () => { clearTimeout(t); };
  }, [can, page, mutate]);
  const none = laid !== null && Object.keys(laid).length === 0;
  return (
    <>
      <LinkedinPageFinder name={name} value={value} onChange={onChange} pageOnly />
      {error && <p className="error small" role="alert">{error}</p>}
      {read.isPending && !slow && <p className="muted small" role="status">Reading its LinkedIn page…</p>}
      <LinkedinByHand what="company" why={hand ? null : slow ? "slow" : read.isError ? "failed" : null} error={read.error} onHand={byHand} onStop={stop} onRetry={() => { mutate(page); }} />
      {laid && <p className="muted small" role="status">{none ? "Its page says nothing more for the empty fields." : `Filled in from LinkedIn: ${laidWords(laid)}.`} Save to keep it.</p>}
      {can && page && !read.isPending && !laid && !read.isError && (
        <button type="button" className="link small" onClick={() => { readFor.current = page; mutate(page); }}>Fill in the empty fields from its page</button>
      )}
    </>
  );
}
