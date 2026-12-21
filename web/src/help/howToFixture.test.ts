import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

import { howToFor } from "./howTo";

// What the browser sends with these questions, for the server's tests
// (backend/internal/app/assistant_bola_how_to_test.go): they ask with the
// Help the real matcher picks, not a hand-written one. `task gen` writes it
// (WRITE_HELP_CATALOG=1); this fails when the matcher picks otherwise.
const QUESTIONS = [
  "How do I find candidates for the Finance Manager job?",
  "how to find candidates for the Finance Manager job",
  "how do I find candidates?",
  "where can I find a Python developer?",
  "how can I find someone who knows SAP FICO?",
  "How do i find candidates who know SAP for Northwind",
  "how do I find accountants in KL",
  "how do I see candidates for the Finance Manager job?",
  "How do I export my candidates to Excel?",
];

const file = join(process.cwd(), "../backend/internal/app/testdata/bola_how_to.json");
const text = () => `{\n${QUESTIONS.map((q) => `${JSON.stringify(q)}: ${JSON.stringify(howToFor(q) ?? null)}`).join(",\n")}\n}\n`;

it("is what the browser sends with each question (run task gen after changing the Help or the matcher)", () => {
  if (process.env.WRITE_HELP_CATALOG === "1") writeFileSync(file, text());
  expect(readFileSync(file, "utf8")).toBe(text());
});
