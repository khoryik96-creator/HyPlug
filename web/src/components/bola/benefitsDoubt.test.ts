import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { CARDS, DOUBTS, NO_CARDS, PICKED } from "./benefitsDoubtFixtures";
import { COMPANIES, CS } from "./benefitsMessagesFixtures";
import { saysCompany } from "./benefitsNames";
import { companySearch } from "./benefitsSearchFixture";
import { maybeHis, spotPaste, spotTyped } from "./benefitsSpot";
import { LIST, type Way } from "./benefitsWaysFixtures";
import { companyFor, fileNames, pasteNames, typedNames } from "./findBenefitsCompany";

afterEach(() => { vi.restoreAllMocks(); });

const serve = (names: string[]) => vi.spyOn(api, "GET").mockImplementation(companySearch(names, { [CS]: "Singapore" }) as never);
const page = (names: string[], name?: string) => (name ? { id: `comp_${String(names.indexOf(name))}`, name, detail: "the page you are on" } : undefined);
const namesOf = ({ words, text }: Way) => (text ? pasteNames(words, text) : typedNames(words));
/** Whether Bola shows its card, as the chat decides it: for one person's package only when a company is plainly named. */
async function asks(way: Way): Promise<boolean> {
  const { words, text } = way, names = namesOf(way), named = saysCompany(names.said), s = text ? spotPaste(words, text, named) : spotTyped(words);
  if (!s.benefits || !(s.ifCompany || (text && named && maybeHis(words, text)))) return s.benefits;
  serve(COMPANIES);
  const found = await companyFor(names, page(COMPANIES, way.on));
  return !!found.clear && !found.named;
}

describe("a client's benefits that may be another company's: asked, not guessed", () => {
  describe.each(Object.entries(DOUBTS))("%s", (_, ways) => {
    it.each<Way>(ways)("$words $text (on: $on)", async (way) => {
      const agency = way.agency ?? COMPANIES;
      serve(agency);
      const got = await companyFor(namesOf(way), page(agency, way.on));
      expect(got.choices?.find((c) => c.id === got.picked)?.name).toBe(way.company);
      expect(got.named).toBe(way.named);
      if (way.among) expect(got.choices?.map((c) => c.name).sort()).toEqual([...way.among].sort());
    });
  });

  it.each(PICKED)("picks the one plainly named: %s", async (words) => {
    serve(COMPANIES);
    const got = await companyFor(pasteNames(words, LIST));
    expect([got.picked, got.named]).toEqual(["comp_1", undefined]);
  });

  it("tells a company HyPlug does not know from a file's name, and picks the page's own only when the file names no other", async () => {
    serve(COMPANIES);
    const [N, B] = COMPANIES, on = page(COMPANIES, B);
    expect(await companyFor(fileNames("Fabrikam_Employee_Benefits_2027.pdf"), on)).toMatchObject({ picked: null, named: "Fabrikam", choices: [{ name: B }] });
    expect(await companyFor(fileNames("Benefits (Northwind format).pdf"), on)).toMatchObject({ picked: null, choices: [{ name: N }, { name: B }] });
    expect(await companyFor(fileNames("CamScanner 12-20-2026 10.14.pdf"), on)).toEqual({ picked: on?.id, choices: [on] });
  });

  it("says when the one picked is spelt otherwise, and picks it with no such note when it is not", async () => {
    serve(COMPANIES);
    expect(await companyFor(pasteNames("for Nothwind", ""))).toMatchObject({ picked: "comp_0", slip: "Nothwind" });
    expect((await companyFor(pasteNames("for Northwind", ""))).slip).toBeUndefined();
  });
});

describe("a client's benefits, however oddly they are said", () => {
  describe.each(Object.entries(CARDS))("asks: %s", (_, ways) => {
    it.each<Way>(ways)("$words $text", async (way) => { expect(await asks(way)).toBe(true); });
  });
  describe.each(Object.entries(NO_CARDS))("does not ask: %s", (_, ways) => {
    it.each<Way>(ways)("$words $text", async (way) => { expect(await asks(way)).toBe(false); });
  });
});
