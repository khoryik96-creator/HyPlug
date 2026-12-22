import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { begins, coreOf, type Named, nameInFile, nameInHeading, nameInTyped, nameInWords, replyToAsk } from "./benefitsCompany";
import { BENEFITS, COMPANIES, type Message } from "./benefitsMessagesFixtures";
import { companyFor, findCompany } from "./findBenefitsCompany";
import { companySearch } from "./benefitsSearchFixture";

const NAMES = ["99 Speedmart Sdn Bhd", "3M Malaysia Sdn Bhd", "U Mobile Sdn Bhd", "Space Matrix Sdn Bhd", "Ace Hardware Bhd", "Palace Hotels", "Maju Group Berhad",
  "Maju Holdings Sdn Bhd", "Maju Foods Bhd", "Contoh Dental Group", "Fabrikam Foods Sdn Bhd", "Northwind Trading Sdn Bhd", "Northwind Logistics (M) Sdn Bhd",
  "Bluewater Logistics", "Tan & Co", "Pelita Hijau Freight Sdn Bhd", "Danau Foods Sdn Bhd"];
const serve = (names: string[]) => vi.spyOn(api, "GET").mockImplementation(companySearch(names) as never);
const idOf = (names: string[], name: string) => `comp_${String(names.indexOf(name))}`;
const firm = (name: string): Named => ({ name, firm: true });

afterEach(() => { vi.restoreAllMocks(); });

/** Where a message names its company, as the chat reads it. */
const namesOf = (m: Message) => ({
  said: m.kind === "typed" ? nameInTyped(m.words ?? "") : nameInWords(m.words ?? ""),
  hint: m.file ? nameInFile(m.file) || nameInHeading(m.text ?? "") : nameInHeading(m.text ?? ""),
});

describe("which company benefits are for", () => {
  it.each(BENEFITS)("$id", async (m) => {
    serve(COMPANIES);
    const page = m.on ? { id: idOf(COMPANIES, m.on), name: m.on, detail: "the page you are on" } : undefined;
    const got = await companyFor(namesOf(m), page);
    expect(got.choices?.find((c) => c.id === got.picked)?.name).toBe(m.company);
    expect(got.named).toBe(m.named);
    if (m.among) expect(got.choices?.map((c) => c.name).sort()).toEqual([...m.among].sort());
  });

  it("offers the page's own company second when the words name another, and picks neither when only the text does", async () => {
    serve(COMPANIES);
    const page = { id: idOf(COMPANIES, "Bluewater Logistics"), name: "Bluewater Logistics" };
    const words = await companyFor({ said: firm("Northwind"), hint: "" }, page);
    expect(words.choices?.map((c) => c.name)).toEqual(["Northwind Trading Sdn Bhd", "Bluewater Logistics"]);
    expect(words.picked).toBe(idOf(COMPANIES, "Northwind Trading Sdn Bhd"));
    const text = await companyFor({ said: { name: "", firm: false }, hint: "Northwind Trading Sdn Bhd" }, page);
    expect(text.choices?.map((c) => c.name)).toEqual(["Northwind Trading Sdn Bhd", "Bluewater Logistics"]);
    expect(text.picked, "one client's benefits must not land on another").toBeNull();
  });

  it("offers the page's company, unpicked, for a name HyPlug does not know, and picks it when no name is said for sure", async () => {
    serve(NAMES);
    const page = { id: idOf(NAMES, "Tan & Co"), name: "Tan & Co" };
    expect(await companyFor({ said: firm("Fabrikam Industries"), hint: "" }, page)).toMatchObject({ choices: [{ name: "Fabrikam Foods Sdn Bhd" }, page], picked: null, named: "Fabrikam Industries" });
    expect(await companyFor({ said: nameInWords("Dana sent this"), hint: "" }, page), "Dana is not Danau Foods").toEqual({ choices: [page], picked: page.id });
  });

  it("sends only the words of the name, never a figure from the list", async () => {
    const get = serve(NAMES);
    await companyFor({ said: nameInTyped("Pelita Hijau Freight Sdn Bhd - AL 14d, MC 14d, GHS RM250, basic RM9,500"), hint: "" });
    const sent = (get.mock.calls as unknown as [string, { params: { query: object } }][]).map(([path, o]) => [path, o.params.query]);
    expect(sent).toEqual([["/v1/companies/named-like", { name: "Pelita Hijau Freight Sdn Bhd" }], ["/v1/companies", { q: "pelita hijau freight", limit: 8 }]]);
  });
});

describe("a name matched with the agency's companies", () => {
  const cases: [string, string | null, number?][] = [
    ["99 Speedmart", "99 Speedmart Sdn Bhd"], ["3M", "3M Malaysia Sdn Bhd"], ["U Mobile", "U Mobile Sdn Bhd"], ["ace", "Ace Hardware Bhd"], ["Maju", null, 3], ["maju foods", "Maju Foods Bhd"],
    ["Fabrikam Industries", null, 1], ["Northwind Trdaing", "Northwind Trading Sdn Bhd"], ["water", null, 1], ["Tan & Co", "Tan & Co"], ["Northwind Logistics Sdn. Bhd.", "Northwind Logistics (M) Sdn Bhd"], ["Sdn Bhd", null, 0],
  ];
  it.each(cases)("%s: %s", async (name, want, choices) => {
    serve(NAMES);
    const m = await findCompany(firm(name));
    expect(m.choices.find((c) => c.id === m.picked)?.name ?? null).toBe(want);
    if (choices !== undefined) expect(m.choices).toHaveLength(choices);
  });

  it("sets legal forms, case and dots aside", () => {
    expect(coreOf("NORTHWIND TRADING SDN. BHD.")).toBe("northwind trading");
    expect(coreOf("Northwind Logistics (M) Sdn Bhd")).toBe("northwind logistics");
    expect(begins("blue log", "Bluewater Logistics")).toBe(true);
    expect(begins("blue log", "Bluewater Logistics", true), "whole words").toBe(false);
  });
});

describe("the company's name, found", () => {
  it.each<[string, string, boolean]>([
    ["put into ATS for 99 speedmart", "99 speedmart", true], ["please parse this into hyplug for Bluewater Logistics, thanks", "Bluewater Logistics", true], ["Bluewater Logistics Sdn Bhd's perks", "Bluewater Logistics Sdn Bhd", true],
    ["2027 perks for bluewater", "bluewater", true], ["ini benefit Bluewater", "Bluewater", false], ["U Mobile perks", "U Mobile", true], ["tolong isi untuk Bluewater", "Bluewater", true], ["Tan & Co benefits", "Tan & Co", true],
    ["fill these benefits", "", false], ["from HR this morning", "", false], ["latest one", "", false], ["E1 to E4 only", "", false], ["benefits of my client Maju Foods in Johor", "Maju Foods", false],
  ])("in the words with a paste: %s", (words, name, sure) => { expect(nameInWords(words)).toEqual({ name, firm: sure }); });

  it.each([
    ["Northwind Trading gives 16 days leave, medical up to RM1.5k, dental 300", "Northwind Trading"], ["benefits for bluewater al14 mc14 hosp60", "bluewater"], ["please add to Bluewater: birthday leave, WFH 2 days", "Bluewater"],
    ["Bluewater Logistics 14 days AL 14 days MC, GHS GPA", "Bluewater Logistics"], ["Bluewater\nAL 14\nMC 14\nGHS", "Bluewater"], ["can you put AL 14, MC 14, GHS, dental RM300 into Bluewater?", "Bluewater"],
    ["AL 14, MC 14, GHS, dental RM300 for bluewater", "bluewater"], ["AL 14, MC 14, GHS, dental RM300", ""],
  ])("in a typed list: %s", (words, name) => { expect(nameInTyped(words).name).toBe(name); });

  it.each([
    ["BLUEWATER LOGISTICS SDN BHD\nEMPLOYEE HANDBOOK\nAL 14", "BLUEWATER LOGISTICS SDN BHD"], ["Bluewater Logistics\nAL 14\nMC 14", "Bluewater Logistics"], ["Staff benefits (Bluewater)\nAL 14", "Bluewater"],
    ["Hi team, below are Bluewater's benefits:\nAL 14", "Bluewater"], ["From: HR <hr@x.example>\nHi Siti,\nTAN & CO SDN BHD - EMPLOYEE BENEFITS\nAL 14", "TAN & CO SDN BHD"],
    ["Annual leave: 14 days\nMedical leave: 14 days", ""], ["What we offer\nAL 14", ""], ["Our benefits\nAL 14", ""],
  ])("in the text's own heading: %j", (text, name) => { expect(nameInHeading(text)).toBe(name); });

  it.each([
    ["Maju_Foods_Employee_Benefits_2027.pdf", "Maju Foods"], ["Benefits - Bluewater.pdf", "Bluewater"], ["Employee Benefits 2027 (Bluewater Logistics).docx", "Bluewater Logistics"],
    ["WhatsApp Image 2026-12-20 at 10.14.22.jpeg", ""], ["Screenshot 2026-12-20 at 10.14.22.png", ""], ["IMG_4471.jpg", ""], ["benefits.pdf", ""],
  ])("in a file's name: %s", (file, name) => { expect(nameInFile(file)).toBe(name); });
});

describe("an answer to the card, typed or said", () => {
  it.each<[string, ReturnType<typeof replyToAsk>]>([
    ["yes", { yes: true, name: "" }], ["Yes please.", { yes: true, name: "" }], ["ok", { yes: true, name: "" }], ["yes to ATS", { yes: true, name: "" }], ["put it in", { yes: true, name: "" }],
    ["ok bluewater", { yes: true, name: "bluewater" }], ["yes, Contoh Logistik", { yes: true, name: "Contoh Logistik" }],
    ["no", { yes: false, name: "" }], ["No thanks", { yes: false, name: "" }], ["just chat", { yes: false, name: "" }], ["No, just chat.", { yes: false, name: "" }],
    ["Bluewater.", { yes: null, name: "Bluewater" }], ["no, Bluewater", { yes: null, name: "Bluewater" }], ["the contoh logistics one", { yes: null, name: "contoh logistics" }],
    ["thanks", null], ["who is furthest along on this job?", null], ["yes what is her notice period", null], ["ok now find me data engineers", null], ["no, not now, she is on leave", null], ["no, save it", null], ["", null],
  ])("%j", (words, want) => { expect(replyToAsk(words)).toEqual(want); });
});
