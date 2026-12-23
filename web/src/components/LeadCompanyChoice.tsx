// Leads › Find HR, step 1: which company the lead is. The companies already
// in HyPlug with the same or a similar name, to link the lead to, or the
// lead's company added as a new one (with its LinkedIn page) and linked.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, ApiError, type Company, type Permission, type Schemas, unwrap } from "../api/client";
import { companyKey } from "../api/keys";
import { useCompanion } from "../companion";
import { CompanyExtras, companyExtrasBody, companyExtrasFilled, type CompanyExtraValues, countryIn, useCompanyExtras } from "./CompanyExtras";
import { ErrorMessage } from "./ErrorMessage";
import { GIVE_UP_MS, useLinkedinAsk } from "./linkedin/linkedinAsk";
import { LinkedinByHand } from "./linkedin/LinkedinByHand";
import { companionCan, companyPage, companySlug, type LinkedinAbout, sizeFromLinkedin } from "./linkedinCompany";
import { COMPANY_SIZE } from "../labels";
import { LinkedinPageFinder } from "./LinkedinPageFinder";
import { keepSaved } from "../api/keepSaved";
import { placeFill, placeHeld } from "./companyPlace";

type Lead = Schemas["JobLead"];
/** Which button a link came from, so its error shows beside it: a match's, the LinkedIn page's owner, or the company with the name. */
type LinkFrom = { companyId: string; from: string };

export function LeadCompanyChoice({ lead, permissions, onLinked, onSaved }: {
  lead: Lead; permissions: Permission[]; onLinked: (companyId: string) => void;
  /** The lead as saved, or read again after a failed link, so trying again sends its current version. */
  onSaved?: (lead: Lead) => void;
}) {
  const queryClient = useQueryClient();
  const canLink = permissions.includes("leads:manage");
  const canAdd = canLink && permissions.includes("companies:create");
  const matches = useQuery({
    queryKey: ["companies", "named-like", lead.companyName],
    queryFn: async () => unwrap(await api.GET("/v1/companies/named-like", { params: { query: { name: lead.companyName } } })).items,
  });
  const [name, setName] = useState(lead.companyName);
  // The lead's own LinkedIn company page (the "in" beside its company), read for the new company's details (1.168.1).
  const [linkedin, setLinkedin] = useState(() => (lead.companyLinkedinUrl ? companyPage(lead.companyLinkedinUrl) : ""));
  const [addAnyway, setAddAnyway] = useState(false);
  // The company fields the agency made mandatory (Country, say), the country guessed from where the job is.
  const needed = useCompanyExtras();
  const [extras, setExtras] = useState<CompanyExtraValues>(() => ({ text: { country: countryIn(lead.location) } }));
  // Added already, then the link failed: trying again only links it (its name and page are kept).
  const [created, setCreated] = useState<Company | null>(null);
  // A company in HyPlug has the LinkedIn page chosen, under another name.
  const [pageOwner, setPageOwner] = useState<{ page: string; id: string; name: string } | null>(null);

  // The page's details (industry, size, website, headquarters, about), read by the companion once it is known.
  const companion = useCompanion();
  const canRead = companion.ready === true && companionCan(companion.version);
  const [fromLinkedin, setFromLinkedin] = useState<{ page: string; about: LinkedinAbout } | null>(null);
  const asked = useLinkedinAsk(GIVE_UP_MS.company);
  const readPage = useMutation({
    mutationFn: async (page: string) => ({ page, about: await asked.ask<LinkedinAbout>("companyAbout", { company_url: page }) }),
    onSuccess: ({ page, about }) => {
      if (!about || companyPage(linkedin) !== page) return; // stopped, or another page chosen meanwhile
      setFromLinkedin({ page, about });
      const read: Record<string, string> = { website: about.website, size: sizeFromLinkedin(about.size) ?? "", about: about.about.slice(0, 4000) };
      // A field is filled when empty, or replaced when an earlier page's read filled it (review of 1.170.1: a page
      // typed in reads partway first): what the person typed themselves stays.
      const before = filledFromPage.current;
      // What this read fills; its place once worked out below (placeHeld), as the next read must replace it.
      filledFromPage.current = { ...read, city: before.city ?? "", country: before.country ?? "" };
      setExtras((x) => {
        const text = { ...x.text };
        for (const [f, v] of Object.entries(read)) {
          const was = (text[f] ?? "").trim();
          if (!was || was === before[f]) text[f] = v;
        }
        // Its city and country as one place (1.240.0): the country guessed from the job's location goes with it, so a
        // company in "Tampa, Florida" is never based in "Tampa, Malaysia" because its ad was found in Malaysia.
        const now = { city: text.city ?? "", country: text.country ?? "" };
        const place = placeFill(now, before, about.headquarters);
        if (place) {
          Object.assign(text, place);
          const held: Record<string, string> = { ...filledFromPage.current };
          delete held.city; delete held.country;
          filledFromPage.current = { ...held, ...placeHeld(now, before, place) };
        }
        return { ...x, text };
      });
      if (about.name && (name === lead.companyName || name === before.name)) setName(about.name.slice(0, 200));
      filledFromPage.current.name = about.name.slice(0, 200);
    },
  });
  // What the last page read filled in, or the country guessed from where the job is: replaced like an empty field.
  const filledFromPage = useRef<Record<string, string>>({ country: countryIn(lead.location) });
  const page = companyPage(linkedin);
  /** What LinkedIn gave that is not asked for as mandatory: saved with the new company too. */
  const fromPage = (): Partial<Schemas["CompanyCreate"]> => {
    if (!fromLinkedin || fromLinkedin.page !== page) return {};
    const t = extras.text;
    const pick = (f: "website" | "city" | "about") => (!needed.includes(f) && t[f]?.trim() ? { [f]: t[f].trim() } : {});
    return {
      ...pick("website"), ...pick("city"), ...pick("about"),
      ...(!needed.includes("size") && t.size ? { size: t.size as Schemas["CompanySize"] } : {}),
      ...(!needed.includes("country") && t.country ? { country: t.country } : {}),
      ...(fromLinkedin.about.industry ? { industryHint: fromLinkedin.about.industry.slice(0, 200) } : {}),
      ...(t.website?.trim() ? { fillFromWebsite: true } : {}),
    };
  };

  const linkTo = async (companyId: string) => {
    try {
      const saved = unwrap(await api.PATCH("/v1/job-leads/{jobLeadId}", { params: { path: { jobLeadId: lead.id } }, body: { version: lead.version, companyId } }));
      onSaved?.(saved);
      onLinked(saved.companyId ?? companyId);
    } catch (e) {
      // Changed since it was read (its status, say), even where the list's filter hides it: read again, so trying again can work.
      if (onSaved) {
        try {
          onSaved(unwrap(await api.GET("/v1/job-leads/{jobLeadId}", { params: { path: { jobLeadId: lead.id } } })));
        } catch { /* the link's own error is the one shown */ }
      }
      throw e;
    } finally {
      // Linked, or changed since it was read (its status, say): the list read again, so trying again can work.
      void queryClient.invalidateQueries({ queryKey: ["job-leads"] });
    }
  };
  const link = useMutation({ mutationFn: async ({ companyId }: LinkFrom) => { await linkTo(companyId); } });
  const linkError = (from: string) => (link.variables?.from === from ? <ErrorMessage error={link.error} /> : null);
  const add = useMutation({
    mutationFn: async () => {
      let target = created;
      if (!target) {
        const page = companyPage(linkedin);
        const slug = companySlug(page);
        const owner = slug ? unwrap(await api.GET("/v1/companies", { params: { query: { linkedinCompany: slug, limit: 1 } } })).items[0] : undefined;
        if (owner) {
          setPageOwner({ page, id: owner.id, name: owner.name });
          return;
        }
        target = unwrap(await api.POST("/v1/companies", { body: { name: name.trim(), fromLeads: true, ...(page ? { linkedinUrl: page } : {}), ...fromPage(), ...companyExtrasBody(extras, needed) } }));
        setCreated(target);
        void keepSaved(queryClient, companyKey(target.id), target);
        void queryClient.invalidateQueries({ queryKey: ["companies"] });
      }
      await linkTo(target.id);
    },
  });
  const busy = link.isPending || add.isPending;
  const items = matches.data ?? [];
  // Once added, the form stays (with why the link failed) even though the company now has the same name.
  // The lookup failed: adding stays possible (a company with the name is still refused by the server).
  const showAdd = created !== null || addAnyway || (!matches.isPending && !items.some((m) => m.sameName));
  const duplicateOf = add.error instanceof ApiError && add.error.code === "COMPANY_DUPLICATE_NAME" ? add.error.details.existingCompanyId : undefined;
  // Kept once linking to it fails, so "Link the lead to that one" stays to try again beside its error.
  const existing = typeof duplicateOf === "string" ? duplicateOf : link.variables?.from === "existing" && link.isError ? link.variables.companyId : undefined;
  const pageWrong = linkedin.trim() !== "" && companyPage(linkedin) === "";
  // A page changed while another is read: that read stops at once, so the right one is read next.
  const { stop } = asked;
  const { reset: resetRead } = readPage;
  useEffect(() => { if (readPage.isPending && readPage.variables !== page) { stop(); resetRead(); } }, [page, readPage.isPending, readPage.variables, stop, resetRead]);
  // The page is read only while a new company is being added (review of 1.170.1: never for one already in HyPlug),
  // once typing has paused.
  const wantRead = canLink && canAdd && showAdd && created === null;
  useEffect(() => {
    if (!wantRead || !canRead || !page || fromLinkedin?.page === page || readPage.isPending || readPage.variables === page) return undefined;
    const t = setTimeout(() => { readPage.mutate(page); }, 600);
    return () => { clearTimeout(t); };
  }, [wantRead, canRead, page, readPage.isPending]); // eslint-disable-line react-hooks/exhaustive-deps -- once for each page there
  const samePage = pageOwner && pageOwner.page === companyPage(linkedin) ? pageOwner : null;

  return (
    <div className="lead-hr-step" role="group" aria-label="Which company is it?">
      <h4>1 · Which company is it?</h4>
      {!canLink && <p className="muted small">Linking a lead to a company needs the permission to manage leads.</p>}
      <ErrorMessage error={matches.error}>
        <button type="button" className="doc-btn" disabled={matches.isFetching} onClick={() => { void matches.refetch(); }}>Try again</button>
      </ErrorMessage>
      {matches.isPending && <p className="muted small">Looking for it in HyPlug…</p>}
      {matches.isSuccess && items.length === 0 && <p className="muted small">No company in HyPlug has this name or one like it.</p>}
      {items.length > 0 && (
        <ul className="lead-hr-matches">
          {items.map((m) => (
            <li key={m.id}>
              <div>
                <strong>{m.name}</strong>
                <div className="muted small">in HyPlug · {m.sameName ? "same name" : "similar name"}{m.city ? ` · ${m.city}` : ""}</div>
              </div>
              {canLink && <button type="button" className="doc-btn primary" disabled={busy} aria-label={`This one: ${m.name}`}
                onClick={() => { link.mutate({ companyId: m.id, from: `match:${m.id}` }); }}>This one</button>}
              {linkError(`match:${m.id}`)}
            </li>
          ))}
        </ul>
      )}
      {canLink && !showAdd && matches.isSuccess && (
        <button type="button" className="link small" onClick={() => { setAddAnyway(true); }}>None of these: add it as a new company</button>
      )}
      {canLink && showAdd && (canAdd ? (
        <form className="lead-hr-new" aria-label="New company" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <h4>{created ? `${created.name} is added to HyPlug` : `Add ${name.trim() || lead.companyName} as a new company`}</h4>
          {created && <p className="muted small">The lead is not linked to it yet.</p>}
          <label className="field">Name
            <input required maxLength={200} value={created ? created.name : name} disabled={busy || created !== null} onChange={(e) => { setName(e.target.value); }} />
          </label>
          <LinkedinPageFinder name={name} value={created ? (created.linkedinUrl ?? "") : linkedin} onChange={setLinkedin} disabled={busy || created !== null} auto
            onSearch={() => { if (readPage.isError) asked.byHand(); }} />
          {!created && readPage.isPending && !asked.slow && <p className="muted small" role="status"><span className="spinner" aria-hidden="true" /> Reading its LinkedIn page…</p>}
          {!created && fromLinkedin?.page === page && (
            <p className="small lead-hr-linkedin" role="status">
              <b>From LinkedIn:</b> {[fromLinkedin.about.industry, extras.text.size ? COMPANY_SIZE[extras.text.size as Schemas["CompanySize"]] : "",
                extras.text.website, fromLinkedin.about.headquarters].filter(Boolean).join(" · ") || "nothing more on its page"}
            </p>
          )}
          <LinkedinByHand what="company" why={created || !page || asked.hand ? null : asked.slow ? "slow" : readPage.isError ? "failed" : null} error={readPage.error}
            onHand={asked.byHand} onStop={asked.stop} onRetry={() => { readPage.mutate(page); }} />
          {!created && <CompanyExtras needed={needed} values={extras} onChange={setExtras} disabled={busy} idPrefix={`lead-${lead.id}`} />}
          {samePage && (
            <div className="warning small" role="status">
              <p>{samePage.name} in HyPlug has this LinkedIn page.</p>
              <button type="button" className="doc-btn" disabled={busy} onClick={() => { link.mutate({ companyId: samePage.id, from: "page" }); }}>Link the lead to {samePage.name}</button>
              {linkError("page")}
            </div>
          )}
          <ErrorMessage error={add.error} fields />
          {existing !== undefined && (
            <>
              <button type="button" className="doc-btn" disabled={busy} onClick={() => { add.reset(); link.mutate({ companyId: existing, from: "existing" }); }}>Link the lead to that one</button>
              {linkError("existing")}
            </>
          )}
          <div className="row">
            <button type="submit" className="primary" disabled={busy || !name.trim() || pageWrong || samePage !== null || (!created && !companyExtrasFilled(extras, needed))}>
              {add.isPending ? (created ? "Linking…" : "Adding…") : created ? `Link to ${created.name}` : "Add and link"}
            </button>
          </div>
        </form>
      ) : <p className="muted small">Adding a company needs the permission to create companies.</p>)}
    </div>
  );
}
