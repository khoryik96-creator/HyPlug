import { describe, expect, it } from "vitest";

import { factOf, factsOf, figuresIn } from "./facts";

const named = (text: string) => factsOf(text).map((f) => [f.name, f.text]);
const figures = (text: string) => figuresIn(text).filter((p) => p.figure).map((p) => p.text);

describe("the facts of a benefit", () => {
  it("are its parts, each with its name, in their own order", () => {
    expect(named("Sick leave: 28 days; Marriage leave: 3 days, once\n- Office hours are 9:00 to 6:00\n2. Study leave: 5 days")).toEqual([
      ["Sick leave", "28 days"], ["Marriage leave", "3 days, once"], [null, "Office hours are 9:00 to 6:00"], ["Study leave", "5 days"],
    ]);
    expect(factsOf("  ")).toEqual([]);
    expect(factsOf(null)).toEqual([]);
  });

  it("stay whole where a semicolon stands inside brackets, and a grade in brackets is part of the name", () => {
    expect(named("Outpatient (E1-E3; contract staff): RM 1,500 a year; [Plan A] RM 200 a day")).toEqual([
      ["Outpatient (E1-E3; contract staff)", "RM 1,500 a year"], ["Plan A", "RM 200 a day"],
    ]);
    expect(named("Hospital (room RM 300; surgery as charged"), "a bracket never closed ends with its line").toEqual([[null, "Hospital (room RM 300; surgery as charged"]]);
  });

  it("only named, one after the other, read as one line; every word of them stays", () => {
    expect(named("Birthday leave; No-pay leave; Sick leave: 28 days; Study leave")).toEqual([
      [null, "Birthday leave · No-pay leave"], ["Sick leave", "28 days"], [null, "Study leave"],
    ]);
  });

  it("know an amount alone as more of the benefit named before it, and nothing else as that", () => {
    const goesOn = (text: string) => factsOf(text).map((f) => f.goesOn ?? false);
    expect(goesOn("Sick leave: up to 28 days; up to 60 days with a hospital stay; then 90 days")).toEqual([false, true, true]);
    expect(goesOn("Sick leave: 28 days; RM 50 a visit; USD 20 abroad")).toEqual([false, true, true]);
    expect(goesOn("Sick leave: 28 days; Up to 60 days with a hospital stay")).toEqual([false, true]);
    expect(goesOn("Sick leave: 28 days; Managers buy up to 5 days more; MC 14; Day 1 cover"), "benefits of their own, never as if of the sick leave").toEqual([false, false, false, false]);
    expect(goesOn("22 days; 5 days more")).toEqual([false, false]);
  });

  it("say a name once over the lines that are of it (1.298.0)", () => {
    const lines = "Breaks: 1 hour unpaid\nBreaks: 15 minutes, twice a day\nup to 30 minutes on Fridays\nbreaks: Not kept for later\nRoster: 14 days ahead\nBreaks: By rota";
    expect(factsOf(lines)).toEqual([
      { name: "Breaks", text: "1 hour unpaid" }, { name: null, text: "15 minutes, twice a day", goesOn: true },
      { name: null, text: "up to 30 minutes on Fridays", goesOn: true }, { name: null, text: "Not kept for later", goesOn: true },
      { name: "Roster", text: "14 days ahead" }, { name: "Breaks", text: "By rota" },
    ]);
    expect(named("Breaks: 1 hour\nAsk the manager\nBreaks: 15 minutes"), "after a line of its own it is said again").toEqual([
      ["Breaks", "1 hour"], [null, "Ask the manager"], ["Breaks", "15 minutes"],
    ]);
  });

  it("have a name of a sentence's length at most, and none for a time", () => {
    expect(factOf("9:00 am to 6:00 pm")).toEqual({ name: null, text: "9:00 am to 6:00 pm" });
    expect(factOf(`${"long ".repeat(30)}: value`).name).toBeNull();
  });
});

describe("the figures of a text", () => {
  it("are its amounts, percentages and lengths of time, in English and Malay", () => {
    expect(figures("RM 1,500.50 a year, up to US$2,000 or 80% for 12 months")).toEqual(["RM 1,500.50", "US$2,000", "80%", "12 months"]);
    expect(figures("14 to 22 days, 98 consecutive days, 3-5 working days, a 2-year bond")).toEqual(["14 to 22 days", "98 consecutive days", "3-5 working days", "2-year"]);
    expect(figures("16 hari cuti, 1.5 bulan bonus")).toEqual(["16 hari", "1.5 bulan"]);
    expect(figures("RM 300–800 a year, SGD 1,000-2,500k, RM 500 - 2 visits"), "from one amount to another").toEqual(["RM 300–800", "SGD 1,000-2,500k", "RM 500"]);
    expect(figures("Before 1 March 2005, grade E12, 2 referees")).toEqual([]);
  });

  it("take nothing from the text", () => {
    const text = "Up to RM120,000/year (E1-E3), 15% EPF; room RM 350 a day";
    expect(figuresIn(text).map((p) => p.text).join("")).toBe(text);
  });
});
