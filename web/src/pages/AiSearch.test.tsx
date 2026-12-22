import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient, sentBody, testFieldSettings } from "../test-utils";
import { AiSearch } from "./AiSearch";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const done = {
  id: "tsr_01jbz6w0m0k8q9x2r3s4t5v6w7", status: "done", jd: "SAP BW consultant", boolean: null, strict: true, considered: 4, sent: 2,
  error: null, summary: "BPC is rare.", mustHaves: ["SAP BW"], niceToHaves: ["ABAP"], suggestedBoolean: "SAP AND BW",
  results: [
    { candidateId: "cand_01jbz6w0m0k8q9x2r3s4t5v6w7", name: "Aina", currentTitle: "SAP Consultant", fit: 86, verdict: "strong", reasons: ["SAP BW"], gaps: [], round: 1 },
    { candidateId: "cand_01jbz6w0m0k8q9x2r3s4t5v6w8", name: "Ben", currentTitle: null, fit: 40, verdict: "weak", reasons: [], gaps: ["No BPC"], round: 1 },
  ],
  createdAt: "2026-11-08T00:00:00Z", finishedAt: "2026-11-08T00:01:00Z", rounds: 1, ranking: 0, left: 2, roundError: null,
};

function serve(shown: object = done) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/talent-searches") return Promise.resolve(ok({ items: [shown] }));
    if (path === "/v1/talent-searches/{searchId}") return Promise.resolve(ok(shown));
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    return Promise.resolve(ok({ tags: [], skills: ["SAP BW"], industries: [], specializations: [], certifications: [] }));
  }) as never);
}

describe("AI candidate search", () => {
  it("asks for a JD or a boolean, sends them with the filters, and shows the shortlist best first", async () => {
    serve();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ ...done, status: "queued", results: [] }));
    renderWithClient(<AiSearch canSeeSalary canReadJd={false} />);
    const find = screen.getByRole("button", { name: "Find candidates" });
    fireEvent.click(find); // a JD or a boolean first
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByPlaceholderText<HTMLTextAreaElement>(/Responsibilities, requirements/).validity.valueMissing).toBe(true);
    fireEvent.change(screen.getByPlaceholderText(/Responsibilities, requirements/), { target: { value: "SAP BW consultant" } });
    fireEvent.click(screen.getByText(/^Filters/));
    fireEvent.click(screen.getByRole("button", { name: /^Lives in/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Malaysia (MY)" }));
    fireEvent.click(screen.getByLabelText("Strict must-haves"));
    fireEvent.click(find);
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ jd: "SAP BW consultant", strict: true, rank: 15, search: { limit: 25, skillsMatch: "all", residence: ["MY"] } });

    const aina = await screen.findByRole("link", { name: "Aina" });
    expect(aina.getAttribute("href")).toBe("#/candidates/cand_01jbz6w0m0k8q9x2r3s4t5v6w7?hl=" + encodeURIComponent("SAP AND BW"));
    expect(screen.getByText("BPC is rare.")).toBeTruthy();
    expect(screen.getByText("No BPC")).toBeTruthy();
    expect(screen.getAllByRole("listitem").filter((li) => li.classList.contains("fit-card")).map((li) => li.textContent.slice(0, 2))).toEqual(["86", "40"]);

    fireEvent.click(screen.getByRole("button", { name: "Use it" }));
    expect(screen.getByPlaceholderText<HTMLInputElement>(/SAP AND \(BW OR BPC\)/).value).toBe("SAP AND BW");
  });

  it("ranks the next ones the search found into the same shortlist, the new ones marked", async () => {
    serve();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ ...done, rounds: 2, ranking: 10, left: 0 }));
    renderWithClient(<AiSearch canSeeSalary canReadJd={false} />);
    fireEvent.change(await screen.findByRole("combobox", { name: "Earlier searches" }), { target: { value: done.id } });
    expect(await screen.findByText("About 2 more found, not ranked yet.")).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "How many to rank next" }), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Rank the next 10" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(post.mock.calls[0]?.[0]).toBe("/v1/talent-searches/{searchId}/rounds");
    expect(post.mock.calls[0]?.[1]).toEqual({ params: { path: { searchId: done.id } }, body: { rank: 10 } });
    expect(await screen.findByText(/The AI is ranking the next 10/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Aina" })).toBeTruthy(); // the shortlist so far stays
  });

  it("marks those the latest round ranked, and says why a round failed", async () => {
    const second = { ...done.results[1], candidateId: "cand_01jbz6w0m0k8q9x2r3s4t5v6w9", name: "Chris", fit: 91, verdict: "strong", round: 2 };
    serve({ ...done, rounds: 2, sent: 3, results: [second, ...done.results], left: 1, roundError: "busy." });
    renderWithClient(<AiSearch canSeeSalary canReadJd={false} />);
    fireEvent.change(await screen.findByRole("combobox", { name: "Earlier searches" }), { target: { value: done.id } });
    const chris = await screen.findByRole("link", { name: "Chris" });
    expect(chris.closest("li")?.textContent).toContain("New");
    expect(screen.getByRole("link", { name: "Aina" }).closest("li")?.textContent).not.toContain("New");
    expect(screen.getByText(/the AI ranked 3 in 2 rounds/)).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("The next ones could not be ranked: busy. Try again.");
  });

  it("links Settings > AI provider when the company's AI key was refused, instead of trying again", async () => {
    const refused = "your company's AI key was refused (an owner or admin can fix it in Settings > AI provider)";
    serve({ ...done, status: "failed", results: [], error: refused });
    renderWithClient(<AiSearch canSeeSalary canReadJd={false} />);
    fireEvent.change(await screen.findByRole("combobox", { name: "Earlier searches" }), { target: { value: done.id } });
    expect((await screen.findByRole("link", { name: "Settings > AI provider" })).getAttribute("href")).toBe("#/ai-provider");
    expect(screen.getByRole("alert").textContent).toBe("Your company's AI key was refused (an owner or admin can fix it in Settings > AI provider).");
    cleanup();

    serve({ ...done, roundError: `${refused}.` });
    renderWithClient(<AiSearch canSeeSalary canReadJd={false} />);
    fireEvent.change(await screen.findByRole("combobox", { name: "Earlier searches" }), { target: { value: done.id } });
    expect((await screen.findByRole("link", { name: "Settings > AI provider" })).getAttribute("href")).toBe("#/ai-provider");
    expect(screen.getByRole("alert").textContent).toBe(`The next ones could not be ranked: ${refused}.`);
  });
});
