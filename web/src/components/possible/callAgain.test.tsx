import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient, sentBody } from "../../test-utils";
import { callAgainWords } from "./callAgain";
import { PossibleCandidates } from "./PossibleCandidates";

const JOB = "jo_01jbz6w0m0k8q9x2r3s4t5v6w7";
const SEE: Permission[] = ["matching:read", "candidates:read", "documents:read", "pipeline:read"];
const NOW = Date.parse("2026-12-27T03:00:00Z");
const nothing = { company: null, since: null, looking: false, lastContactAt: null, cvFrom: null };
const aina = { candidateId: "cand_1", candidateName: "Aina Yusof", currentTitle: "Recruiter", rank: 0.9, snippet: "",
  again: { ...nothing, company: "Northwind Trading", since: "2021-03" } };
const bea = { candidateId: "cand_2", candidateName: "Bea Lim", currentTitle: "Recruiter", rank: 0.8, snippet: "", again: null };
const farah = { candidateId: "cand_9", candidateName: "Farah Aziz", currentTitle: "Headhunter", rank: 0.5, snippet: "", again: { ...nothing, looking: true } };
const list = { items: [aina, bea], callAgain: [farah], dismissed: [], scopeCheck: { checked: 0, waiting: 0, failed: 0 }, needsText: false };

const into = vi.fn();
beforeEach(() => { Element.prototype.scrollIntoView = into; window.location.hash = ""; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); into.mockReset(); window.location.hash = ""; });

describe("people worth a call again for a job (1.278.0)", () => {
  it("say why: where they are since when, when anybody was last in touch, and how old their CV is", () => {
    expect(callAgainWords({ company: "Northwind Trading", since: "2021-03", looking: false, lastContactAt: "2025-10-20T02:00:00Z", cvFrom: "2023-03-01T00:00:00Z" }, NOW))
      .toBe("At Northwind Trading since Mar 2021 · last contact 1 year ago · CV from Mar 2023");
    expect(callAgainWords({ ...nothing, company: "Contoh Berhad", looking: true }, NOW)).toBe("Marked Looking out · At Contoh Berhad · no contact recorded");
    expect(callAgainWords({ ...nothing, since: "2019" }, NOW)).toBe("In the same role since 2019 · no contact recorded");
  });

  it("have a tab of their own: those of the list, and more further down the job's best matches", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(list));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({}));
    renderWithClient(<PossibleCandidates jobId={JOB} permissions={[...SEE, "pipeline:update"]} />);
    expect(await screen.findByText("Bea Lim")).toBeTruthy();
    expect(screen.getAllByRole("tab").map((t) => `${t.textContent}${t.getAttribute("aria-selected") === "true" ? " *" : ""}`))
      .toEqual(["Not checked yet · 2 *", "Worth a call again · 2"]);
    expect(document.querySelector(".pc-again")?.textContent, "said on their row there too").toBe("Worth a call again At Northwind Trading since Mar 2021 · no contact recorded");
    fireEvent.click(screen.getByRole("tab", { name: "Worth a call again · 2" }));
    expect(screen.queryByText("Bea Lim")).toBeNull();
    expect([...document.querySelectorAll(".pc-again")].map((p) => p.textContent)).toEqual([
      "At Northwind Trading since Mar 2021 · no contact recorded", "Marked Looking out · no contact recorded"]);
    fireEvent.click(screen.getByRole("button", { name: "Add Farah Aziz to the job" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ candidateId: "cand_9" });
  });

  it("are all there is, when nobody else matches", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ ...list, items: [] }));
    renderWithClient(<PossibleCandidates jobId={JOB} permissions={SEE} />);
    expect(await screen.findByText("Farah Aziz")).toBeTruthy();
    expect(screen.queryByText("No one matches yet.")).toBeNull();
  });

  it("are shown at once when Today opens the job on them, and again when asked again on the page", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(list));
    window.location.hash = `#/jobs/${JOB}?show=call-again`;
    renderWithClient(<PossibleCandidates jobId={JOB} permissions={SEE} />);
    expect(await screen.findByText("Farah Aziz")).toBeTruthy();
    const fold = screen.getByRole<HTMLDetailsElement>("group", { name: "Possible candidates" });
    expect(fold.open).toBe(true);
    expect(screen.getByRole("tab", { name: "Worth a call again · 2" }).getAttribute("aria-selected")).toBe("true");
    expect(window.location.hash, "the job's own address, once read").toBe(`#/jobs/${JOB}`);
    expect(into).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("tab", { name: "Not checked yet · 2" }));
    fold.open = false;
    await act(async () => { window.location.hash = `#/jobs/${JOB}?show=call-again`; await new Promise((r) => { setTimeout(r, 20); }); });
    expect(fold.open).toBe(true);
    expect(screen.getByText("Farah Aziz")).toBeTruthy();
  });

  it("are not asked for by any other address", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(list));
    window.location.hash = `#/jobs/${JOB}`;
    renderWithClient(<PossibleCandidates jobId={JOB} permissions={SEE} />);
    expect(await screen.findByText("Aina Yusof")).toBeTruthy();
    expect(screen.getByRole<HTMLDetailsElement>("group", { name: "Possible candidates" }).open).toBe(false);
    expect(into).not.toHaveBeenCalled();
  });

  it("can be missing from an API of before them", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [{ ...bea, again: undefined }], needsText: false }));
    renderWithClient(<PossibleCandidates jobId={JOB} permissions={SEE} />);
    expect(await screen.findByText("Bea Lim")).toBeTruthy();
    expect(screen.queryByRole("tab")).toBeNull();
  });
});
