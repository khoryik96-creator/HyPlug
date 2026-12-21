import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { failure, ok, renderWithClient } from "../../test-utils";
import { WORKING_EVENT } from "../SessionKeeper";
import { loadOffice } from "./OfficeEditor";
import { useEditCv } from "./useEditCv";

const doc = { id: "doc_1", fileName: "Hyppies CV - Siti Aisyah.docx", source: "formatted" } as Schemas["Document"];
const edit = (over: Partial<Schemas["OfficeEdit"]> = {}): Schemas["OfficeEdit"] => ({
  documentId: "doc_1", key: "doc_1-a1", blind: false, uploaded: false, kept: false, keptBy: null, keptByYou: false, state: "open", savedDocumentId: null, message: null, updatedAt: "2026-11-30T09:00:00Z", editor: null, ...over,
});
const editor: Schemas["OfficeEditor"] = {
  scriptUrl: "/office/web-apps/apps/api/documents/api.js",
  config: { document: { key: "doc_1", title: "Hyppies CV - Siti Aisyah.docx" }, editorConfig: { mode: "edit" }, token: "signed" },
};

const made: { id: string; config: Record<string, unknown> }[] = [];
const destroyed = vi.fn();
class DocEditor {
  constructor(id: string, config: Record<string, unknown>) {
    made.push({ id, config });
    (config.events as { onAppReady: () => void }).onAppReady();
  }
  destroyEditor() { destroyed(); }
}

let now = edit();
function serve(opened: Schemas["OfficeEdit"]) {
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok(opened));
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/formatted-cvs/office-editing" ? { enabled: true } : now))) as never);
  return post;
}

function Harness({ onSaved }: { onSaved: (id: string) => void }) {
  const e = useEditCv({ candidateId: "cand_1", runs: [], canEdit: true, onSaved, onFormatAgain: vi.fn() });
  return <>{e.button(doc)}{e.panels(doc.id)}</>;
}

beforeEach(() => {
  made.length = 0;
  destroyed.mockReset();
  window.DocsAPI = { DocEditor };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete window.DocsAPI;
});

async function openIt(onSaved = vi.fn()) {
  renderWithClient(<Harness onSaved={onSaved} />);
  await act(() => Promise.resolve());
  fireEvent.click(screen.getByRole("button", { name: "Edit this CV" }));
  await screen.findByRole("dialog", { name: "Edit Hyppies CV - Siti Aisyah.docx" });
  await waitFor(() => { expect(made).toHaveLength(1); });
  return onSaved;
}

describe("a formatted CV in the Word-like editor", () => {
  it("opens the Word file in the editor, signed as the server gave it", async () => {
    const post = serve(edit({ editor }));
    await openIt();
    expect(post).toHaveBeenCalledWith("/v1/formatted-cvs/{documentId}/office-edit", { params: { path: { documentId: "doc_1" } } });
    expect(made[0]?.id).toBe("office-doc_1");
    expect(made[0]?.config).toMatchObject({ ...editor.config, width: "100%", height: "100%" });
    expect(screen.queryByText("Blind")).toBeNull();
    expect(screen.queryByRole("status", { name: /Opening/ })).toBeNull();
  });

  it("tells the person opening it that the file holds someone's unsaved changes kept from an earlier edit, and whose", async () => {
    serve(edit({ editor, kept: true, keptBy: "Arif Rahman" }));
    await openIt();
    const note = screen.getByRole("note");
    expect(note.textContent).toContain("This file holds Arif Rahman’s changes from an earlier edit, which were not saved yet.");
    expect(note.textContent).toContain("Closing it without a change leaves them unsaved");
    cleanup();
    made.length = 0;
    vi.restoreAllMocks();
    serve(edit({ editor, kept: true, keptBy: "Dana Lim", keptByYou: true }));
    await openIt();
    expect(screen.getByRole("note").textContent).toBe("This file holds your changes from an earlier edit, which were not saved: check them and close it to save them.");
  });

  it("says nothing of kept changes when there are none, and says changes are kept when whose is not known", async () => {
    serve(edit({ editor }));
    await openIt();
    expect(screen.queryByRole("note")).toBeNull();
    cleanup();
    made.length = 0;
    vi.restoreAllMocks();
    serve(edit({ editor, kept: true }));
    await openIt();
    expect(screen.getByRole("note").textContent).toContain("This file holds changes from an earlier edit, which were not saved yet.");
  });

  it("counts typing in the editor's frame as working, so the tab is not signed out as idle", async () => {
    serve(edit({ editor }));
    await openIt();
    const working = vi.fn();
    window.addEventListener(WORKING_EVENT, working);
    try {
      (made[0]?.config.events as { onDocumentStateChange: (e: { data: boolean }) => void }).onDocumentStateChange({ data: true });
      expect(working).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener(WORKING_EVENT, working);
    }
  });

  it("says a blind CV is checked before it is saved", async () => {
    serve(edit({ editor, blind: true }));
    await openIt();
    expect(screen.getByText("Blind")).toBeTruthy();
    expect(screen.getByText(/checked for the candidate's name, email and phone/)).toBeTruthy();
  });

  it("says an uploaded CV stays as it was, its edit saved beside it", async () => {
    serve(edit({ editor, uploaded: true }));
    await openIt();
    expect(screen.getByText(/An uploaded CV: it stays as it was, and your changes are saved beside it as a new formatted CV/)).toBeTruthy();
  });

  it("says nothing of uploads for a CV HyPlug made", async () => {
    serve(edit({ editor }));
    await openIt();
    expect(screen.queryByText(/An uploaded CV/)).toBeNull();
  });

  it("says plainly why a formatted CV does not open", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ enabled: true }));
    vi.spyOn(api, "POST").mockResolvedValue(failure("OFFICE_NOT_EDITABLE",
      "This formatted CV is an old Word file (.doc), and the Word-like editor opens only .docx files: open it in Word, save it as a Word Document (.docx) and upload that as a formatted CV to edit it here.", undefined, 409));
    renderWithClient(<Harness onSaved={vi.fn()} />);
    await act(() => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Edit this CV" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("is an old Word file (.doc)");
    expect(alert.textContent).toContain("save it as a Word Document (.docx)");
    expect(made).toHaveLength(0);
  });

  it("asks how its own edit went, and is not shown another edit's outcome", async () => {
    serve(edit({ editor }));
    const onSaved = await openIt();
    now = edit();
    fireEvent.click(screen.getByRole("button", { name: "Close and save" }));
    expect((await screen.findByRole("status")).textContent).toContain("Saving your changes");
    expect(api.GET).toHaveBeenCalledWith("/v1/formatted-cvs/{documentId}/office-edit", { params: { path: { documentId: "doc_1" }, query: { key: "doc_1-a1" } } });
    // Someone opened the CV again, twice since: a new edit, saved, but not this one.
    now = edit({ key: "doc_1-c3", state: "saved", savedDocumentId: "doc_9" });
    expect((await screen.findByText(/Your edit has ended and the CV was opened again since/, {}, { timeout: 4000 })).textContent).toContain("they show in the list");
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.queryByText(/Not saved/)).toBeNull();
  });

  it("saves it on close, and shows the saved one", async () => {
    serve(edit({ editor }));
    const onSaved = await openIt();
    now = edit();
    fireEvent.click(screen.getByRole("button", { name: "Close and save" }));
    expect(destroyed).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect((await screen.findByRole("status")).textContent).toContain("Saving your changes");
    now = edit({ state: "saved", savedDocumentId: "doc_2" });
    await waitFor(() => { expect(onSaved).toHaveBeenCalledWith("doc_2"); }, { timeout: 4000 });
    await waitFor(() => { expect(screen.queryByRole("status")).toBeNull(); });
  });

  it("says why it was not saved, and opens it again to fix it", async () => {
    const post = serve(edit({ editor, blind: true }));
    const onSaved = await openIt();
    now = edit({ blind: true, state: "refused", message: "This blind CV would show the candidate's email: open it again, take it out and close it to save." });
    fireEvent.click(screen.getByRole("button", { name: "Close and save" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Not saved: This blind CV would show the candidate's email");
    fireEvent.click(screen.getByRole("button", { name: "Open again" }));
    await waitFor(() => { expect(made).toHaveLength(2); });
    expect(post).toHaveBeenCalledTimes(2);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("shows nothing more when it was closed unchanged", async () => {
    serve(edit({ editor }));
    const onSaved = await openIt();
    now = edit({ state: "unchanged" });
    fireEvent.click(screen.getByRole("button", { name: "Close and save" }));
    await waitFor(() => { expect(screen.queryByRole("status")).toBeNull(); });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("shows this edit's outcome, never the last one's", async () => {
    serve(edit({ editor }));
    const onSaved = await openIt();
    now = edit({ state: "unchanged" });
    fireEvent.click(screen.getByRole("button", { name: "Close and save" }));
    await waitFor(() => { expect(screen.queryByRole("status")).toBeNull(); });

    now = edit(); // the server: open again
    fireEvent.click(screen.getByRole("button", { name: "Edit this CV" }));
    await waitFor(() => { expect(made).toHaveLength(2); });
    fireEvent.click(screen.getByRole("button", { name: "Close and save" }));
    expect((await screen.findByRole("status")).textContent, "not the last edit's 'unchanged'").toContain("Saving your changes");
    expect(screen.getByRole("button", { name: "Edit this CV" })).toHaveProperty("disabled", true);
    now = edit({ state: "saved", savedDocumentId: "doc_2" });
    await waitFor(() => { expect(onSaved).toHaveBeenCalledWith("doc_2"); }, { timeout: 4000 });
  });

  it("shows nothing to wait for when the editor never opened the file", async () => {
    serve(edit({ editor }));
    window.DocsAPI = { DocEditor: class { destroyEditor() { destroyed(); } } };
    renderWithClient(<Harness onSaved={vi.fn()} />);
    await act(() => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Edit this CV" }));
    await screen.findByRole("dialog");
    fireEvent.click(await screen.findByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("status"), "no endless 'Saving your changes'").toBeNull();
  });

  it("tries the editor's script again after it loaded without the editor", async () => {
    delete window.DocsAPI;
    const got = loadOffice("/office/broken.js");
    document.head.querySelector<HTMLScriptElement>('script[src="/office/broken.js"]')?.onload?.(new Event("load"));
    await expect(got).rejects.toThrow("did not load");
    window.DocsAPI = { DocEditor };
    await expect(loadOffice("/office/broken.js")).resolves.toBeTruthy();
  });

  it("says so when the editor cannot be reached", async () => {
    delete window.DocsAPI;
    const got = loadOffice("/office/missing.js");
    const script = document.head.querySelector<HTMLScriptElement>('script[src="/office/missing.js"]');
    script?.onerror?.(new Event("error"));
    await expect(got).rejects.toThrow("could not be reached");
    expect(document.head.querySelector('script[src="/office/missing.js"]')).toBeNull();
  });
});
