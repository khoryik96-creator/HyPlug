import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { learnedLine } from "./CvReadingCorrections";
import { System } from "../pages/System";
import { ok, renderWithClient } from "../test-utils";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// Every name here is invented.
const item = (n: number, over: Partial<Schemas["CvReadingCorrection"]> = {}): Schemas["CvReadingCorrection"] => ({
  id: `crr_${String(n)}`, documentId: "doc_farid", candidateId: "can_farid", candidateName: "Farid Hassan", fileName: "farid-cv.pdf",
  field: "phone", kind: "other_reading", reader: "rules@16+ai-history+ai-contacts", byName: "Aisyah Rahman", at: "2026-12-12T09:30:00Z", ...over,
});

const corrections = (over: Partial<Schemas["CvReadingCorrections"]> = {}): Schemas["CvReadingCorrections"] => ({
  total: 3,
  byField: [{ field: "phone", corrected: 0, unticked: 0, otherReading: 1 }, { field: "currentTitle", corrected: 1, unticked: 0, otherReading: 0 }],
  byReader: [{ reader: "rules@16+ai-history+ai-contacts", corrected: 2, readWrong: 1, cvs: 1 }],
  items: [item(1), item(2, { field: "currentTitle", kind: "corrected" }), item(3, { field: null, kind: "read_wrong", candidateName: null, byName: null })],
  ...over,
});

const status: Schemas["SystemStatus"] = {
  jobs: [], failed: [], backup: null, backupAuto: false, held: [], heldEveryCompany: false, restore: null, server: null,
  paidAi: { paused: false, reason: null, changedAt: null, pausedByServer: false, canChange: true },
};

function serve(list: Schemas["CvReadingCorrections"]) {
  const get = vi.fn((path: string) => Promise.resolve(ok(path === "/v1/cv-reading-corrections" ? list : status)));
  vi.spyOn(api, "GET").mockImplementation(get as never);
  return get;
}

describe("Settings › System › CV readings corrected", () => {
  it("counts them per detail and per reader version, and links each to its CV", async () => {
    serve(corrections());
    renderWithClient(<System canSeeCvCorrections />);
    const panel = await screen.findByRole("region", { name: "CV readings corrected" });
    const byField = await within(panel).findByRole("region", { name: "Corrected by detail" });
    expect([...byField.querySelectorAll("tbody tr")].map((r) => r.textContent)).toEqual(["Phone001", "Current title100"]);
    const byReader = within(panel).getByRole("region", { name: "Corrected by reader version" });
    expect(byReader.querySelector("tbody tr")?.textContent).toBe("rules@16+ai-history+ai-contacts211");
    const links = within(panel).getAllByRole<HTMLAnchorElement>("link").map((a) => [a.getAttribute("href"), a.textContent]);
    expect(links[0]).toEqual(["#/candidates/can_farid?tab=cv&doc=doc_farid", "Farid Hassan · farid-cv.pdf"]);
    expect(panel.textContent).toContain("Phone: The other reading used");
    expect(panel.textContent).toContain("Current title: Changed on the profile");
    expect(panel.textContent).toContain("Flagged as read wrong");
    expect(links[2]?.[1]).toBe("A candidate in the Bin · farid-cv.pdf");
    expect(panel.textContent).toContain("Aisyah Rahman");
  });

  it("lists the newest 20 until Show all, and says when there are more than listed", async () => {
    const items = Array.from({ length: 25 }, (_, i) => item(i));
    serve(corrections({ total: 230, items }));
    renderWithClient(<System canSeeCvCorrections />);
    const panel = await screen.findByRole("region", { name: "CV readings corrected" });
    expect(await within(panel).findAllByRole("listitem")).toHaveLength(20);
    fireEvent.click(within(panel).getByRole("button", { name: "Show all 25" }));
    expect(within(panel).getAllByRole("listitem")).toHaveLength(25);
    expect(panel.textContent).toContain("The newest 25 of 230 are listed.");
  });

  it("says when there are none, and is not shown to those who may not see it", async () => {
    const get = serve(corrections({ total: 0, byField: [], byReader: [], items: [] }));
    renderWithClient(<System canSeeCvCorrections />);
    expect(await screen.findByText("No CV readings corrected yet.")).toBeTruthy();
    cleanup();
    get.mockClear();
    renderWithClient(<System />);
    expect(await screen.findByText("Nothing waiting, nothing failed.")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "CV readings corrected" })).toBeNull();
    expect(get.mock.calls.some(([path]) => path === "/v1/cv-reading-corrections")).toBe(false);
  });

  it("says in one line whether CVs are read with what the reader learned, and the AI checks it saved", async () => {
    const learned = (over: Partial<Schemas["CvReaderStatus"]>): Schemas["CvReaderStatus"] => ({
      version: "learned@3", active: true, corrections: 260, minimum: 200, trainedAt: "2026-12-07T03:00:00Z", aiChecksSaved: 12, ...over,
    });
    serve(corrections({ learned: learned({}) }));
    renderWithClient(<System canSeeCvCorrections />);
    const panel = await screen.findByRole("region", { name: "CV readings corrected" });
    expect(await within(panel).findByText(
      "CVs are read with what the reader learned from 260 corrections on 7 Dec 2026 (learned@3). 12 AI double-checks of a name, email or phone saved here.",
    )).toBeTruthy();
    expect(learnedLine(learned({ active: false, corrections: 40, aiChecksSaved: 0 })))
      .toBe("What the reader learned from 40 corrections on 7 Dec 2026 (learned@3) is not used yet: it needs 200 corrections.");
    expect(learnedLine(learned({ active: false, aiChecksSaved: 1 })))
      .toBe("What the reader learned from 260 corrections on 7 Dec 2026 (learned@3) is not used yet: it did not read CVs better than the fixed rules. 1 AI double-check of a name, email or phone saved here.");
    expect(learnedLine(learned({ active: false, corrections: 1, minimum: 200, aiChecksSaved: 0 })))
      .toBe("What the reader learned from 1 correction on 7 Dec 2026 (learned@3) is not used yet: it needs 200 corrections.");
    expect(learnedLine(learned({ active: false, corrections: 0, minimum: 1, aiChecksSaved: 0 })))
      .toBe("What the reader learned from 0 corrections on 7 Dec 2026 (learned@3) is not used yet: it needs 1 correction.");
    expect(learnedLine(learned({ version: null, trainedAt: null, active: false, corrections: 0, aiChecksSaved: 0 })))
      .toBe("The CV reader starts learning from corrections once the server has 200 (every company's; where details sit in a CV, never the values).");
  });
});
