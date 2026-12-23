import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { chosenBy, coreOf, fit } from "./benefitsCompany";
import { B, BENEFITS, CK, COMPANIES, CS, type Message, N } from "./benefitsMessagesFixtures";
import { namesInTyped, namesInWords } from "./benefitsNames";
import { companySearch } from "./benefitsSearchFixture";
import { SAID, TYPED, type Way } from "./benefitsWaysFixtures";
import { companyFor, fileNames, findCompany, type Names, pasteNames, typedNames } from "./findBenefitsCompany";

const NAMES = ["88 Wingtip Sdn Bhd", "4X Malaysia Sdn Bhd", "Z Mobile Sdn Bhd", "Space Contoso Sdn Bhd", "Ace Tailspin Bhd", "Palace Lucerne Hotels", "Proseware Group Berhad",
  "Proseware Holdings Sdn Bhd", "Proseware Foods Bhd", "Contoh Dental Group", "Fabrikam Foods Sdn Bhd", "Northwind Trading Sdn Bhd", "Northwind Logistics (M) Sdn Bhd",
  "Bluewater Logistics", "Trey & Co", "Adatum Hijau Freight Sdn Bhd", "Danau Foods Sdn Bhd"];
const serve = (names: string[]) => vi.spyOn(api, "GET").mockImplementation(companySearch(names, { [CS]: "Singapore" }) as never);
const page = (names: string[], name?: string) => (name ? { id: `comp_${String(names.indexOf(name))}`, name, detail: "the page you are on" } : undefined);
const said = (name: string): Names => ({ said: [{ name, cue: "for" }], hints: [] });

afterEach(() => { vi.restoreAllMocks(); });

/** Where a message names its company, as the chat reads it. */
const namesOf = ({ kind, words = "", text = "", file = "" }: Pick<Message, "kind" | "words" | "text" | "file">): Names =>
  kind === "typed" ? typedNames(words) : file ? fileNames(file, text) : pasteNames(words, text);

describe("which company benefits are for", () => {
  it.each(BENEFITS)("$id", async (m) => {
    serve(COMPANIES);
    const got = await companyFor(namesOf(m), page(COMPANIES, m.on));
    expect(got.choices?.find((c) => c.id === got.picked)?.name).toBe(m.company);
    expect(got.named).toBe(m.named);
    if (m.among) expect(got.choices?.map((c) => c.name).sort()).toEqual([...m.among].sort());
  });

  describe.each(Object.entries({ ...SAID, ...TYPED }))("%s", (_, ways) => {
    it.each<Way>(ways)("$words (on: $on)", async ({ words, text, on, company, named, among, agency = COMPANIES }) => {
      serve(agency);
      const got = await companyFor(namesOf({ kind: text ? "paste" : "typed", words, text }), page(agency, on));
      expect(got.choices?.find((c) => c.id === got.picked)?.name).toBe(company);
      expect(got.named).toBe(named);
      if (among) expect(got.choices?.map((c) => c.name).sort()).toEqual([...among].sort());
    });
  });

  it("offers the page's own company second when the words name another, and picks neither when only the text does", async () => {
    serve(COMPANIES);
    const on = page(COMPANIES, B);
    const words = await companyFor(said("Northwind"), on);
    expect(words.choices?.map((c) => c.name)).toEqual([N, B]);
    expect(words.picked).toBe(page(COMPANIES, N)?.id);
    const text = await companyFor({ said: [], hints: [N] }, on);
    expect(text.choices?.map((c) => c.name)).toEqual([N, B]);
    expect(text.picked, "one client's benefits must not land on another").toBeNull();
  });

  it("offers the page's company, unpicked, for a name HyPlug does not know, and picks it when no company is named", async () => {
    serve(NAMES);
    const on = page(NAMES, "Trey & Co");
    expect(await companyFor(said("Fabrikam Industries"), on)).toMatchObject({ choices: [{ name: "Fabrikam Foods Sdn Bhd" }, on], picked: null, named: "Fabrikam Industries" });
    expect(await companyFor({ said: namesInWords("Dana sent this"), hints: [] }, on), "Dana is not Danau Foods").toEqual({ choices: [on], picked: on?.id });
  });

  it("picks neither when two companies are named, nor one in passing when the client is another HyPlug does not know", async () => {
    serve(COMPANIES);
    const both = await companyFor({ said: namesInWords("Northwind and Bluewater"), hints: [] });
    expect([both.choices?.map((c) => c.name), both.picked]).toEqual([[N, B], null]);
    expect(await companyFor({ said: namesInWords("for Fabrikam, Siti from Northwind sent it"), hints: [] })).toMatchObject({ choices: [{ name: N }], picked: null, named: "Fabrikam" });
  });

  it("sends only the words of the name, never a figure from the list", async () => {
    const get = serve(NAMES);
    const sent = () => (get.mock.calls as unknown as [string, { params: { query: { name?: string; q?: string } } }][]).map(([path, o]) => [path, o.params.query]);
    await companyFor({ said: namesInTyped("Adatum Hijau Freight Sdn Bhd - AL 14d, MC 14d, GHS RM250, basic RM9,500"), hints: [] });
    expect(sent()).toEqual([["/v1/companies/named-like", { name: "Adatum Hijau Freight Sdn Bhd" }], ["/v1/companies", { q: "adatum hijau freight", limit: 8 }]]);
    get.mockClear();
    await companyFor({ said: namesInTyped("Fabrikom gives basic RM9,500, AL 14, MC 14, GHS RM250, bonus 2 months for Arif Rahman"), hints: [] });
    expect(sent().length).toBeGreaterThan(2);
    expect(JSON.stringify(sent().map(([, q]) => (q as { name?: string; q?: string }).name ?? (q as { q?: string }).q))).not.toMatch(/\d/);
  });
});

describe("a name matched with the agency's companies", () => {
  const cases: [string, string | null, number?][] = [
    ["88 Wingtip", "88 Wingtip Sdn Bhd"], ["4X", "4X Malaysia Sdn Bhd"], ["Z Mobile", "Z Mobile Sdn Bhd"], ["ace", "Ace Tailspin Bhd"], ["Proseware", null, 3], ["proseware foods", "Proseware Foods Bhd"],
    ["Fabrikam Industries", null, 1], ["Northwind Trdaing", "Northwind Trading Sdn Bhd"], ["water", null, 0], ["Trey & Co", "Trey & Co"], ["Northwind Logistics Sdn. Bhd.", "Northwind Logistics (M) Sdn Bhd"], ["Sdn Bhd", null, 0],
    ["blue log", null], ["Palace Lucerne Hotel", "Palace Lucerne Hotels"], ["Fabrikam Malaysia", "Fabrikam Foods Sdn Bhd"],
  ];
  it.each(cases)("%s: %s", async (name, want, choices) => {
    serve(NAMES);
    const m = await findCompany({ name, cue: "for" });
    expect(m.choices.find((c) => c.id === m.picked)?.name ?? null).toBe(want);
    if (choices !== undefined) expect(m.choices).toHaveLength(choices);
  });

  it("sets legal forms, case and dots aside", () => {
    expect(coreOf("NORTHWIND TRADING SDN. BHD.")).toBe("northwind trading");
    expect(coreOf("Northwind Logistics (M) Sdn Bhd")).toBe("northwind logistics");
  });

  it.each([
    ["Contoso Medical Centre", "Contoso Medical Centre Sdn Bhd", "same"], ["Blue Water Logistics", B, "same"], ["Northwind Malaysia", N, "part"], ["Contoso Medical", "Contoso Medical Centre Sdn Bhd", "part"],
    ["Bluewatr", B, "slip"], ["Contoh Logsitik", CK, "slip"], ["Southwind", N, "other"], ["Contoso", "Contosa Berhad", "other"], ["Northwind Singapore", N, "abroad"], ["Northwind Pte Ltd", "Northwind (M) Sdn Bhd", "abroad"], ["Northwind Sdn Bhd", N, "part"], ["Contoh Dental", CK, "alike"], ["Contoso Medical", "Contoso Berhad", "alike"], ["Dana", "Danau Foods Sdn Bhd", "begins"], ["Medical Centre", "Contoso Medical Centre Sdn Bhd", null], ["Fabrikam", N, null],
  ])("%s and %s: %s", (name, company, how) => { expect(fit(name, company)).toBe(how); });

  it("knows a choice of the card by its name or its city", () => {
    const choices = [{ id: "a", name: CK, detail: "Klang" }, { id: "b", name: CS, detail: "Singapore" }];
    expect(chosenBy("singapore", choices)?.id).toBe("b");
    expect(chosenBy("Contoh Logistik", choices)?.id).toBe("a");
    expect(chosenBy("Contoh", choices)).toBeUndefined();
  });
});
