// Finds the company a client's benefits are for (1.256.0), once they are
// known to be benefits and the recruiter may change them. Only the words of a
// name are ever sent, to HyPlug's own company search: never the text or its
// figures.
import { api, unwrap } from "../../api/client";
import { begins, type Company, coreOf, type Match, type Named, pickCompany } from "./benefitsCompany";

/** What the card offers: the companies (null: still looking), the one picked, a name HyPlug has no company for, and what went wrong. */
export type Ask = { choices: Company[] | null; picked: string | null; named?: string; problem?: string };
/** Where a name was found: said in the words, or a hint in the text or the file's name. */
export type Names = { said: Named; hint: string };

const search = async (q: string): Promise<Company[]> =>
  unwrap(await api.GET("/v1/companies", { params: { query: { q, limit: 8 } } })).items.map((c) => company(c));
const company = (c: { id: string; name: string; city?: string | null }): Company => ({ id: c.id, name: c.name, ...(c.city ? { detail: c.city } : {}) });

/** The companies a name may mean: its look-alikes and HyPlug's search, together; else, for several words, those starting with the first. */
export async function findCompany(name: Named, page?: Company): Promise<Match> {
  const core = coreOf(name.name).slice(0, 100), first = core.split(" ")[0] ?? "";
  if (!core) return { choices: [], picked: null, sure: false };
  const [like, found] = await Promise.all([
    api.GET("/v1/companies/named-like", { params: { query: { name: name.name.slice(0, 200) } } })
      .then((r) => unwrap(r).items.map((c) => ({ ...company(c), sameName: c.sameName }))),
    search(core),
  ]);
  const loose = like.length + found.length === 0 && core.includes(" ") && first.length >= 4 ? (await search(first)).filter((c) => begins(first, c.name)) : [];
  return pickCompany(name, { like, found, loose }, page);
}

/**
 * Which company the card shows, and which it picks. The words come first (the
 * page's own company is then a second choice), then a name in the text or the
 * file's name, then the page. A name in the text that is not the page's
 * company picks neither, so one client's benefits do not land on another.
 */
export async function companyFor({ said, hint }: Names, page?: Company): Promise<Ask> {
  const withPage = (cs: Company[]) => (page && !cs.some((c) => c.id === page.id) ? [...cs, page] : cs.map((c) => (c.id === page?.id ? page : c)));
  if (said.name) {
    const m = await findCompany(said, page);
    if (m.sure) return { choices: withPage(m.choices), picked: m.picked };
    if (said.firm) return { choices: withPage(m.choices), picked: null, named: said.name };
  }
  if (hint) {
    const m = await findCompany({ name: hint, firm: false }, page);
    if (m.sure) return { choices: withPage(m.choices), picked: !page || m.picked === page.id ? m.picked : null };
  }
  return page ? { choices: [page], picked: page.id } : { choices: [], picked: null };
}
