import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { findTarget } from "../../components/bola/guide/findTarget";
import type { WrittenTour } from "../../components/bola/guide/guideTypes";
import { TOURS } from "../../components/bola/guide/tours";
import { testMe } from "../../test-utils";
import { CAN, openCvs, serve } from "./cvsTestApi";

beforeEach(() => { document.body.className = "shell-page"; }); // the page's place in the app
afterEach(() => {
  cleanup();
  document.body.className = "";
  vi.restoreAllMocks();
  localStorage.clear();
});

const HERE = TOURS.filter((t) => t.on === "#/candidates" || t.id === "source");

/** The tour as Bola takes it: what it opens is opened; what is not there and may be missing is passed by. */
async function lost(tour: WrittenTour): Promise<string[]> {
  const gone: string[] = [];
  for (const step of tour.steps) {
    if ("way" in step || !step.at) continue;
    const el = findTarget(step.at, document, () => true);
    if (!el) { if (!step.maybe) gone.push(`${tour.id}: ${String(step.at.name)}`); continue; }
    if (step.opens) break; // on another page from here
    if (step.press) { fireEvent.click(el); await Promise.resolve(); }
  }
  return gone;
}

it.each(["CVs", "Table"])("Bola's tours of the Candidates page find what they name with %s chosen", async (look) => {
  expect(HERE.length).toBeGreaterThan(8);
  expect(HERE.map((t) => t.id)).toEqual(expect.arrayContaining(["columns-candidates", "duplicates", "folders", "read-cvs", "upload-cv"]));
  const gone: string[] = [];
  for (const tour of HERE) {
    serve({ get: (path) => (path === "/v1/me" ? testMe([...CAN, "candidates:merge"]) : undefined) });
    openCvs({ canAiSearch: true, canExport: true, canFormat: true });
    await screen.findByText("the CV of cand_1");
    await screen.findByLabelText("AI search and more");
    if (look === "Table") { fireEvent.click(screen.getByRole("button", { name: "Table" })); await screen.findByRole("link", { name: "Possible duplicates" }); }
    gone.push(...await lost(tour));
    cleanup();
  }
  expect(gone).toEqual([]);
});
