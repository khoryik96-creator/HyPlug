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
    expect(openAsk("tolong buka calon Mei Tan")).toEqual({ q: "Mei Tan", kind: "Candidates", soft: false });
    expect(openAsk("can you pull up contact Farah Aziz?")).toEqual({ q: "Farah Aziz", kind: "Contacts", soft: false });
    expect(openAsk("show me Dana")).toEqual({ q: "Dana", soft: true });
  });

  it("leaves questions and lists to the AI", () => {
    for (const words of ["Who is Dana?", "open jobs at Northwind", "show me all open jobs", "open", "open the job",
      "show me how many jobs Northwind has", "what did Dana say on the call", "open the candidate with the most years in audit and tax and payroll"]) {
      expect(openAsk(words), words).toBeNull();
    }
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
