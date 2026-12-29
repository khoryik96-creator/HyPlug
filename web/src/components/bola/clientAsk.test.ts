import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { askedWithoutAi, asksNotOpens, asksOfClient } from "./clientAsk";
import type { OpenHit } from "./bolaOpen";

const hit = (name: string, alike = false): OpenHit => ({ name, detail: "", url: "https://hyplug.test/#/companies/comp_1", alike, label: "Companies" });

describe("whether a text may ask for what is saved of a client (1.299.0)", () => {
  it.each([
    "what is the rate we signed with Northwind", "What are the benefits with Northwind?", "northwind fee?", "how much do we charge bluewater", "Northwind's guarantee period", "payment terms northwind",
    "annual leave at northwind", "do they give parking", "how many days wfh at Northwind", "dental n optical northwind", "berapa kadar kita dengan Northwind", "cuti tahunan di Northwind", "what % do we charge them",
    "elaun makan Northwind", "Northwind: medical?", "is Northwind hybrid", "bennefits for bluewater", "what do they need before an offer", "13th month at Northwind?",
  ])("%s: yes", (text) => { expect(asksOfClient(text)).toBe(true); });

  it.each(["who is on my list today", "open Dana Lim", "data engineer snowflake", "and Bluewater?", "", "Northwind", "remind me to call Dana tomorrow", "carpenter in Penang", "Oteng Kumar", "thank you"])(
    "%s: no", (text) => { expect(asksOfClient(text)).toBe(false); });

  it("knows every phrase the server reads such a question by: one it does not know is refused with the AI off", () => {
    const go = readFileSync("../backend/internal/modules/assistant/bola_client_words.go", "utf8"); // tests run in web/
    const of = (name: string) => new RegExp(`var ${name} = [^\\n]*\\n([\\s\\S]*?)\\n\\}\\)`).exec(go)?.[1] ?? "";
    const phrases = [...of("clientPhrases").matchAll(/`([^`]*)`/g)].flatMap((m) => (m[1] ?? "").split(",").map((p) => p.replace(/\s+/g, " ").trim()));
    const things = [...of("clientThings").matchAll(/"([^"]+)": \{/g)].map((m) => m[1] ?? "");
    expect([phrases.length, things.length].map((n) => n > 80)).toEqual([true, true]);
    expect([...phrases, ...things].filter((p) => !asksOfClient(`${p} at Northwind`))).toEqual([]);
  });
});

describe("“pull up the terms for Northwind”", () => {
  it("asks for what is saved when nothing found has such words in its own name", () => {
    expect(asksNotOpens("terms for Northwind", { choices: [] })).toBe(true);
    expect(asksNotOpens("terms for Northwind", { choices: [hit("Northwind Trading Sdn Bhd", true)] })).toBe(true);
    expect(asksNotOpens("Northwind", { choices: [hit("Northwind Trading Sdn Bhd", true)] }), "a name alone").toBe(false);
  });

  it("opens a record with such a word in its name, mistyped or not", () => {
    expect(asksNotOpens("Rate Consulting", { go: hit("Rate Consulting"), choices: [] })).toBe(false);
    expect(asksNotOpens("Medical", { choices: [hit("Medical Supplies Sdn Bhd"), hit("Contoh Medical")] })).toBe(false);
    expect(asksNotOpens("Medical Suplies", { choices: [hit("Medical Supplies Sdn Bhd", true)] })).toBe(false);
  });
});

describe("with the AI off", () => {
  const own = { status: "done", model: null } as const, byAi = { status: "done", model: "m" } as const;
  it("HyPlug is asked for what is saved of a client, and for what goes on from an answer of its own", () => {
    expect(askedWithoutAi("fee for Northwind", undefined, false)).toBe(true);
    expect(askedWithoutAi("and Bluewater?", own, true)).toBe(true);
    expect(askedWithoutAi("and Bluewater?", byAi, true), "after the AI's answer").toBe(false);
    expect(askedWithoutAi("and Bluewater?", { status: "failed", model: null }, true), "after one that failed").toBe(false);
    expect(askedWithoutAi("open Bluewater", own, false), "it means something else in the chat").toBe(false);
    expect(askedWithoutAi("  ", own, true)).toBe(false);
    expect(askedWithoutAi("and Bluewater?", undefined, true)).toBe(false);
  });
});
