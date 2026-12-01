// Renaming a formatted CV in its editor's bar: the field opens on the name
// without its .docx, Enter saves it, Escape keeps the name it had (and leaves
// the editor open), and the server's refusal says why.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { failure, ok, renderWithClient } from "../../test-utils";
import { CvName } from "./CvName";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function show(onRenamed = vi.fn(), onEscape = vi.fn(), name = "Hyppies CV - Siti Aisyah.docx") {
  const { client } = renderWithClient(
    <div onKeyDown={(e) => { if (e.key === "Escape") onEscape(); }}>
      <CvName documentId="doc_1" candidateId="cand_1" name={name} blind={false} onRenamed={onRenamed} />
    </div>,
  );
  return { onRenamed, onEscape, client };
}

describe("renaming a formatted CV", () => {
  it("saves the name typed, kept a Word file by the server", async () => {
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ fileName: "Siti for ACME.docx" }));
    const { onRenamed } = show();
    fireEvent.click(screen.getByRole("button", { name: "Rename the CV" }));
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: "The CV's name" });
    expect(field.value).toBe("Hyppies CV - Siti Aisyah"); // its .docx shown beside it, not to retype
    fireEvent.change(field, { target: { value: "Siti for ACME" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => { expect(onRenamed).toHaveBeenCalledWith("Siti for ACME.docx"); });
    expect(put).toHaveBeenCalledWith("/v1/formatted-cvs/{documentId}/name", { params: { path: { documentId: "doc_1" } }, body: { fileName: "Siti for ACME" } });
    expect(screen.queryByRole("textbox", { name: "The CV's name" })).toBeNull();
  });

  it("keeps the name it had on Escape, without closing the editor around it", () => {
    const put = vi.spyOn(api, "PUT");
    const { onEscape } = show();
    fireEvent.click(screen.getByRole("button", { name: "Rename the CV" }));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "The CV's name" }), { key: "Escape" });
    expect(screen.getByText("Hyppies CV - Siti Aisyah.docx")).toBeTruthy();
    expect(onEscape).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it("says why a blind CV's name was refused, and keeps the field open to fix it", async () => {
    vi.spyOn(api, "PUT").mockResolvedValue(failure("CV_NOT_BLIND", "A blind CV's name may not show the candidate's name.", undefined, 422));
    show();
    fireEvent.click(screen.getByRole("button", { name: "Rename the CV" }));
    fireEvent.change(screen.getByRole("textbox", { name: "The CV's name" }), { target: { value: "Siti Aisyah" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the name" }));
    expect(await screen.findByText(/may not show the candidate's name/)).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "The CV's name" })).toBeTruthy();
  });

  it("refreshes the CV where its pane shows and downloads it, not only the candidate's list", async () => {
    vi.spyOn(api, "PUT").mockResolvedValue(ok({ fileName: "Siti for ACME.docx" }));
    const { client, onRenamed } = show();
    const refreshed = vi.spyOn(client, "invalidateQueries");
    fireEvent.click(screen.getByRole("button", { name: "Rename the CV" }));
    fireEvent.change(screen.getByRole("textbox", { name: "The CV's name" }), { target: { value: "Siti for ACME" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the name" }));
    await waitFor(() => { expect(onRenamed).toHaveBeenCalled(); });
    expect(refreshed).toHaveBeenCalledWith({ queryKey: ["document", "doc_1"] });
    expect(refreshed).toHaveBeenCalledWith({ queryKey: ["documents", "cand_1"] });
  });

  it("keeps the name on Escape from its buttons too, and leaves the editor open", () => {
    const { onEscape } = show();
    fireEvent.click(screen.getByRole("button", { name: "Rename the CV" }));
    fireEvent.keyDown(screen.getByRole("button", { name: "Keep the name it had" }), { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "The CV's name" })).toBeNull();
    expect(onEscape).not.toHaveBeenCalled();
  });

  it("does not save on the Enter that picks a character in an input method", () => {
    const put = vi.spyOn(api, "PUT");
    show();
    fireEvent.click(screen.getByRole("button", { name: "Rename the CV" }));
    const field = screen.getByRole("textbox", { name: "The CV's name" });
    fireEvent.change(field, { target: { value: "西蒂" } });
    fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    expect(put).not.toHaveBeenCalled();
  });

  it("shows the extension the file has: a formatted CV uploaded as a PDF stays one", () => {
    show(vi.fn(), vi.fn(), "Siti formatted.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Rename the CV" }));
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "The CV's name" }).value).toBe("Siti formatted");
    expect(screen.getByText(".pdf")).toBeTruthy();
  });
});
