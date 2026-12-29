// The people LinkedIn finds by a name at a company, for the contact form's
// search (1.295.0). The companion reads LinkedIn's people search, held to the
// company by LinkedIn's number for it, in the recruiter's own browser: the
// first page of what Find HR reads (its peoplePage), so it works with the
// companion people have. The company's LinkedIn page is the one in HyPlug;
// without one there, the company is looked for by its name, and the recruiter
// says which it is where that is not plain, or where it was taken for another.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import type { PickedCompany } from "./CompanyPicker";
import { companyNumber, type CompanyNumber, isStopped, maybeTheNumber, newStarting } from "./companyNumber";
import { shortName } from "./contactLinkedin";
import { withoutCountry } from "./CountryTag";
import { foundNoPage, type LinkedinWhy } from "./linkedin/byHandWords";
import { GIVE_UP_MS, useLinkedinAsk } from "./linkedin/linkedinAsk";
import { companyPage } from "./linkedinCompany";
import { type LinkedinCompanyFound, plainName } from "./LinkedinPageFinder";
import { companyQuery } from "./ofCompany";

/** The companion that holds a people search to a company by its number alone, whatever LinkedIn's filter bar calls it. */
export const PEOPLE_NEEDS = "1.24.0";

export interface PersonFound { url: string; name: string; title: string; location: string }

// The companion gives only the people whose headline has one of the words asked for, each as a word of its own (of
// Chinese, a part of one). Find HR asks for HR's; here anyone is meant, so these are the words nearly every headline has
// one of: a level ("Senior …", "Head of …"), a field alone ("Procurement"), or what joins them ("… at …", "HR | Talent").
// Someone whose headline has none ("Geologist") is not given, nor said to be left out: so LinkedIn's own search is always
// offered beside the list. The first forty are blanked in the sample kept of a page that could not be read
// (pagesample.js): none of LinkedIn's own words there, such as "People" and "Hiring", which say what changed.
const HEADLINE_WORDS = ("manager,director,executive,officer,lead,leader,senior,assistant,specialist,consultant,engineer,analyst,developer," +
  "designer,admin,administrator,coordinator,supervisor,president,partner,founder,chief,principal,accountant,advisor,counsel,lawyer," +
  "scientist,doctor,trainee,owner,human,talent,recruitment,payroll,rewards,business,sales,marketing,finance,accounts,audit,tax," +
  "treasury,legal,compliance,risk,operations,project,product,procurement,supply,logistics,quality,safety,engineering,technology," +
  "software,data,digital,security,customer,client,corporate,strategy,development,head,associate,recruiter,people,hiring," +
  "ceo,cfo,cto,coo,cio,chro,vp,md,gm,hr,hrbp,it,at,of,and,in,for,the,to,with,&,|,-,–,—,•,·,/,@,:,--,+,di," +
  "理,监,監,管,师,師,员,員,长,長,总,總,问,問,人,官").split(",");
/** The companion takes this much. */
const WORDS_LIMIT = 800;

/** The words asked for in a headline: those nearly every one has, and the company's own name. */
export function headlineWords(company: string): string {
  const words = [...HEADLINE_WORDS];
  for (const w of shortName(company).toLowerCase().split(/[\s,]+/)) {
    if (w && !words.includes(w) && [...words, w].join(",").length <= WORDS_LIMIT) words.push(w);
  }
  return words.join(",");
}

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Those whose name has most of the words typed first, a word of its own ("Dana") before a part of one ("Nordana"): LinkedIn
 * also finds people by what stands in their profile. Nobody is left out: it may know someone by another name (Mike, Michael).
 */
export function nearestFirst(people: PersonFound[], typed: string): PersonFound[] {
  const words = plain(typed).split(/\s+/).filter(Boolean);
  const near = (p: PersonFound) => {
    const name = plain(p.name), own = name.split(/[\s,.()-]+/);
    return words.reduce((sum, w) => sum + (own.includes(w) ? 1 : name.includes(w) ? 0.5 : 0), 0);
  };
  return [...people].sort((x, y) => near(y) - near(x));
}

/** page: the LinkedIn profile in the form. at: the company's page on LinkedIn, where HyPlug has none and it was found before. */
interface Looking { name: string; company: PickedCompany; page: string; at: string; again: boolean }
/** people, at the company as LinkedIn calls it; or which: the companies LinkedIn has, when nothing says which it is. */
type Answer = { at: string; people: PersonFound[] } | { which: LinkedinCompanyFound[] };
/** LinkedIn's companies by the name of one HyPlug has no LinkedIn page of, and the page of the one it is ("" until that is known). */
interface Named { companies: LinkedinCompanyFound[]; page: string }

/** Looks for `query` at `company`. page: the LinkedIn profile in the form, if any (then the search is over). */
export function useContactPeople(query: string, company: PickedCompany | null, page: string) {
  const queryClient = useQueryClient();
  const { ask, stop: letGo, slow, hand, byHand } = useLinkedinAsk(GIVE_UP_MS.search);
  const [named, setNamed] = useState<ReadonlyMap<string, Named>>(new Map()); // by HyPlug's company, while this form is open
  const [wrong, setWrong] = useState(0); // the search (by its time) they said looked at another company
  const numbers = useRef(new Map<string, CompanyNumber>()); // by page
  const usedKept = useRef(false);
  // HyPlug is asked before LinkedIn: a search given up meanwhile has nothing to stop there yet, and must not begin it.
  const running = useRef(newStarting());
  const stop = useCallback(() => { running.current.stopped = true; letGo(); }, [letGo]);

  const search = useMutation({
    mutationFn: async ({ name, company, at, again }: Looking): Promise<Answer | null> => {
      const run = newStarting();
      running.current.stopped = true; // the one before, if it is not done
      running.current = run;
      usedKept.current = false;
      const record = await queryClient.query({ ...companyQuery(company.id), staleTime: 30_000 });
      if (isStopped(run)) return null;
      const inHyplug = companyPage(record.linkedinUrl ?? "");
      let there = inHyplug || at;
      if (!there) {
        let found: { companies: LinkedinCompanyFound[] } | null;
        try {
          found = await ask("companySearch", { name: shortName(record.name).slice(0, 200) || record.name });
        } catch (e) {
          if (!foundNoPage(e)) throw e;
          found = { companies: [] };
        }
        if (!found) return null; // stopped
        const { companies } = found, same = companies.filter((c) => plainName(c.name) === plainName(record.name));
        there = same.length === 1 ? same[0]?.url ?? "" : "";
        setNamed((all) => new Map(all).set(company.id, { companies, page: there }));
        if (!there) return { which: companies };
      }
      const number = (again ? undefined : numbers.current.get(there)) ??
        await companyNumber({ companyId: inHyplug ? company.id : null, linkedinUrl: there, run, withName: true, again, ask });
      if (!number || isStopped(run)) return null;
      numbers.current.set(there, number);
      usedKept.current = number.kept;
      const firm = number.name || record.name;
      const found = await ask<{ people: PersonFound[] }>("peoplePage", {
        company_id: number.id, company_name: firm.slice(0, 200), query: name, keywords: headlineWords(firm), page: 1,
      });
      return found && { at: firm, people: nearestFirst(found.people, name) };
    },
  });

  // Another name or company: what was found for the last one goes (and a search for it still running stops).
  const { reset } = search;
  const about = `${query.trim()}\n${company?.id ?? ""}`;
  const was = useRef(about);
  useEffect(() => {
    if (was.current === about) return;
    was.current = about;
    stop();
    reset();
  }, [about, stop, reset]);
  // A profile put in the form while LinkedIn looks: the companion is free to read that one.
  useEffect(() => { if (page) stop(); }, [page, stop]);

  const known = company ? named.get(company.id) : undefined;
  const chosen = known?.companies.find((c) => c.url === known.page);
  const choosing = !search.isIdle && wrong === search.submittedAt; // which of LinkedIn's companies it is, once more
  const data = choosing ? undefined : search.data ?? undefined; // null: stopped
  const error = choosing ? null : search.error;
  const people = data && "people" in data ? data.people : undefined;
  const settled = page !== "" && search.variables?.page !== page;
  const why: LinkedinWhy | null = hand || settled ? null : slow ? "slow" : error ? "failed" : people?.length === 0 ? "none" : null;
  const look = (at = known?.page ?? "", again = false) => {
    if (company) search.mutate({ name: query.trim().slice(0, 200), company, page, at, again });
  };
  return {
    look: () => { look(); }, stop, why, people, error,
    byHand: () => { stop(); byHand(); },
    busy: search.isPending,
    /** Once it was searched: nothing more needs saying of how it works. */
    searched: !search.isIdle,
    firm: data && "at" in data ? data.at : withoutCountry(company?.name ?? ""),
    which: choosing ? known?.companies : data && "which" in data ? data.which : undefined,
    /** The one of them looked at. */
    chosen,
    /** It is another one, they say: all of them are shown again (which). undefined: HyPlug has the company's page, so that is the one. */
    another: chosen && (people ?? error) ? () => { setWrong(search.submittedAt); } : undefined,
    /** The company LinkedIn has that this one is: its people are looked for at once. */
    choose: (url: string) => {
      if (company) setNamed((all) => new Map(all).set(company.id, { companies: known?.companies ?? [], page: url }));
      look(url);
    },
    /** Once more; a number kept from before that LinkedIn did not take is read from the company's page again. */
    retry: () => { look(undefined, usedKept.current && maybeTheNumber(error?.message ?? "")); },
  };
}
