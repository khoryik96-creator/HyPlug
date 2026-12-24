import { describe, expect, it } from "vitest";

import { type Category, namesOf, spoken } from "./names";

/** "Industry": ["Subindustry", "Subindustry | its other names, …"]. */
function catalogue(tree: Record<string, string[]>): Category[] {
  const item = (id: string, words: string, parentId?: string): Category => {
    const [label = "", others = ""] = words.split(" | ");
    return { id, label: label.replace("(retired) ", ""), aliases: others ? others.split(", ") : [], retired: label.startsWith("(retired)"), candidateCount: 0, companyCount: 0, ...(parentId ? { parentId } : {}) };
  };
  return Object.entries(tree).flatMap(([root, subs]) => [item(root, root), ...subs.map((s) => item(`${root}/${s.split(" | ")[0] ?? ""}`, s, root))]);
}
const shorts = (tree: Record<string, string[]>) => {
  const items = catalogue(tree), names = namesOf(items);
  return items.filter((i) => i.parentId).map((i) => { const n = names.get(i.id); return n?.apart ? `${n.short} (${n.apart})` : n?.short; });
};

describe("short names of the industries", () => {
  it("leaves out what only says the industry again: its name, or a word nearly all its subindustries start with", () => {
    expect(shorts({
      "Financial Services": ["FSI – Banking", "FSI – Insurance", "FSI - Fintech"],
      "Industrial/Manufacturing": ["Industrial/Manufacturing – Packaging", "Chemicals – Agriculture"],
      "Digital & E-Commerce": ["Digital – Gaming", "E-Commerce", "Media – Agency"],
    })).toEqual(["Banking", "Insurance", "Fintech", "Packaging", "Chemicals – Agriculture", "Digital – Gaming", "E-Commerce", "Media – Agency"]);
  });
  it("keeps what tells: one subindustry alone, a dash with nothing after it, names of one word", () => {
    expect(shorts({ Energy: ["Oil – Upstream"], Retail: ["Retail –", "Retail - Fashion", "Luxury"], 小売: ["小売 – 食品", "小売 – 衣料"] }))
      .toEqual(["Oil – Upstream", "Retail –", "Fashion", "Luxury", "食品", "衣料"]);
  });
  it("never gives two the same name: in one industry they keep their full ones, elsewhere the industry stands beside them", () => {
    expect(shorts({
      Finance: ["FSI – Banking", "FSI – Insurance", "FSI – Other", "FSI – Audit", "Banking"],
      Technology: ["Tech – Other", "Tech – Hardware", "Technology – Retail"],
      Retail: ["Shops"],
    })).toEqual(["FSI – Banking", "Insurance", "Other (Finance)", "Audit", "Banking", "Tech – Other", "Tech – Hardware", "Retail (Technology)", "Shops"]
      .map((s) => (s === "Tech – Other" ? expect.stringMatching(/Other/) as string : s === "Other (Finance)" ? expect.stringMatching(/^Other/) as string : s)));
    const names = namesOf(catalogue({ Technology: ["Technology – Retail"], Retail: ["Shops"] }));
    expect(names.get("Retail")?.apart, "the industry of that name says so too").toBe("whole industry");
    expect([spoken(names.get("Technology/Technology – Retail")), spoken(names.get("Retail/Shops")), spoken(undefined)]).toEqual(["Retail, Technology", "Shops", "Removed category"]);
  });
  it("offers what is not retired, nor in a retired industry; what a record has keeps its name", () => {
    const names = namesOf(catalogue({ FMCG: ["FMCG – Tobacco", "(retired) FMCG – Snacks"], "(retired) Print": ["Papers"] }));
    expect([names.roots.map((n) => n.short), names.under("FMCG").map((n) => n.short), names.find("snacks"), names.find("papers")]).toEqual([["FMCG"], ["Tobacco"], [], []]);
    expect(names.get("FMCG/(retired) FMCG – Snacks")).toMatchObject({ short: "Snacks", retired: true, path: "FMCG / FMCG – Snacks" });
  });
});

describe("finding an industry by what is typed", () => {
  const names = namesOf(catalogue({
    "Digital & E-Commerce": ["E-Commerce", "Digital – Gaming"],
    FMCG: ["FMCG – Food & Beverage | restaurants, catering", "FMCG – Household"],
    "Industrial/Manufacturing": ["Industrial/Manufacturing – Paper/Package/Printing", "Industrial/Manufacturing – Plastic/Rubber", "Industrial/Manufacturing – Automotive"],
    "Information Technology & Services": ["Tech – ERP/CRM | SAP, Oracle", "Tech – Hardware"],
    "Hospitality": ["Hotels"],
    "Café & Bakery": [],
  }));
  const first = (typed: string) => names.find(typed)[0]?.short;
  it.each([
    ["packaging", "Paper/Package/Printing"], ["printing", "Paper/Package/Printing"], ["plastics", "Plastic/Rubber"], ["ecommerce", "Digital & E-Commerce"], ["e commerce", "Digital & E-Commerce"],
    ["f&b", "Food & Beverage"], ["fb", "Food & Beverage"], ["IT", "Information Technology & Services"], ["sap", "ERP/CRM"], ["catering", "Food & Beverage"],
    ["household fmcg", "Household"], ["FMCG - food", "Food & Beverage"], ["cafe", "Café & Bakery"], ["the hotels", "Hotels"],
  ])("%s finds %s first", (typed, found) => { expect(first(typed)).toBe(found); });
  it("puts the word itself, or more of it, before a longer word that starts the same, whatever the alphabet says", () => {
    const some = namesOf(catalogue({ Property: ["Property – Hospitality", "Property – Homes"], Health: ["Hospitals/Nursing", "Clinics"], "Information Technology": ["IT Outsourcing"] }));
    const found = (typed: string) => some.find(typed).map((n) => n.short);
    expect([found("hospital"), found("hospitals"), found("hospit"), found("it")])
      .toEqual([["Hospitals/Nursing", "Hospitality"], ["Hospitals/Nursing", "Hospitality"], ["Hospitality", "Hospitals/Nursing"], ["Information Technology", "IT Outsourcing"]]);
  });
  it("finds an industry's subindustries by the industry's own name, after the industry itself", () => {
    expect(names.find("manufacturing").map((n) => n.short)).toEqual(["Industrial/Manufacturing", "Automotive", "Paper/Package/Printing", "Plastic/Rubber"]);
  });
  it("finds nothing for what fits nothing, or has no letter", () => { expect([names.find("zzz"), names.find(" / ")]).toEqual([[], []]); });
});
