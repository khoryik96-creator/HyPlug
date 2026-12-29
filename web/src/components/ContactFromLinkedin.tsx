// On a new contact's form: their LinkedIn profile fills in their name and job
// title, and offers the companies in HyPlug that may be where they work. It is
// read by itself as soon as a profile's link is in the box (1.212.1: no Fill
// in from LinkedIn button to click), once per link. When LinkedIn cannot show
// it, the form is filled in by hand (LinkedinByHand).
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, unwrap } from "../api/client";
import { useCompanion } from "../companion";
import { linkedinDates } from "../labels";
import { type CompanyMatch, companiesFor, nameParts, profilePage, type ProfileRead, roleAt } from "./contactLinkedin";
import { companionLacks } from "./linkedin/byHandWords";
import { GIVE_UP_MS, useLinkedinAsk } from "./linkedin/linkedinAsk";
import { LinkedinByHand } from "./linkedin/LinkedinByHand";
import { companyPage } from "./linkedinCompany";
import type { PickedCompany } from "./CompanyPicker";

/** The companion that reads a contact's name and roles. */
const PROFILE_NEEDS = "1.3.0";

/** A company's LinkedIn page in HyPlug; null when it has none, or HyPlug cannot look it up just now. */
async function linkedinOf(companyId: string): Promise<string | null> {
  try {
    return unwrap(await api.GET("/v1/companies/{companyId}", { params: { path: { companyId } } })).linkedinUrl ?? null;
  } catch {
    return null; // as for a company without one: what LinkedIn gave is used all the same, not called its failure
  }
}

export function ContactFromLinkedin({ url, company, onRead, onCompany, update = false, title = "" }: {
  url: string;
  /** A contact in HyPlug: Update from LinkedIn, on a click (a new contact's profile is read by itself). */
  update?: boolean;
  /** With update: the job title in the form. One typed while LinkedIn is read stays. */
  title?: string;
  company: PickedCompany | null;
  /** What to fill in: only what is empty is filled by the form. */
  onRead: (fill: { firstName: string; lastName: string; title: string; linkedinUrl: string }) => void;
  onCompany: (c: PickedCompany) => void;
}) {
  const companion = useCompanion();
  const lacks = companionLacks(companion, PROFILE_NEEDS);
  const able = companion.ready === true && !lacks;
  const page = profilePage(url);
  const asked = useLinkedinAsk(GIVE_UP_MS.contact);
  const [last, setLast] = useState<{ link: string; profile: ProfileRead } | null>(null);
  const read = last?.link === page ? last.profile : null; // another person's is not shown beside the link there now
  const [matches, setMatches] = useState<CompanyMatch[] | null>(null);
  const [at, setAt] = useState<string | null>(null); // the chosen company's LinkedIn page
  const titleThen = useRef<string | null>(null); // as Update from LinkedIn was pressed, until an answer comes (Try again keeps it)
  const [kept, setKept] = useState(false); // the title typed since

  const reading = useMutation({
    mutationFn: async (link: string) => {
      const profile = await asked.ask<ProfileRead>("profile", { url: link });
      if (!profile) return null; // stopped
      // Opened at a company: their role there (they may hold several).
      return { profile, linkedin: company ? await linkedinOf(company.id) : null };
    },
    onSuccess: (done, link) => {
      if (!done || link !== page) return; // stopped, or another link is there now
      setLast({ link, profile: done.profile }); setAt(done.linkedin);
      const role = roleAt(done.profile.roles, done.linkedin);
      const typed = update && title !== titleThen.current && title !== role?.title;
      titleThen.current = null;
      setKept(typed);
      onRead({ ...nameParts(done.profile.name), title: typed ? "" : role?.title ?? "", linkedinUrl: link });
      // Their company in HyPlug, offered beside what was read: not found, the form goes on without it.
      if (role) void companiesFor(role).then(setMatches, () => undefined);
    },
  });
  const busy = reading.isPending;
  const fill = () => { setMatches(null); titleThen.current ??= title; reading.mutate(page); };

  // Read once per link, a moment after the last key, so a link being typed is not read half-way.
  const readFor = useRef("");
  useEffect(() => {
    if (update || !page || !able || readFor.current === page) return;
    const t = setTimeout(() => { readFor.current = page; fill(); }, 500);
    return () => { clearTimeout(t); };
  }, [page, able, update]); // eslint-disable-line react-hooks/exhaustive-deps -- fill reads the form as it is then
  // The link taken out or changed while it is read: that read stops, so it never fills in someone no longer there.
  const { stop } = asked;
  const { reset } = reading;
  useEffect(() => {
    if (!reading.isPending || reading.variables === page) return;
    stop();
    reset();
    readFor.current = "";
  }, [page, reading.isPending, reading.variables, stop, reset]);

  const say = !page || asked.hand ? null : update && lacks ? null : lacks ?? (asked.slow ? "slow" : reading.isError ? "failed" : null);
  const role = read ? roleAt(read.roles, at) : undefined;
  const elsewhere = !!company && !!at && !!role && companyPage(at) !== role.company_url;
  return (
    <div className="full from-linkedin">
      {update && page && able && (
        <button type="button" className="pill-btn" disabled={busy} onClick={fill}>{busy ? "Reading LinkedIn…" : "Update from LinkedIn"}</button>
      )}
      {busy && !update && !asked.slow && <span className="muted small" aria-live="polite">Reading their LinkedIn profile…</span>}
      {update && page && lacks && (
        <span className="muted small">{lacks === "missing"
          ? <>Install the HyPlug LinkedIn companion to fill this in from their profile: <a href="#/companion">set it up</a>.</>
          : <>Update the LinkedIn companion to 1.3 to fill in from LinkedIn: <a href="#/companion">download it again</a>.</>}</span>
      )}
      <LinkedinByHand what="contact" why={say} error={reading.error} onHand={asked.byHand} onStop={asked.stop} onRetry={fill} />
      {able && page && !busy && asked.hand && !update && <button type="button" className="link small" onClick={fill}>Fill it in from LinkedIn after all</button>}
      {read && (
        <div className="linkedin-read" role="status">
          {role
            ? <span>LinkedIn: <strong>{role.title || "a role"}</strong> at <strong>{role.company_name}</strong> since {linkedinDates(role.since)}</span>
            : read.roles_unread
              ? <span className="warning">LinkedIn shows a current role, but HyPlug could not read it for sure: look at their Experience and type it in.</span>
              : <span className="muted">LinkedIn shows no current role.</span>}
          {update && role?.title && <span className="muted small">{kept ? "The job title you typed meanwhile stays." : "Job title updated from LinkedIn: Save to keep it."}</span>}
          {elsewhere && <span className="warning small">Not at {company.name} on LinkedIn now: check before adding them here.</span>}
          {matches && !company && (matches.length > 0
            ? <span className="row">Their company: {matches.slice(0, 4).map((m) => (
              <button key={m.id} type="button" className="doc-btn" onClick={() => { onCompany({ id: m.id, name: m.name }); }}>
                {m.name}{m.samePage ? " (same LinkedIn page)" : ""}
              </button>
            ))}</span>
            : <span className="muted small">No company in HyPlug matches {role?.company_name}: add it under Companies first.</span>)}
        </div>
      )}
    </div>
  );
}
