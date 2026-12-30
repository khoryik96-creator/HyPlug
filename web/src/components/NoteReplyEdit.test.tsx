// A reply changed or deleted in its place (1.305.0): your own as your own
// notes, anyone's with the same permission as anyone's notes; and what is asked
// before replies are lost with their note, or with the panel beside a list.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Note, type Permission } from "../api/client";
import { setToken } from "../auth";
import { failure, ok, renderWithClient, sentBody } from "../test-utils";
import { SideNotes } from "./list/beside/SideNotes";
import { BEN, COMPANY, FARAH, MAY, ME, noteOf, replyOf, said, serveNotes, tokenOf, typeIn } from "./repliesTestApi";
import { Timeline } from "./Timeline";
import { useUnsavedInside } from "./unsavedInside";

const mine = replyOf("nrep_1", "@Ben Tan I'll call them", { authorId: ME, authorName: "Aina Yusof", mentions: [{ id: BEN, name: "Ben Tan" }] });
const theirs = replyOf("nrep_2", "They are closed today", { createdAt: "2026-12-02T11:00:00Z" });
const noContent = () => ({ data: undefined, error: undefined, response: new Response(null, { status: 204 }) }) as never;
let held: { notes: Note[] };
const open = async (permissions: Permission[] = MAY) => {
  renderWithClient(<Timeline subjectType="company" subjectId={COMPANY} permissions={permissions} />);
  return screen.findByRole("article", { name: "Note" });
};
const row = (id: string) => within(document.getElementById(`reply-${id}`) as HTMLElement);
const editor = () => within(screen.getByRole("form", { name: "Edit the reply" }));
const editBox = () => editor().getByRole<HTMLTextAreaElement>("textbox", { name: "Reply" });

beforeEach(() => {
  setToken(tokenOf(ME));
  held = { notes: [noteOf("note_1", "Their HR is back on Monday", { replies: [mine, theirs] })] };
  serveNotes(held);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); });

describe("changing a reply", () => {
  it("sends its new words with the version read, and shows them once they are saved", async () => {
    await open();
    const patch = vi.spyOn(api, "PATCH").mockImplementation((() => {
      const saved = { ...mine, body: "@Ben Tan I'll call them at 3", version: 2 };
      held.notes = [noteOf("note_1", "Their HR is back on Monday", { replies: [saved, theirs] })];
      return Promise.resolve(ok(saved));
    }) as never);
    fireEvent.click(row("nrep_1").getByRole("button", { name: "Edit reply" }));
    expect(document.activeElement).toBe(editBox());
    expect(editBox().value).toBe("@Ben Tan I'll call them");
    expect(row("nrep_1").queryByRole("button", { name: "Edit reply" }), "no buttons beside the one being changed").toBeNull();
    typeIn(editBox(), "@Ben Tan I'll call them at 3 ");
    const save = editor().getByRole<HTMLButtonElement>("button", { name: "Save" });
    expect(save.disabled, "not before it is known who can be tagged").toBe(true);
    await waitFor(() => { expect(save.disabled).toBe(false); });
    fireEvent.click(save);
    await waitFor(() => { expect(said()).toEqual(["@Ben Tan I'll call them at 3", "They are closed today"]); });
    expect(patch).toHaveBeenCalledWith("/v1/notes/{noteId}/replies/{replyId}", expect.objectContaining({ params: { path: { noteId: "note_1", replyId: "nrep_1" } } }));
    expect(sentBody(patch), "who is tagged did not change").toEqual({ version: 1, body: "@Ben Tan I'll call them at 3" });
    expect(screen.queryByRole("form", { name: "Edit the reply" })).toBeNull();
  });

  it("takes a tag out with its name, and puts one in", async () => {
    await open();
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(mine));
    fireEvent.click(row("nrep_1").getByRole("button", { name: "Edit reply" }));
    typeIn(editBox(), "I'll call them");
    fireEvent.click(editor().getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(sentBody(patch)).toEqual({ version: 1, body: "I'll call them", mentions: [] }); });
    await waitFor(() => { expect(screen.queryByRole("form", { name: "Edit the reply" })).toBeNull(); });
    fireEvent.click(row("nrep_1").getByRole("button", { name: "Edit reply" }));
    typeIn(editBox(), "@Ben Tan @Farah Aziz I'll call them");
    await waitFor(() => { expect(editor().getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled, "who that is, read first").toBe(false); });
    fireEvent.click(editor().getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(sentBody(patch, 1)).toEqual({ version: 1, body: "@Ben Tan @Farah Aziz I'll call them", mentions: [BEN, FARAH] }); });
  });

  it("sends nothing when nothing changed, nor on Cancel, and never an empty one", async () => {
    await open();
    const patch = vi.spyOn(api, "PATCH");
    fireEvent.click(row("nrep_1").getByRole("button", { name: "Edit reply" }));
    fireEvent.click(editor().getByRole("button", { name: "Save" }));
    expect(screen.queryByRole("form", { name: "Edit the reply" })).toBeNull();
    fireEvent.click(row("nrep_1").getByRole("button", { name: "Edit reply" }));
    typeIn(editBox(), "  ");
    expect(editor().getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
    fireEvent.click(editor().getByRole("button", { name: "Cancel" }));
    expect(said()[0]).toBe("@Ben Tan I'll call them");
    expect(patch).not.toHaveBeenCalled();
  });

  const changedByFarah = () => { held.notes = [noteOf("note_1", "Their HR is back on Monday", { replies: [{ ...mine, body: "Farah calls them", version: 2 }, theirs] })]; };
  const refused = () => failure("CONFLICT_STALE_VERSION", "This reply was changed by someone else. Reload it and try again.", undefined, 409);

  it("saves from the version it was opened at, though the notes were read again meanwhile", async () => {
    const { client } = renderWithClient(<Timeline subjectType="company" subjectId={COMPANY} permissions={MAY} />);
    await screen.findByRole("article", { name: "Note" });
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(refused());
    fireEvent.click(row("nrep_1").getByRole("button", { name: "Edit reply" }));
    typeIn(editBox(), "I'll call them at 3");
    changedByFarah();
    held.notes[0]?.replies?.push(replyOf("nrep_3", "Another one", { createdAt: "2026-12-02T12:00:00Z" }));
    await client.invalidateQueries({ queryKey: ["notes"] });
    await waitFor(() => { expect(said()).toHaveLength(3); }); // read again
    expect(editBox().value, "left alone").toBe("I'll call them at 3");
    fireEvent.click(editor().getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(sentBody(patch)).toEqual({ version: 1, body: "I'll call them at 3", mentions: [] }); });
  });

  it("keeps what was typed when someone else changed it meanwhile, says so, and Cancel shows theirs", async () => {
    await open();
    vi.spyOn(api, "PATCH").mockImplementation((() => { changedByFarah(); return Promise.resolve(refused()); }) as never);
    fireEvent.click(row("nrep_1").getByRole("button", { name: "Edit reply" }));
    typeIn(editBox(), "I'll call them at 3");
    fireEvent.click(editor().getByRole("button", { name: "Save" }));
    expect((await editor().findByRole("alert")).textContent).toContain("changed by someone else");
    expect(editBox().value).toBe("I'll call them at 3");
    fireEvent.click(editor().getByRole("button", { name: "Cancel" }));
    await waitFor(() => { expect(said()[0]).toBe("Farah calls them"); });
  });
});

describe("who may change or delete one", () => {
  it.each([
    [[...MAY], ["Edit reply", "Delete reply"], []],
    [["notes:read", "notes:create", "notes:update"], ["Edit reply"], []],
    [["notes:read", "notes:create", "notes:delete"], ["Delete reply"], []],
    [["notes:read", "notes:create"], [], []],
    [[...MAY, "notes.any:update"], ["Edit reply", "Delete reply"], ["Edit reply"]],
    [[...MAY, "notes.any:delete"], ["Edit reply", "Delete reply"], ["Delete reply"]],
  ] as [Permission[], string[], string[]][])("with %j: your own %j, a colleague's %j", async (permissions, own, colleagues) => {
    await open(permissions);
    const offered = (id: string) => row(id).queryAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(offered("nrep_1")).toEqual(own);
    expect(offered("nrep_2")).toEqual(colleagues);
  });

  it("asks before one is deleted, naming who wrote it, then takes it away", async () => {
    await open();
    const ask = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const del = vi.spyOn(api, "DELETE").mockImplementation((() => { held.notes = [noteOf("note_1", "Their HR is back on Monday", { replies: [theirs] })]; return Promise.resolve(noContent()); }) as never);
    fireEvent.click(row("nrep_1").getByRole("button", { name: "Delete reply" }));
    expect(ask).toHaveBeenCalledWith("Delete this reply by Aina Yusof? It cannot be undone.");
    expect(del).not.toHaveBeenCalled();
    fireEvent.click(row("nrep_1").getByRole("button", { name: "Delete reply" }));
    await waitFor(() => { expect(said()).toEqual(["They are closed today"]); });
    expect(del).toHaveBeenCalledWith("/v1/notes/{noteId}/replies/{replyId}", { params: { path: { noteId: "note_1", replyId: "nrep_1" } } });
  });
});

describe("the note a reply is under", () => {
  it("says how many replies go with it before it is deleted", async () => {
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    const all: Permission[] = [...MAY, "notes.any:delete"];
    for (const [replies, says] of [[[mine, theirs], " The 2 replies under it go too."], [[mine], " The reply under it goes too."], [[], ""]] as const) {
      held.notes = [noteOf("note_1", "Their HR is back on Monday", { replies: [...replies] })];
      const reader = await open(all);
      fireEvent.click(within(reader).getByRole("button", { name: "Delete note" }));
      expect(ask).toHaveBeenLastCalledWith(`Delete this note by Ben Tan?${says} It cannot be undone.`);
      cleanup();
    }
  });

  it("has no line for a reply while it is itself changed; what was begun is there again after", async () => {
    const reader = await open([...MAY, "notes.any:update"]);
    typeIn(within(reader).getByRole("textbox", { name: "Reply" }), "Half a reply");
    fireEvent.click(within(reader).getByRole("button", { name: "Edit" }));
    expect(within(reader).queryByRole("textbox", { name: "Reply" })).toBeNull();
    expect(within(reader).queryByRole("button", { name: "Reply" })).toBeNull();
    expect(said(), "the others are still read there").toHaveLength(2);
    fireEvent.click(within(reader).getByRole("button", { name: "Cancel" }));
    expect(within(reader).getByRole<HTMLTextAreaElement>("textbox", { name: "Reply" }).value).toBe("Half a reply");
  });
});

describe("beside a list", () => {
  function Panel() {
    const area = useRef<HTMLDivElement>(null);
    const mayClose = useUnsavedInside(area, ".note-line", () => undefined);
    return <div ref={area}><SideNotes kind="company" id={COMPANY} permissions={MAY} mayClose={mayClose} /></div>;
  }

  it("replies in the note opened there, and asks before another one takes a reply begun away", async () => {
    held.notes = [noteOf("note_1", "Their HR is back on Monday", { replies: [theirs] }), noteOf("note_2", "Asked for two more", { createdAt: "2026-12-01T09:00:00Z" })];
    renderWithClient(<Panel />);
    fireEvent.click(await screen.findByRole("button", { name: /Their HR is back.*1 reply/ }));
    expect(said()).toEqual(["They are closed today"]);
    const line = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Reply" });
    typeIn(line(), "I'll call them");
    const ask = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(screen.getByRole("button", { name: /Asked for two more/ }));
    expect(ask).toHaveBeenCalledWith("Close without saving what you changed?");
    expect(line().value).toBe("I'll call them");
    fireEvent.click(screen.getByRole("button", { name: /Asked for two more/ }));
    expect(line().value, "another note's line").toBe("");
  });
});
