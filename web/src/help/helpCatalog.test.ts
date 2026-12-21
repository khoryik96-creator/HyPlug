import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CATALOG_FILE, catalogText, helpCatalog } from "./helpCatalog";

const file = join(process.cwd(), CATALOG_FILE);

describe("the server's copy of the Help", () => {
  // `task gen` runs this with WRITE_HELP_CATALOG=1 to write the file.
  it("is the Help as it is here (run task gen after changing a topic)", () => {
    if (process.env.WRITE_HELP_CATALOG === "1") writeFileSync(file, catalogText());
    expect(readFileSync(file, "utf8")).toBe(catalogText());
  });

  it("has every topic and part, with what each needs, and nothing else", () => {
    const catalog = helpCatalog();
    const exports = catalog.find((t) => t.id === "exports");
    expect(exports?.parts.map((p) => p.heading)).toEqual(["Export a list", "Candidates, companies and contacts", "Jobs and placements", "Reports"]);
    expect(exports?.parts[1]?.needs).toEqual(["candidates:export", "companies:export", "contacts:export"]);
    expect(catalog.every((t) => Object.keys(t).every((k) => ["id", "title", "needs", "parts"].includes(k)))).toBe(true);
    expect(Math.max(...catalog.map((t) => t.parts.length))).toBeLessThanOrEqual(40); // the contract's part numbers: 0 to 39
  });
});
