import { describe, expect, it } from "vitest";

import type { OwlFound } from "../owl/owlAsks";
import { openAsk, pickOpen } from "./bolaOpen";

const hit = (name: string, id: string, alike = false) => ({ name, detail: "", url: `http://localhost/#/x/${id}`, alike });

describe("openAsk", () => {
  it("reads what to open from the words, typed or spoken, in English or Malay", () => {
    expect(openAsk("open Dana Lim")).toEqual({ q: "Dana Lim", soft: false });
    expect(openAsk("Open Dana Lim.")).toEqual({ q: "Dana Lim", soft: false });
    expect(openAsk("Bola, please open the Northwind company")).toEqual({ q: "Northwind", kind: "Companies", soft: false });
    expect(openAsk("go to Northwind Trading Sdn Bhd")).toEqual({ q: "Northwind Trading Sdn Bhd", soft: false });
    expect(openAsk("take me to Arif Rahman's profile")).toEqual({ q: "Arif Rahman", soft: false });
    expect(openAsk("buka the Senior Auditor job")).toEqual({ q: "Senior Auditor", kind: "Jobs", soft: false });
    expect(openAsk("tolong buka calon Mei Tan")).toEqual({ q: "Mei Tan", kind: "Candidates", named: "calon Mei Tan", soft: false });
    expect(openAsk("can you pull up contact Farah Aziz?")).toEqual({ q: "Farah Aziz", kind: "Contacts", named: "contact Farah Aziz", soft: false });
    expect(openAsk("show me Dana")).toEqual({ q: "Dana", soft: true });
    expect(openAsk("open Dana Lim's CV")).toEqual({ q: "Dana Lim", soft: false });
  });

  it("reads what Whisper writes, commas and all", () => {
    expect(openAsk("Okay, open Dana Lim.")).toEqual({ q: "Dana Lim", soft: false });
    expect(openAsk("Hey, Bola, open Northwind.")).toEqual({ q: "Northwind", soft: false });
    expect(openAsk("Open, Dana Lim.")).toEqual({ q: "Dana Lim", soft: false });
  });

  it("keeps a kind word or a small word that is part of the name", () => {
    expect(openAsk("open Contact Centre Manager")).toEqual({ q: "Centre Manager", kind: "Contacts", named: "Contact Centre Manager", soft: false });
    expect(openAsk("open Client Services Director job")).toEqual({ q: "Client Services Director", kind: "Jobs", soft: false });
    expect(openAsk("open the Page Designer job")).toEqual({ q: "Page Designer", kind: "Jobs", soft: false });
    expect(openAsk("go to the Senior File Clerk role")).toEqual({ q: "Senior File Clerk", kind: "Jobs", soft: false });
    expect(openAsk("open My Cafe Sdn Bhd")).toEqual({ q: "Cafe Sdn Bhd", soft: false });
  });

  it("leaves questions and lists to the AI", () => {
    for (const words of ["Who is Dana?", "open jobs at Northwind", "open jobs", "show me the candidates for Finance Manager", "show me all open jobs", "open", "open the job",
      "show me how many jobs Northwind has", "what did Dana say on the call", "open the candidate with the most years in audit and tax and payroll"]) {
      expect(openAsk(words), words).toBeNull();
    }
  });

  it("leaves a how-to to the AI, with HyPlug's Help (1.242.0)", () => {
    expect(openAsk("show me how to add a job")).toBeNull();
    expect(openAsk("show me how to export placements")).toBeNull();
  });
});

describe("pickOpen", () => {
  const groups: OwlFound[] = [
    { label: "Candidates", hits: [hit("Dana Lim", "c1"), hit("Dana Lima", "c2")] },
    { label: "From JobAdder", hits: [hit("Dana Lim", "ja1")] },
    { label: "Companies", hits: [hit("Dana Lim Holdings", "co1")] },
  ];

  it("opens the record named in full, HyPlug's own before JobAdder's", () => {
    expect(pickOpen(groups, { q: "dana  lim", soft: false }).go?.url).toBe("http://localhost/#/x/c1");
    expect(pickOpen([groups[1] as OwlFound], { q: "Dana Lim", soft: false }).go?.label).toBe("From JobAdder");
  });

  it("opens a record whose own name starts with a kind word", () => {
    const ask = openAsk("open Contact Centre Manager");
    if (!ask) throw new Error("not an open");
    const found: OwlFound[] = [{ label: "Jobs", hits: [hit("Contact Centre Manager", "j1"), hit("Centre Manager", "j2")] }];
    expect(pickOpen(found, ask).go?.url).toBe("http://localhost/#/x/j1");
  });

  it("takes a whole name with or without its leading The", () => {
    const shops: OwlFound[] = [{ label: "Companies", hits: [hit("The Body Shop", "co1"), hit("Body Shop Supplies", "co2")] }];
    expect(pickOpen(shops, { q: "Body Shop", soft: false }).go?.url).toBe("http://localhost/#/x/co1");
  });

  it("opens the only one found, and lists several to choose from", () => {
    expect(pickOpen([{ label: "Jobs", hits: [hit("Senior Auditor", "j1")] }], { q: "Auditor", soft: false }).go?.name).toBe("Senior Auditor");
    const several = pickOpen(groups, { q: "Dana", soft: false });
    expect(several.go).toBeUndefined();
    expect(several.choices.map((h) => h.url)).toEqual(["http://localhost/#/x/c1", "http://localhost/#/x/c2", "http://localhost/#/x/ja1", "http://localhost/#/x/co1"]);
  });

  it("keeps to the kind named", () => {
    expect(pickOpen(groups, { q: "Dana", kind: "Companies", soft: false }).go?.name).toBe("Dana Lim Holdings");
    expect(pickOpen(groups, { q: "Dana", kind: "Candidates", soft: false }).choices).toHaveLength(3);
  });

  it("never opens a name only alike, and a soft ask only a whole name", () => {
    const alike: OwlFound[] = [{ label: "Candidates", hits: [hit("Dana Lim", "c1", true)] }];
    expect(pickOpen(alike, { q: "Dina Lim", soft: false })).toEqual({ choices: [{ ...hit("Dana Lim", "c1", true), label: "Candidates" }] });
    expect(pickOpen([{ label: "Jobs", hits: [hit("Senior Auditor", "j1")] }], { q: "Auditor", soft: true })).toEqual({ choices: [] });
    expect(pickOpen(groups, { q: "Dana Lim", soft: true }).go?.url).toBe("http://localhost/#/x/c1");
  });
});
