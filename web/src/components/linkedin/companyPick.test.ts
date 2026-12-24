import { describe, expect, it } from "vitest";

import { formFromCompany } from "../companyFormState";
import { fillEmpty, laidBy, pickedWords, takeOut } from "./companyPick";

const empty = { ...formFromCompany(null), name: "Contoh Logistik" };
const about = { company_url: "", name: "Contoh Logistik Sdn Bhd", industry: "", size: "51-200 employees", website: "https://www.contoh.example.com/", headquarters: "Shah Alam, Selangor", about: "Lorries." };

describe("a company in HyPlug whose LinkedIn page is picked", () => {
  it("the same website written another way is not something else", () => {
    const had = { ...empty, website: "contoh.example.com", about: "LORRIES. " };
    expect(fillEmpty(had, about)).toMatchObject({ filled: ["size", "city", "country"], left: [], form: { website: "contoh.example.com", name: "Contoh Logistik" } });
  });

  it("LinkedIn silent on a box is not something else either", () => {
    expect(fillEmpty({ ...empty, size: "small", website: "contoh.example.com" }, { ...about, size: "", website: "", headquarters: "", about: "" }))
      .toMatchObject({ filled: [], left: [] });
  });

  it("a city Update from LinkedIn would keep too is not said to be replaced by it", () => {
    const zurich = { ...about, headquarters: "Zurich, Zurich" };
    expect(fillEmpty({ ...empty, size: "small", city: "Shah Alam", country: "MY" }, zurich).left, "LinkedIn names no country: Malaysia stays, and its city").toEqual(["size"]);
    expect(fillEmpty({ ...empty, city: "Klang", country: "MY" }, about).left).toEqual(["city"]);
    expect(fillEmpty({ ...empty, city: "Klang", country: "MY" }, { ...about, headquarters: "Singapore" }).left).toEqual(["city", "country"]);
  });

  it("taken out again, what stood there comes back, also after an update, and a city typed since keeps its country", () => {
    const picked = fillEmpty(empty, about).form;
    const updated = { ...picked, size: "large" as const };
    const laid = laidBy(laidBy({}, empty, picked), picked, updated);
    expect(takeOut(updated, laid)).toEqual(empty);
    expect(takeOut({ ...updated, city: "Klang", about: "Vans." }, laid)).toEqual({ ...empty, city: "Klang", country: "MY", about: "Vans." });
  });

  it("says what was filled in and what was left", () => {
    expect(pickedWords(["size"], [])).toBe("Filled in from LinkedIn: size. Save to keep it.");
    expect(pickedWords([], ["website", "city"])).toBe("Its LinkedIn page is in; nothing else was filled in. Save to keep it. LinkedIn says something else for website and city: left as they are. “Update from LinkedIn” replaces them.");
  });
});
