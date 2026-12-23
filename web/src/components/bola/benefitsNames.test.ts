import { describe, expect, it } from "vitest";

import { type Named, namesInFile, namesInHeading, namesInTyped, namesInWords, saysCompany } from "./benefitsNames";

/** The first name found, and whether it is said as the company; "" for none but everyday words. */
const first = (names: Named[]) => { const n = names.find((x) => !x.exact); return [n?.name ?? "", n?.cue === "for"]; };

describe("the company's name, found", () => {
  it.each<[string, string, boolean]>([
    ["put into ATS for 88 wingtip", "88 wingtip", true], ["please parse this into hyplug for Bluewater Logistics, thanks", "Bluewater Logistics", true], ["Bluewater Logistics Sdn Bhd's perks", "Bluewater Logistics Sdn Bhd", true],
    ["2027 perks for bluewater", "bluewater", true], ["ini benefit Bluewater", "Bluewater", true], ["Z Mobile perks", "Z Mobile", true], ["tolong isi untuk Bluewater", "Bluewater", true], ["Trey & Co benefits", "Trey & Co", true],
    ["fill these benefits", "", false], ["from HR this morning", "", false], ["latest one", "", false], ["E1 to E4 only", "", false], ["benefits of my client Proseware Foods in Johor", "Proseware Foods", true],
    ["Siti from Northwind sent this", "Siti", false], ["Contoh Dental's benefits", "Contoh Dental", true], ["digest Northwind's list", "Northwind", false], ["for A. Datum", "A. Datum", true], ["不错 this is the 年假 list", "", false],
    ["northwind pls parse", "northwind", true], ["not Bluewater", "", false], ["compared with Bluewater", "", false], ["basic RM 500 Northwind", "Northwind", false], ["for Next Step Sdn Bhd", "Next Step Sdn Bhd", true],
  ])("in the words with a paste: %s", (words, name, sure) => { expect(first(namesInWords(words))).toEqual([name, sure]); });

  it("takes an everyday word only where a name belongs, and says so", () => {
    expect(namesInWords("for managers")).toEqual([{ name: "managers", cue: "for", exact: true }]);
    expect(namesInWords("for Family Store")).toEqual([{ name: "Family Store", cue: "for", exact: true }]);
    expect(namesInWords("Pick")).toEqual([{ name: "Pick", cue: "for", exact: true }]);
    expect(["their new benefits list", "parse", "pls update"].flatMap((w) => namesInWords(w))).toEqual([]);
    expect([namesInWords("for managers"), namesInWords("Northwind"), namesInWords("Dana sent this")].map(saysCompany)).toEqual([false, true, false]);
  });

  it.each([
    ["Northwind Trading gives 16 days leave, medical up to RM1.5k, dental 300", "Northwind Trading"], ["benefits for bluewater al14 mc14 hosp60", "bluewater"], ["please add to Bluewater: birthday leave, WFH 2 days", "Bluewater"],
    ["Bluewater Logistics 14 days AL 14 days MC, GHS GPA", "Bluewater Logistics"], ["Bluewater\nAL 14\nMC 14\nGHS", "Bluewater"], ["can you put AL 14, MC 14, GHS, dental RM300 into Bluewater?", "Bluewater"],
    ["AL 14, MC 14, GHS, dental RM300 for bluewater", "bluewater"], ["AL 14, MC 14, GHS, dental RM300", ""], ["Contoh dental RM300, AL 14, MC 14", "Contoh"], ["Contoh Dental gives AL 14, MC 14, GHS", "Contoh Dental"],
    ["5 days work, medical card, 12 days AL, company trip, northwind", "northwind"],
  ])("in a typed list: %s", (words, name) => { expect(first(namesInTyped(words))[0]).toBe(name); });

  it.each([
    ["BLUEWATER LOGISTICS SDN BHD\nEMPLOYEE HANDBOOK\nAL 14", "BLUEWATER LOGISTICS SDN BHD"], ["Bluewater Logistics\nAL 14\nMC 14", "Bluewater Logistics"], ["Staff benefits (Bluewater)\nAL 14", "Bluewater"],
    ["Hi team, below are Bluewater's benefits:\nAL 14", "Bluewater"], ["From: HR <hr@x.example>\nHi Siti,\nTREY & CO SDN BHD - EMPLOYEE BENEFITS\nAL 14", "TREY & CO SDN BHD"], ["Contoh Dental Sdn Bhd\nAL 14", "Contoh Dental Sdn Bhd"],
    ["Northwind Trading - Employee Benefits 2027\nGHS insured by Litware Solutions Sdn Bhd", "Northwind Trading"], ["GHS insured by Litware Solutions Sdn Bhd\nAL 14", ""],
    ["Annual leave: 14 days\nMedical leave: 14 days", ""], ["What we offer\nAL 14", ""], ["Our benefits\nAL 14", ""],
  ])("in the text's own heading: %j", (text, name) => { expect(namesInHeading(text)[0] ?? "").toBe(name); });

  it.each([
    ["Proseware_Foods_Employee_Benefits_2027.pdf", "Proseware Foods"], ["Benefits - Bluewater.pdf", "Bluewater"], ["Employee Benefits 2027 (Bluewater Logistics).docx", "Bluewater Logistics"], ["contoh-logistik-benefits.pdf", "contoh logistik"],
    ["Contoso Medical Centre Benefits.pdf", "Contoso Medical Centre"], ["WhatsApp Image 2026-12-20 at 10.14.22.jpeg", ""], ["Screenshot 2026-12-20 at 10.14.22.png", ""], ["IMG_4471.jpg", ""], ["benefits.pdf", ""],
  ])("in a file's name: %s", (file, name) => { expect(namesInFile(file)[0] ?? "").toBe(name); });
});
