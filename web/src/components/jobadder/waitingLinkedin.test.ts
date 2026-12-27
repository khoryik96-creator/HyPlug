import { describe, expect, it } from "vitest";

import { BLUEWATER_ABOUT, companyRecord, field, NO_PAGE } from "./waitingFixtures";
import { type Form, openForm } from "./waitingForm";
import { fillFrom, laidWords, sameNamed, searchName, withoutLaid } from "./waitingLinkedin";

const texts = (form: Form) => Object.fromEntries(Object.entries(form).filter(([, b]) => b.text).map(([f, b]) => [f, b.text]));

describe("what a company's LinkedIn page fills in", () => {
  it("fills every field JobAdder left empty, a place as one", () => {
    const { editable } = companyRecord(NO_PAGE);
    const { form, laid } = fillFrom(editable, openForm(editable), BLUEWATER_ABOUT);
    expect(texts(form)).toEqual({ name: "Bluewater Logistics Sdn Bhd", category: "vip_client", website: "https://www.bluewater.example",
      industry: "Transportation, Logistics, Supply Chain and Storage", size: "medium", city: "Klang", country: "MY", about: "Moves goods between ports." });
    expect(laidWords(laid, ["its LinkedIn page"])).toBe("its LinkedIn page, website, industry, size, city, country and about");
  });

  it("never replaces what is there, nor what was emptied here on purpose, nor puts its city beside another country", () => {
    const { editable } = companyRecord(NO_PAGE, { website: "bluewater.example", industry: "Shipping", country: "SG" });
    const fields = editable.map((f) => (f.field === "about" ? field("about", null, { sent: "Old words.", changed: true }) : f));
    const { form, laid } = fillFrom(fields, openForm(fields), BLUEWATER_ABOUT);
    expect(laid).toEqual({ size: "medium" });
    expect(texts(form)).toMatchObject({ website: "bluewater.example", industry: "Shipping", country: "SG" });
    expect(texts(form).city).toBeUndefined();
    expect(texts(form).about).toBeUndefined();
  });

  it("takes out what the last page filled in when another is chosen, not what was typed over it", () => {
    const { editable } = companyRecord(NO_PAGE);
    const { form, laid } = fillFrom(editable, openForm(editable), BLUEWATER_ABOUT);
    const typed = { ...form, about: { text: "Ours.", pick: null, back: false } };
    expect(texts(withoutLaid(typed, laid))).toEqual({ name: "Bluewater Logistics Sdn Bhd", category: "vip_client", about: "Ours." });
  });
});

describe("looking a company up by its name", () => {
  it("leaves out the legal form and brackets, never the whole name", () => {
    expect(["Northwind Trading Sdn. Bhd.", "Harbour (M) Sdn Bhd", "Acme (Malaysia) Pte Ltd", "Contoh Holdings Berhad", "The Limited", "Limited", "Kopi & Co., Ltd.", "PT Maju Tbk"].map(searchName))
      .toEqual(["Northwind Trading", "Harbour", "Acme Malaysia", "Contoh Holdings", "The", "Limited", "Kopi &", "PT Maju"]);
  });

  it("chooses the one company of the very same name by itself, never one of two or a longer name", () => {
    const at = (name: string, n = "1") => ({ url: `https://www.linkedin.com/company/x${n}/`, name, subtitle: "" });
    expect(sameNamed("Harbour (M) Sdn Bhd", [at("Harbour Group"), at("HARBOUR M", "2")])?.name).toBe("HARBOUR M");
    expect(sameNamed("Harbour (M) Sdn Bhd", [at("Harbour Group"), at("Harbour", "2")])?.name).toBe("Harbour");
    expect(sameNamed("Bluewater Logistics Sdn Bhd", [at("Bluewater Logistics"), at("Bluewater Logistics", "2")])).toBeUndefined();
    expect(sameNamed("Bluewater Logistics Sdn Bhd", [at("Bluewater Logistics Asia")])).toBeUndefined();
    expect(sameNamed("Sdn Bhd", [at("Limited")])).toBeUndefined();
  });
});
