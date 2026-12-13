import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient, sentBody, testCandidate } from "../test-utils";
import { CvFieldSuggestions } from "./CvFieldSuggestions";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const said = { field: "currentTitle" as const, value: "Finance Manager", documentId: "doc_1", suggestedAt: "2026-12-01T00:00:00Z" };

describe("what a CV says against a person's value", () => {
  it("shows the CV's value beside theirs, and Use the CV's sends the choice", async () => {
    const candidate = testCandidate({ currentTitle: "Head of Finance", cvSuggestions: [said] });
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ ...candidate, currentTitle: "Finance Manager", cvSuggestions: [] }));
    renderWithClient(<CvFieldSuggestions candidate={candidate} canEdit />);
    expect(screen.getByRole("listitem").textContent).toContain("CV says Finance Manager · you set Head of Finance");
    fireEvent.click(screen.getByRole("button", { name: "Use the CV's" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(post.mock.calls[0]?.[0]).toBe("/v1/candidates/{candidateId}/cv-suggestions/{field}");
    expect(sentBody(post)).toEqual({ choice: "use" });
  });

  it("Keep mine keeps theirs; without the right to edit, only says it; nothing when there is nothing", async () => {
    const candidate = testCandidate({ location: null, cvSuggestions: [{ ...said, field: "location", value: "Kuala Lumpur" }] });
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ ...candidate, cvSuggestions: [] }));
    renderWithClient(<CvFieldSuggestions candidate={candidate} canEdit />);
    expect(screen.getByRole("listitem").textContent).toContain("you set nothing");
    fireEvent.click(screen.getByRole("button", { name: "Keep mine" }));
    await waitFor(() => { expect(sentBody(post)).toEqual({ choice: "keep" }); });
    cleanup();
    renderWithClient(<CvFieldSuggestions candidate={candidate} canEdit={false} />);
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    renderWithClient(<CvFieldSuggestions candidate={testCandidate({})} canEdit />);
    expect(screen.queryByRole("region")).toBeNull();
  });
});
