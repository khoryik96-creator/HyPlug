// HyPlug's two company searches (1.256.0), stood in for in tests: look-alikes
// by name (letters in common, as the database measures it) and the search box
// (every word in the name).
import { ok } from "../../test-utils";
import { coreOf } from "./benefitsCompany";

const grams = (s: string) => new Set(s.split(" ").filter(Boolean).flatMap((w) => Array.from({ length: w.length + 1 }, (_, i) => `  ${w} `.slice(i, i + 3))));
const alike = (a: string, b: string) => {
  const x = grams(a), y = grams(b), both = [...x].filter((g) => y.has(g)).length;
  return both / (x.size + y.size - both);
};

/** Answers GET /v1/companies/named-like and GET /v1/companies for these companies (ids comp_0, comp_1…, in these cities); others are refused. */
export function companySearch(names: string[], cities: Partial<Record<string, string>> = {}) {
  const all = names.map((name, i) => ({ id: `comp_${String(i)}`, name, city: cities[name] ?? null, country: "MY", website: null }));
  return (path: string, options?: { params?: { query?: { name?: string; q?: string; limit?: number } } }): Promise<unknown> => {
    const { name = "", q = "", limit = 8 } = options?.params?.query ?? {};
    if (path === "/v1/companies/named-like") {
      const core = coreOf(name);
      const items = all.map((c) => ({ ...c, sameName: coreOf(c.name) === core, how: alike(coreOf(c.name), core) }))
        .filter((c) => c.sameName || c.how >= 0.6).sort((a, b) => Number(b.sameName) - Number(a.sameName) || b.how - a.how).slice(0, 5);
      return Promise.resolve(ok({ items: core ? items : [] }));
    }
    if (path === "/v1/companies") {
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      return Promise.resolve(ok({ items: all.filter((c) => words.length > 0 && words.every((w) => c.name.toLowerCase().includes(w))).slice(0, limit), nextCursor: null }));
    }
    return Promise.reject(new Error(`unexpected GET ${path}`));
  };
}
