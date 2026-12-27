// Finds the company a client's benefits are for (1.256.0), once they are
// known to be benefits and the recruiter may change them. Only the words of
// names are ever sent, to HyPlug's own company search: never the text or its
// figures.
import { api, unwrap } from "../../api/client";
import { type Company, coreOf, fit, type Match, once, pickCompany, wordsOf } from "./benefitsCompany";
import { type Named, namesInFile, namesInFilePassing, namesInHeading, namesInPassing, namesInTyped, namesInWords, namesRuledOut } from "./benefitsNames";
import { wordKind } from "./ordinaryWords";

/**
 * What the card offers: the companies (null: still looking), the one picked,
 * a name HyPlug has no company for, and what went wrong. slip: the name as
 * it was typed, when the one picked is spelt a little otherwise. clear: a
 * company is plainly named, not only the page's.
 */
export type Ask = { choices: Company[] | null; picked: string | null; named?: string; problem?: string; slip?: string; clear?: true };
/**
 * Where names were found: said in the words, or hints in the text or the
 * file's name, each the best first; passing: others in the text or the
 * file's name, that may be the client's; out: said not to be the company.
 */
export type Names = { said: Named[]; hints: string[]; passing?: Named[]; out?: string[]; /** The words read otherwise, looked for first (terms.ts: "GHL Payment Services"). */ first?: Names };
/** The names in the words and in what was pasted with them. */
export const pasteNames = (words: string, text: string): Names => ({ said: namesInWords(words), hints: namesInHeading(text), passing: namesInPassing(text), out: namesRuledOut(words) });
/** The names in a list typed in one message; a whole email put in the box is read as a pasted one is. */
export function typedNames(words: string): Names {
  const said = namesInTyped(words), text = said.length === 0 && words.includes("\n") ? words : "";
  return { said, hints: namesInHeading(text), passing: namesInPassing(text), out: namesRuledOut(words) };
}
/** The names in a file's name, then in its text when that is known. */
export const fileNames = (file: string, text = ""): Names => ({ said: [], hints: [...namesInFile(file), ...namesInHeading(text)], passing: [...namesInFilePassing(file), ...namesInPassing(text)] });

const company = (c: { id: string; name: string; city?: string | null }): Company => ({ id: c.id, name: c.name, ...(c.city ? { detail: c.city } : {}) });
const search = async (q: string, limit = 8): Promise<Company[]> => {
  const { items } = unwrap(await api.GET("/v1/companies", { params: { query: { q, limit } } }));
  return limit < 50 && items.length >= limit ? search(q, 50) : items.map(company); // a full page: the one meant may be past it
};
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

/**
 * Which company the card shows, and which it picks. The words come first (the
 * page's own company is then a second choice), then a name in the text or the
 * file's name, then the page. One is picked only when nothing speaks against
 * it, so one client's benefits do not land on another: a name HyPlug does not
 * know is told, and a name of which something else is said, a second company,
 * or one in the text that is not the page's, picks none.
 */
export async function companyFor({ said, hints, passing = [], out = [], first }: Names, page?: Company): Promise<Ask> {
  if (first) {
    const plainly = await companyFor(first, page);
    if (plainly.clear && !plainly.named) return plainly;
  }
  const withPage = (cs: Company[]) => { const all = once(cs).slice(0, 5); return page && !all.some((c) => c.id === page.id) ? [...all, page] : all.map((c) => (c.id === page?.id ? page : c)); };
  const found = await Promise.all(said.slice(0, 5).map(async (n) => ({ n, m: await findCompany(n, page) })));
  const unknown = found.find(({ n, m }) => !m.sure && !n.exact && (n.cue !== "by" || (n.told && !n.doubt)));
  const sure = (["for", "of", "by"] as const).map((cue) => found.filter(({ n, m }) => m.sure && !n.unsure && n.cue === cue)).find((f) => f.length > 0);
  const maybe = found.filter(({ n, m }) => m.sure && n.unsure).flatMap(({ m }) => m.choices);
  if (sure) {
    const picks = [...new Set(sure.map(({ m }) => m.picked))], choices = withPage([...sure.flatMap(({ m }) => m.choices), ...maybe]);
    // "for Fabrikam, Northwind sent it" or "for Fabrikam and Northwind" (none called Fabrikam), or "Dana sent this" on another's page: they may not be the client.
    if (unknown && (unknown.n.cue === "for" || sure[0]?.n.cue === "by")) return { choices, picked: null, named: unknown.n.name };
    const doubt = page && sure.every(({ n }) => n.doubt) && !picks.includes(page.id), picked = picks.length === 1 && !doubt ? picks[0] ?? null : null;
    const slip = sure.find(({ m }) => m.slip)?.n.name;
    return { choices, picked, clear: true, ...(slip && picked ? { slip } : {}) };
  }
  const alike = [...maybe, ...found.flatMap(({ m }) => (m.sure ? [] : m.choices))];
  if (unknown || alike.some((c) => c.id !== page?.id)) return { choices: withPage(alike), picked: null, ...(unknown ? { named: unknown.n.name } : {}) };
  let strange: string | undefined; // a name in the heading that HyPlug does not know
  const near: Company[] = [];
  for (const name of hints) {
    const m = await findCompany({ name, cue: "by" }, page);
    if (m.sure) return { choices: withPage([...near, ...m.choices]), picked: !strange && (!page || m.picked === page.id) ? m.picked : null, clear: true, ...(strange ? { named: strange } : {}) };
    strange ??= name;
    near.push(...m.choices);
  }
  if (strange && page) return { choices: withPage(near), picked: null, named: strange };
  // Named in passing: enough to ask, unless the page's own company is named too.
  const others = (await Promise.all(passing.map(async (n) => {
    const m = await findCompany(n, page);
    return { n, m, cs: m.choices.filter((c) => m.sure || ["same", "part"].includes(fit(c.name, n.name) ?? "")) }; // "Aina Northwind" has all of Northwind's name
  }))).filter(({ cs }) => cs.length > 0), only = others.length === 1 && !page && others[0]?.n.told && !others[0].m.slip ? others[0].m.picked : null;
  if (others.length > 0 && !others.some(({ cs }) => cs.some((c) => c.id === page?.id))) return { choices: withPage([...near, ...others.flatMap(({ cs }) => cs)]), picked: only };
  if (!page) return { choices: once(near), picked: null, ...(strange ? { named: strange } : {}) };
  return { choices: [page], picked: out.some((n) => fit(n, page.name) !== null && fit(n, page.name) !== "alike") ? null : page.id };
}
