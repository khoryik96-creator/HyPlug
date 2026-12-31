// What Possible candidates says of a job's brief: the client's calls chosen on its Job brief tab (1.308.0).
import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { PossibleCandidates } from "./PossibleCandidates";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const SEE: Permission[] = ["matching:read", "matching:create", "candidates:read", "documents:read", "pipeline:read"];
const read = (id: string, name: string, outdated?: boolean) => ({ candidateId: id, candidateName: name, currentTitle: "Finance Manager", rank: 0.5, snippet: "",
  scope: { fit: 80, verdict: "strong", reasons: ["Closes the books of a group"], gaps: [], checkedAt: "2026-12-29T00:00:00Z", ...(outdated ? { outdated } : {}) } });
const show = (over: object) => {
  vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [], dismissed: [], scopeCheck: { checked: 2, waiting: 0, failed: 0 }, needsText: false, enabled: true, usedPercent: 0, ...over }));
  renderWithClient(<PossibleCandidates jobId="jo_1" permissions={SEE} />);
};
const summary = () => screen.getByRole("group", { name: "Possible candidates" }).querySelector("summary");
const card = () => screen.findByRole("complementary", { name: "AI scope check" });

describe("a job with a brief", () => {
  it("says it beside the count and on the AI check, and who was read before the brief changed", async () => {
    show({ jobBrief: true, items: [read("cand_1", "Dana Lim", true), read("cand_2", "Arif Rahman")] });
    expect(await screen.findByText("Dana Lim")).toBeTruthy();
    expect(summary()?.textContent).toBe("Possible candidates2Job brief");
    expect((await card()).textContent).toContain("Reads each CV against this job and its brief, and judges the work, not the title.");
    expect((await card()).textContent).toContain("Before the job brief changed: 1");
    const old = screen.getAllByText("Read before the job brief changed");
    expect(old.map((el) => el.closest("li")?.textContent.includes("Dana Lim"))).toEqual([true]);
  });
});

describe("a job without one", () => {
  it("says nothing of it", async () => {
    show({ items: [read("cand_2", "Arif Rahman")] });
    expect(await screen.findByText("Arif Rahman")).toBeTruthy();
    expect(summary()?.textContent).toBe("Possible candidates1");
    expect((await card()).textContent).toContain("Reads each CV against this job and judges the work, not the title.");
    expect(screen.queryByText(/job brief/i)).toBeNull();
  });
});
