// Company › Find HR: its people in HR on LinkedIn, read by the companion in
// the recruiter's own browser, a page at a time (country, job titles and
// pages chosen here). Who is a contact already, or may be (the same or a
// similar name, anywhere in the agency), is shown with their email, and the
// list can be narrowed to them (or to the new) to go through first; chosen
// people are added as contacts (their email guessed from colleagues', then
// verified like every new address). A click on a name opens the profile.
// While a search runs its page is kept as it was left when you go elsewhere,
// its tab orange until the search ends (1.204.0); closing that tab stops it.
// It searches by the company's saved LinkedIn page (LinkedIn's number for the
// company: the one HyPlug keeps, else read from the page, companyNumber.ts),
// and from the click on Find HR people it always ends with the search or a
// message (1.240.0, FindHRStart).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useContext, useEffect, useState } from "react";

import { api, ApiError, type Company, type Schemas, unwrap } from "../api/client";
import { companionAtLeast, companionCall, operationId, useCompanion } from "../companion";
import { linkedinDates } from "../labels";
import { PlusIcon } from "./ActionIcons";
import { ErrorMessage } from "./ErrorMessage";
import { ApolloConnectionDialog, ApolloLookupDialog, useHRApollo } from "./FindHRApollo";
import { ApolloEmailAction } from "./FindHRApolloRow";
import { HRGuess, HRMatch, HRMatchFilter, type HRShow, shownUnder, workEmailKnown } from "./FindHRMatch";
import { companyNumber, maybeTheNumber, newStarting } from "./companyNumber";
import { activeRuns, newRun, type Run, runScan, splitName, type Starting, stopRun, stopStarting } from "./findHrRun";
import { FindHRByPageNote, FindHRNeedsPage, FindHRNobody, FindHRStarting } from "./FindHRStart";
import { PageContext, useHoldPage, whenDropped } from "./keptPages";
import { companyPage } from "./linkedinCompany";

type Scan = Schemas["HrScan"];
type Person = Schemas["HrScanPerson"];
const COUNTRIES: [Schemas["HrCountry"], string][] = [["MY", "Malaysia"], ["SG", "Singapore"], ["ID", "Indonesia"], ["PH", "Philippines"],
  ["TH", "Thailand"], ["VN", "Vietnam"], ["HK", "Hong Kong"], ["TW", "Taiwan"], ["CN", "China"], ["JP", "Japan"], ["KR", "South Korea"],
  ["IN", "India"], ["AU", "Australia"], ["NZ", "New Zealand"], ["AE", "United Arab Emirates"], ["GB", "United Kingdom"], ["US", "United States"]];
const DEFAULT_KEYWORDS = "talent acquisition, recruiter, recruitment, human resources, HR, people and culture";
const NEEDS = "1.2.0";
const newer = (v: string | null) => companionAtLeast(v, NEEDS);

/** What a page kept for its search says on its record's tab. */
export const FINDING = "Finding HR people on LinkedIn";

export const hrScanKey = (companyId: string) => ["hr-scan", companyId] as const;

/** `compact` lays it out for a narrow side panel (a lead's Find HR); it works the same. `canSavePage`: the company's LinkedIn page may be saved here. */
export function FindHR({ company, canCreate, canUseApollo, compact = false, canSavePage = false }: {
  company: Company; canCreate: boolean; canUseApollo: boolean; compact?: boolean; canSavePage?: boolean;
}) {
  const queryClient = useQueryClient();
  const companion = useCompanion();
  const key = hrScanKey(company.id);
  const scan = useQuery({ queryKey: key, queryFn: async () => unwrap(await api.GET("/v1/companies/{companyId}/hr-scan", { params: { path: { companyId: company.id } } })).scan });
  const [form, setForm] = useState({ country: "MY", keywords: DEFAULT_KEYWORDS, pages: 3 });
  const [editing, setEditing] = useState(false);
  const apollo = useHRApollo(canUseApollo);
  const [showApollo, setShowApollo] = useState(false);
  const [apolloPerson, setApolloPerson] = useState<Person | null>(null);
  const [sent, setSent] = useState<Record<string, number>>({}); // Apollo lookups sent from here, by profile: their rows show them going
  const [filter, setFilter] = useState<HRShow>("everyone");
  // A run goes on while another tab of the company is shown; shown again here, it is picked up.
  const [running, setRunning] = useState<Run | null>(() => activeRuns.get(company.id) ?? null);
  const [note, setNote] = useState(() => activeRuns.get(company.id)?.note ?? "");
  const [starting, setStarting] = useState<Starting | null>(null); // a search being started
  const [reading, setReading] = useState(false); // by opening the company's LinkedIn page: its number is not kept, or old
  const [error, setError] = useState<unknown>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [showHidden, setShowHidden] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [datesAt, setDatesAt] = useState<{ done: number; of: number } | null>(null);
  const [tried, setTried] = useState<string[]>([]);
  // A search going on keeps its page (on this tab) when you go elsewhere: its record's tab is orange meanwhile.
  useHoldPage(running ? FINDING : null, "busy");
  const at = useContext(PageContext)?.key;
  useEffect(() => (at === undefined ? undefined : whenDropped(at, () => { const r = activeRuns.get(company.id); if (r) stopRun(r); })), [at, company.id]);
  useEffect(() => {
    if (!running && !starting) return;
    const t = setInterval(() => {
      setNow(Date.now());
      if (!running) return;
      if (!activeRuns.has(company.id)) setRunning(null); // it ended while this tab was not shown
      else setNote(running.note);
    }, 1000);
    return () => { clearInterval(t); };
  }, [running, starting, company.id]);

  const s = scan.data ?? null;
  const page = companyPage(company.linkedinUrl ?? "");
  const show = (next: Scan) => { queryClient.setQueryData(key, next); };

  const go = async (from: Scan) => {
    const run = newRun(setNote);
    activeRuns.set(company.id, run);
    setRunning(run); setError(null); setNow(run.started);
    try { await runScan(from, run, show); } catch (e) { setError(e); } finally { activeRuns.delete(company.id); setRunning(null); setNote(""); }
  };
  // While the company's LinkedIn page is opened that shows (FindHRStarting), until the search runs or a message
  // says why not. again: the last search, which found nobody or stopped, once more with the number read from the page now.
  const start = async (again: Scan | null = null) => {
    const st = newStarting();
    setStarting(st); setReading(false); setError(null); setNow(st.started);
    try {
      const id = await companyNumber({ companyId: company.id, linkedinUrl: page, run: st, withName: true, again: again !== null, onRead: () => { setReading(true); } });
      if (!id) return; // stopped
      const country = again ? again.country : form.country;
      const fresh = unwrap(await api.PUT("/v1/companies/{companyId}/hr-scan", { params: { path: { companyId: company.id } }, body: {
        linkedinCompanyId: id.id, linkedinCompanyName: id.name || company.name, linkedinCompanyUrl: page, pages: again ? again.pages : form.pages,
        keywords: again ? again.keywords : form.keywords.split(",").map((k) => k.trim()).filter(Boolean),
        ...(country ? { country: country as Schemas["HrCountry"] } : {}),
      } }));
      show(fresh); setEditing(false); setPicked([]); // saved even if stopped meanwhile: shown as it is, to resume
      if (st.stopped) return;
      setStarting(null);
      await go(fresh);
    } catch (e) { if (!st.stopped) setError(e); } finally { setStarting((x) => (x === st ? null : x)); }
  };

  const people = s?.people ?? [];
  const listed = people.filter((p) => showHidden || !p.hidden);
  const visible = listed.filter((p) => shownUnder(filter, p));
  const choosable = visible.filter((p) => !p.contactId);
  const chosen = people.filter((p) => picked.includes(p.url));
  const toggle = (p: Person) => { if (!p.contactId) setPicked((x) => (x.includes(p.url) ? x.filter((u) => u !== p.url) : [...x, p.url])); };

  // Read already: their dates (or that they left) are known. Clicking again after a
  // failure carries on from the person it stopped at, not from the first.
  // A profile read that found no dates counts too (read again only after reopening the page).
  const datesRead = (p: Person) => p.joined !== null || p.left !== null || p.current !== null || tried.includes(p.url);
  const dates = useMutation({
    mutationFn: async () => {
      if (!s) return;
      const todo = chosen.filter((p) => !datesRead(p));
      setDatesAt({ done: 0, of: todo.length });
      for (const [i, p] of todo.entries()) {
        const r = await companionCall<{ joined: string; left: string; current: boolean | null }>("employment",
          { operation_id: operationId(), url: p.url, company_url: page, company_id: s.linkedinCompanyId });
        show(unwrap(await api.POST("/v1/companies/{companyId}/hr-scan/joined", { params: { path: { companyId: company.id } },
          body: { url: p.url, current: r.current, joined: r.joined || null, left: r.left || null } })));
        setTried((t) => [...t, p.url]);
        setDatesAt({ done: i + 1, of: todo.length });
      }
    },
    onSettled: () => { setDatesAt(null); },
  });
  // A person as a contact, with their likely email (checked with their mail server once saved, like every new address).
  // The guess is sent with the contact, so a refused guess makes no contact without it. When `strict`, that is an
  // error; adding several, the contact is made without it and the rest go on.
  const addContact = async (p: Person, strict = false) => {
    // Found by Find HR, so HR: tagged with the hr role (unless the agency removed it from its roles).
    const body = { companyId: company.id, ...splitName(p.name), title: p.title.slice(0, 200) || null, linkedinUrl: p.url };
    const create = (b: typeof body & { email?: string }) => api.POST("/v1/contacts", { body: { ...b, role: "hr" } }).then(unwrap).catch((e: unknown) => {
      if (e instanceof ApiError && e.code === "VALIDATION_FAILED") return api.POST("/v1/contacts", { body: b }).then(unwrap);
      throw e;
    });
    if (!p.emailGuess) return create(body);
    return create({ ...body, email: p.emailGuess.email }).catch((e: unknown) => {
      if (strict || !(e instanceof ApiError)) throw e;
      return create(body);
    });
  };
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: key });
    await queryClient.invalidateQueries({ queryKey: ["contacts"] });
  };
  const add = useMutation({
    mutationFn: async () => {
      for (const p of chosen.filter((x) => !x.contactId)) {
        await addContact(p);
        setPicked((x) => x.filter((u) => u !== p.url)); // added: not again if a later one fails
      }
    },
    onSuccess: () => { setPicked([]); },
    onSettled: refresh, // those added show as contacts, even after a failure
  });
  // From the Apollo window: try the free guess first, on their contact here (or a new one).
  // Only on a new contact, or their own contact here without an address: never a second contact
  // for a profile that has one elsewhere (Add skips them too), never in place of an address.
  const guessable = (p: Person) => !p.match || p.match.kind !== "profile" || (p.match.sameCompany && !p.match.email);
  const tryGuess = async (p: Person) => {
    const own = p.match?.kind === "profile" && p.match.sameCompany ? p.match.contactId : null;
    if (!own) await addContact(p, true);
    else if (p.emailGuess) {
      const c = unwrap(await api.GET("/v1/contacts/{contactId}", { params: { path: { contactId: own } } }));
      unwrap(await api.PATCH("/v1/contacts/{contactId}", { params: { path: { contactId: own } }, body: { version: c.version, email: p.emailGuess.email } }));
    }
    await refresh();
    setApolloPerson(null);
  };

  if (!page) return <FindHRNeedsPage company={company} canSavePage={canSavePage} />;
  const settings = !s || editing;
  const since = running?.started ?? starting?.started;
  const seconds = since ? Math.max(0, Math.round((now - since) / 1000)) : 0;
  return (
    <section className={`panel find-hr${compact ? " compact" : ""}`} aria-label="Find HR">
      <div className="row spread">
        {/* In a side panel its own title says it already: only the link to the page. */}
        {compact ? <a className="muted small" href={page} target="_blank" rel="noreferrer">{company.name} on LinkedIn ↗</a>
          : <h3>Find HR <a className="muted small" href={page} target="_blank" rel="noreferrer">on LinkedIn ↗</a></h3>}
        <div className="row">
          {s && !settings && !running && !starting && canCreate && <button type="button" className="doc-btn" onClick={() => { setEditing(true); }}><PlusIcon /> New search</button>}
          {canUseApollo && <button type="button" className="doc-btn" onClick={() => { setShowApollo(true); }}>Apollo</button>}
        </div>
      </div>
      {companion.ready === false && <p className="warning">Install and connect the LinkedIn companion (Settings › LinkedIn companion) to search.</p>}
      {companion.ready && !newer(companion.version) && <p className="warning">Update the LinkedIn companion to {NEEDS} to search.</p>}
      {companion.ready && newer(companion.version) && <FindHRByPageNote version={companion.version} />}
      {settings && canCreate && (
        <form className="hr-settings" onSubmit={(e) => { e.preventDefault(); void start(); }}>
          <label className="field">Country
            <select value={form.country} onChange={(e) => { setForm({ ...form, country: e.target.value }); }}>
              <option value="">Anywhere</option>
              {COUNTRIES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          </label>
          <label className="field grow">Job titles (comma between)
            <input value={form.keywords} maxLength={600} onChange={(e) => { setForm({ ...form, keywords: e.target.value }); }} />
          </label>
          <label className="field">Pages per search
            <select value={form.pages} onChange={(e) => { setForm({ ...form, pages: Number(e.target.value) }); }}>
              {[1, 2, 3, 5, 10].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <div className="row">
            <button type="submit" disabled={!companion.ready || !newer(companion.version) || !!running || !!starting}>{starting ? "Starting…" : "Find HR people"}</button>
            {s && !starting && <button type="button" className="link" onClick={() => { setEditing(false); }}>Cancel</button>}
          </div>
        </form>
      )}
      {starting && reading && <FindHRStarting name={company.name} seconds={seconds} onStop={() => { stopStarting(starting); setStarting(null); }} />}
      {s && !settings && (
        <div className={`hr-status ${running ? "running" : s.status}`} role="status">
          <span>
            {running
              ? <>Reading search {String((s.next?.query ?? 0) + 1)} of {String(s.queries.length)}, page {String(s.next?.page ?? 1)} · {people.length} found</>
              : s.status === "done" ? <>Done · {String(s.pagesRead)} {s.pagesRead === 1 ? "page" : "pages"} read · {people.length} found</>
                : s.status === "stopped" ? <>Stopped at search {String((s.next?.query ?? 0) + 1)}, page {String(s.next?.page ?? 1)}: {s.error} · {people.length} kept</>
                  : <>Paused at search {String((s.next?.query ?? 0) + 1)}, page {String(s.next?.page ?? 1)} · {people.length} found</>}
            <span className="muted"> · {s.countryName ?? "Anywhere"} · {s.pages} {s.pages === 1 ? "page" : "pages"} per search</span>
          </span>
          {running && <span className="studio-timer">{seconds}s</span>}
          {running && <button type="button" className="doc-btn" onClick={() => { stopRun(running); }}>Stop</button>}
          {!running && !starting && s.status !== "done" && canCreate && <button type="button" className="doc-btn primary" disabled={!companion.ready || !newer(companion.version)} onClick={() => { void go(s); }}>Resume</button>}
        </div>
      )}
      {note && <p className="muted small" role="status">{note}</p>}
      <ErrorMessage error={error ?? scan.error ?? dates.error ?? add.error} fields />
      {s && people.length > 0 && <>
        <div className="choose-row">
          <span className="choose" role="group" aria-label="Choose">
            <span className="choose-label" aria-hidden="true">Choose</span>
            <span className="segmented">
              <button type="button" className={choosable.length > 0 && choosable.every((p) => picked.includes(p.url)) ? "on" : undefined}
                onClick={() => { setPicked(choosable.map((p) => p.url)); }}>All {String(choosable.length)}</button>
              <button type="button" className={picked.length === 0 ? "on" : undefined} onClick={() => { setPicked([]); }}>None</button>
            </span>
          </span>
          <HRMatchFilter people={listed} show={filter} onShow={setFilter} />
          {picked.length > 0 && canCreate && <>
            <button type="button" disabled={dates.isPending || !!running || chosen.every(datesRead)} onClick={() => { dates.mutate(); }}>{dates.isPending ? (datesAt ? `Reading dates… ${String(datesAt.done)} of ${String(datesAt.of)}` : "Reading dates…")
              : `Joining dates (${String(chosen.filter((p) => !datesRead(p)).length)})`}</button>
            <button type="button" className="primary" disabled={add.isPending} onClick={() => { add.mutate(); }}>{add.isPending ? "Adding…" : `Add ${String(picked.length)} as contacts`}</button>
          </>}
        </div>
        <div className="table-scroll">
          <table className="hr-people">
            <thead><tr><th>Person</th><th>Fit</th><th>Joined</th><th>In HyPlug</th></tr></thead>
            <tbody>
              {visible.map((p) => (
                <tr key={p.url} className={`${picked.includes(p.url) ? "picked" : ""}${p.contactId ? " have" : ""}`} aria-selected={picked.includes(p.url)}
                  onClick={() => { toggle(p); }}>
                  <td>
                    <a className="hr-name" href={p.url} target="_blank" rel="noreferrer" onClick={(e) => { e.stopPropagation(); }}>{p.name}</a>
                    <div className="muted small">{p.title}{p.location ? ` · ${p.location}` : ""}</div>
                  </td>
                  <td className={`hr-tier t${p.tier}`} title="A: recruitment and HR leads · B: HR managers and partners · C: other HR roles">{p.tier}</td>
                  <td className="nowrap">{p.joined ? linkedinDates(p.joined) : p.current === false ? <span className="muted">left {linkedinDates(p.left)}</span> : <span className="muted">—</span>}</td>
                  <td><div className="hr-in-cell">
                    <div>
                      <HRMatch person={p} />
                      {p.emailGuess && p.current !== false && !workEmailKnown(p) && <HRGuess guess={p.emailGuess} />}
                    </div>
                    {/* No Apollo credit for a work email HyPlug has already. */}
                    {canUseApollo && apollo.data && apollo.data.state !== "disabled" && p.current !== false && (!workEmailKnown(p) || p.url in sent) &&
                      <ApolloEmailAction companyId={company.id} person={p} sentAt={sent[p.url]} onOpen={() => { setApolloPerson(p); }} />}
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
          {visible.length === 0 && filter !== "everyone" && <p className="muted small">No one {filter === "in" ? "in HyPlug" : filter === "maybe" ? "who may be in HyPlug" : "new"} here.</p>}
        </div>
        {people.some((p) => p.hidden) && (
          <button type="button" className="link small" onClick={() => { setShowHidden(!showHidden); }}>
            {showHidden ? "Hide former staff and interns" : `${String(people.filter((p) => p.hidden).length)} hidden: former staff and interns · Show`}
          </button>
        )}
      </>}
      {showApollo ? <ApolloConnectionDialog connection={apollo} onClose={() => { setShowApollo(false); }} />
        : apolloPerson && <ApolloLookupDialog key={apolloPerson.url} companyId={company.id} companyName={s?.linkedinCompanyName ?? company.name} person={apolloPerson}
          onClose={() => { setApolloPerson(null); }}
          onUseGuess={canCreate && guessable(apolloPerson) ? () => tryGuess(apolloPerson) : undefined}
          onUnlock={(fresh) => { setSent((x) => (!fresh && apolloPerson.url in x ? x : { ...x, [apolloPerson.url]: Date.now() })); }}
          openConnection={() => { setShowApollo(true); }} />}
      {s && people.length === 0 && !starting && (s.status === "done" || (s.status === "stopped" && !running && !settings && maybeTheNumber(s.error ?? ""))) &&
        <FindHRNobody scan={s} page={page} canCheck={!settings && canCreate && companion.ready === true && newer(companion.version)} onAgain={() => { void start(s); }} />}
    </section>
  );
}
