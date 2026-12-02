import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import * as files from "../api/files";
import { ok, renderWithClient } from "../test-utils";
import { CvTemplates } from "./CvTemplates";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const list = {
  items: [
    { id: "cvt_std", name: "Standard", builtIn: true, uploadedByName: null, createdAt: null },
    { id: "cvt_1", name: "Hyppies blue", builtIn: false, uploadedByName: "Aina", createdAt: "2026-11-01T00:00:00Z" },
  ],
  placeholders: ["name"],
  blocks: ["{{#experience}}"],
};

describe("CV templates", () => {
  it("downloads and removes with icons named after the template; a built-in one cannot be removed", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(list));
    const download = vi.spyOn(files, "downloadFrom").mockResolvedValue();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderWithClient(<CvTemplates canManage />);
    const standard = await screen.findByRole("toolbar", { name: "Standard: actions" });
    expect(within(standard).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Download Standard"]);
    const own = screen.getByRole("toolbar", { name: "Hyppies blue: actions" });
    expect(within(own).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Download Hyppies blue", "Remove Hyppies blue"]);
    fireEvent.click(within(own).getByRole("button", { name: "Download Hyppies blue" }));
    await waitFor(() => { expect(download).toHaveBeenCalledWith("/v1/cv-templates/cvt_1/file", "Hyppies blue.docx", expect.any(String)); });
    fireEvent.click(within(own).getByRole("button", { name: "Remove Hyppies blue" }));
    expect(confirm).toHaveBeenCalledWith("Remove Hyppies blue?");
  });

  it("shows no remove icon to those who cannot manage templates", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(list));
    renderWithClient(<CvTemplates canManage={false} />);
    await screen.findByRole("toolbar", { name: "Hyppies blue: actions" });
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  });
});
