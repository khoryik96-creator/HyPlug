// Finds the company a client's benefits are for (1.256.0), once they are
// known to be benefits and the recruiter may change them. Only the words of
// names are ever sent, to HyPlug's own company search: never the text or its
// figures.
import { api, unwrap } from "../../api/client";
import { type Company, coreOf, fit, type Match, pickCompany, wordsOf } from "./benefitsCompany";
import type { Named } from "./benefitsNames";
import { wordKind } from "./ordinaryWords";

/** What the card offers: the companies (null: still looking), the one picked, a name HyPlug has no company for, and what went wrong. */
export type Ask = { choices: Company[] | null; picked: string | null; named?: string; problem?: string };
/** Where names were found: said in the words, or hints in the text or the file's name; each the best first. */
export type Names = { said: Named[]; hints: string[] };

const company = (c: { id: string; name: string; city?: string | null }): Company => ({ id: c.id, name: c.name, ...(c.city ? { detail: c.city } : {}) });
const search = async (q: string, limit = 8): Promise<Company[]> => unwrap(await api.GET("/v1/companies", { params: { query: { q, limit } } })).items.map(company);
const lookalikes = async (name: string): Promise<Company[]> =>
  unwrap(await api.GET("/v1/companies/named-like", { params: { query: { name: name.slice(0, 200) } } })).items.map(company);

/**
 * The companies a name may mean: its look-alikes and HyPlug's search,
 * together. When none fits: its words joined ("Blue Water"), each by itself,
 * and for a slip of the keys each half of its first word, as the slip is in
 * one of them.
 */
export async function findCompany(name: Named, page?: Company): Promise<Match> {
  const core = coreOf(name.name).slice(0, 100);
  if (!core) return { choices: [], picked: null, sure: false };
  const found = (await Promise.all([lookalikes(name.name), search(core)])).flat();
  const now = pickCompany(name, found, page);
  if (now.sure || name.exact) return now;
  const own = wordsOf(core).filter((w) => w.length >= 3 && wordKind(w) === "own"), first = own[0] ?? "", half = Math.ceil(first.length / 2);
  const more = [...(own.length > 1 ? [own.slice(0, 2).join("")] : []), ...(core.includes(" ") ? own.slice(0, 3) : []),
    ...(name.cue !== "by" && first.length >= 5 ? [first.slice(0, half), first.slice(-half)] : [])].filter((q, i, all) => q.length >= 3 && q !== core && all.indexOf(q) === i);
  const wider = (await Promise.all(more.map((q) => search(q, 50)))).flat();
  return pickCompany(name, [...found, ...wider.filter((c) => fit(name.name, c.name) !== null)], page);
}

const once = (cs: Company[]) => cs.filter((c, i) => cs.findIndex((d) => d.id === c.id) === i).slice(0, 5);

/**
 * Which company the card shows, and which it picks. The words come first (the
 * page's own company is then a second choice), then a name in the text or the
 * file's name, then the page. A name said as the company that HyPlug does
 * not know is told, and a name in the text that is not the page's company
 * picks neither, so one client's benefits do not land on another.
 */
export async function companyFor({ said, hints }: Names, page?: Company): Promise<Ask> {
  const withPage = (cs: Company[]) => { const all = once(cs); return page && !all.some((c) => c.id === page.id) ? [...all, page] : all.map((c) => (c.id === page?.id ? page : c)); };
  const found = await Promise.all(said.slice(0, 5).map(async (n) => ({ n, m: await findCompany(n, page) })));
  const unknown = found.find(({ n, m }) => !m.sure && !n.exact && n.cue !== "by");
  const sure = (["for", "of", "by"] as const).map((cue) => found.filter(({ n, m }) => m.sure && n.cue === cue)).find((f) => f.length > 0);
  if (sure) {
    const picks = [...new Set(sure.map(({ m }) => m.picked))], choices = withPage(sure.flatMap(({ m }) => m.choices));
    // "for Fabrikam, Northwind sent it" (none called Fabrikam), or "Dana sent this" on another's page: they may not be the client.
    if (unknown?.n.cue === "for" && sure[0]?.n.cue !== "for") return { choices, picked: null, named: unknown.n.name };
    const doubt = page && sure.every(({ n }) => n.doubt) && !picks.includes(page.id);
    return { choices, picked: picks.length === 1 && !doubt ? picks[0] ?? null : null };
  }
  const alike = found.flatMap(({ m }) => m.choices);
  if (unknown || alike.length > 0) return { choices: withPage(alike), picked: null, ...(unknown ? { named: unknown.n.name } : {}) };
  for (const name of hints) {
    const m = await findCompany({ name, cue: "by" }, page);
    if (m.sure) return { choices: withPage(m.choices), picked: !page || m.picked === page.id ? m.picked : null };
  }
  return page ? { choices: [page], picked: page.id } : { choices: [], picked: null };
}
