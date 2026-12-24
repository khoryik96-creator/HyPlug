// The email pane's small boxes stay whole. The page lays nothing out in these
// tests, so each part of it is given the rectangle it has in a real window.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { ok, renderWithClient, testMe } from "../../test-utils";
import { EmailReactions } from "./EmailReactions";
import { OutlookAttachments } from "./OutlookAttachments";
import { resetCvImports } from "./outlookCvImports";
import { OutlookMessageRow } from "./OutlookMessageList";
import { usePaneBox } from "./usePaneBox";

const IMPORTS = "hiringplug.outlook.cvImports";
type Rect = [left: number, top: number, width: number, height: number];
const rects: Record<string, Rect> = {};
/** The window's size, and where each part (a selector) stands in it. */
function laidOut(width: number, height: number, parts: Record<string, Rect>) {
  vi.stubGlobal("innerHeight", height);
  Object.assign(rects, { html: [0, 0, width, height] satisfies Rect, ...parts });
}

beforeEach(() => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const [left, top, width, full] = Object.entries(rects).find(([selector]) => this.matches(selector))?.[1] ?? [0, 0, 0, 0];
    const most = this instanceof HTMLElement ? /([\d.]+)px/.exec(this.style.maxHeight)?.[1] : undefined;
    const height = Math.min(full, Number(most ?? Infinity)); // no higher than it may be
    return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) };
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetCvImports();
  window.localStorage.removeItem(IMPORTS);
  for (const selector of Object.keys(rects)) Reflect.deleteProperty(rects, selector);
});

const me = testMe(["intake:create"]);
const files = ["Dana Lim CV.pdf", "Arif Rahman CV.pdf"].map((fileName, i) => ({ id: `file${String(i)}`, fileName, sizeBytes: 4000, downloadable: true, savable: true }));

/** The message being read, with two CVs of which the first is imported, and its text in a frame of its own. */
async function readMessage(children?: ReactNode) {
  const now = new Date().toISOString();
  window.localStorage.setItem(IMPORTS, JSON.stringify([{ userId: me.user.id, messageId: "omg_test", attachmentId: "file0", fileName: "Dana Lim CV.pdf",
    status: "created", importId: "cvi_1", itemId: "cvit_1", candidateId: "cand_dana", at: now, doneAt: now, seen: true }]));
  vi.spyOn(api, "GET").mockImplementation((path) => Promise.resolve(
    path === "/v1/outlook/messages/{messageId}/attachments" ? ok({ items: files, more: false }) : ok({ items: [], lists: [], reactions: [] })));
  renderWithClient(<section className="outlook-workspace"><section className="outlook-reading" aria-label="Pane">
    <h3>Two candidates</h3>{children}
    <OutlookAttachments messageId="omg_test" canImportCv userId={me.user.id} />
    <iframe title="Message" />
  </section></section>);
  const tick = await screen.findByLabelText("Uploaded: Dana Lim CV.pdf");
  const box = tick.nextElementSibling as HTMLElement, wrap = tick.parentElement as HTMLDetailsElement;
  return { tick, box, wrap };
}
const DOCKED = { ".outlook-workspace": [885, 150, 466, 1100], ".outlook-reading": [936, 440, 412, 810] } satisfies Record<string, Rect>;
const TICK = ".outlook-import-wrap > summary", BOX = ".outlook-import-panel";

describe("what became of an imported CV", () => {
  it.each<[string, () => void, Partial<CSSStyleDeclaration>]>([
    ["docked, its button at the left", () => { laidOut(1361, 900, { ...DOCKED, [TICK]: [1001, 793, 36, 36], [BOX]: [0, 0, 263, 39] }); },
      { left: "1001px", top: "833px", bottom: "auto" }],
    ["docked at its narrowest", () => { laidOut(1055, 900, { ".outlook-workspace": [690, 150, 354, 1100], ".outlook-reading": [740, 440, 303, 810], [TICK]: [805, 469, 36, 36], [BOX]: [0, 0, 263, 39] }); },
      { left: "748px", top: "509px", bottom: "auto" }],
    ["wide, its button at the right", () => { laidOut(1440, 900, { ".outlook-workspace": [19, 150, 1402, 700], ".outlook-reading": [612, 210, 809, 640], [TICK]: [1320, 431, 36, 36], [BOX]: [0, 0, 263, 39] }); },
      { left: "1093px", top: "471px", bottom: "auto" }],
    ["at the lower edge: above its button", () => { laidOut(1361, 660, { ...DOCKED, [TICK]: [1001, 618, 36, 36], [BOX]: [0, 0, 263, 146] }); },
      { left: "1001px", top: "auto", bottom: "46px" }],
    ["wider than the message pane, beside a docked draft", () => { laidOut(1361, 900, { ".outlook-workspace": [25, 150, 677, 700], ".outlook-reading": [611, 210, 90, 640], [TICK]: [640, 581, 36, 36], [BOX]: [0, 0, 263, 39] }); },
      { left: "431px", top: "621px", bottom: "auto" }],
  ])("is whole inside the pane: %s", async (_where, layOut, at) => {
    layOut();
    const { tick, box } = await readMessage();
    fireEvent.click(tick);
    expect({ left: box.style.left, top: box.style.top, bottom: box.style.bottom }).toEqual(at);
  });

  it("closes on a press elsewhere, in the message too, and on Escape; its tip does not show under it", async () => {
    laidOut(1361, 900, { ...DOCKED, [TICK]: [1001, 793, 36, 36], [BOX]: [0, 0, 263, 39] });
    const { tick, wrap } = await readMessage();
    const outside = vi.fn();
    document.body.addEventListener("keydown", outside);
    expect([wrap.open, tick.getAttribute("data-tip")]).toEqual([false, "CV uploaded"]);
    fireEvent.click(tick);
    expect([wrap.open, tick.getAttribute("data-tip")]).toEqual([true, null]);
    fireEvent.pointerDown(within(wrap).getByRole("status"));
    expect(wrap.open, "a press in the box").toBe(true);
    fireEvent.pointerDown(screen.getByText("Two candidates"));
    expect(wrap.open, "a press elsewhere").toBe(false);

    fireEvent.click(tick);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect([wrap.open, document.activeElement]).toEqual([false, tick]);
    expect(outside, "the box alone hears it, not the docked pane").not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(outside, "closed: the pane hears it again").toHaveBeenCalledOnce();
    document.body.removeEventListener("keydown", outside);

    fireEvent.click(tick);
    fireEvent.blur(window); // another window or tab
    await new Promise((r) => setTimeout(r, 5));
    expect(wrap.open).toBe(true);
    screen.getByTitle("Message").focus(); // a press in the message: the keys go to its frame
    fireEvent.blur(window);
    await waitFor(() => { expect(wrap.open).toBe(false); });
  });

  it("closes when the pane is scrolled from under it, not when the page beside is", async () => {
    laidOut(1361, 900, { ...DOCKED, [TICK]: [1001, 793, 36, 36], [BOX]: [0, 0, 263, 39] });
    const { tick, wrap } = await readMessage();
    fireEvent.click(tick);
    fireEvent.scroll(document);
    expect(wrap.open).toBe(true);
    rects[TICK] = [1001, 700, 36, 36];
    fireEvent.scroll(screen.getByLabelText("Pane"));
    expect(wrap.open).toBe(false);
  });
});

it("places a box again when what it says grows while it is open", () => {
  function Import({ says }: { says: string }) {
    const { root, open, setOpen } = usePaneBox<HTMLDivElement>();
    return <div ref={root}><button type="button" onClick={() => { setOpen(!open); }}>How it went</button>{open && <p className={says ? "long" : "short"}>{says || "Reading the CV…"}</p>}</div>;
  }
  laidOut(390, 844, { button: [84, 740, 36, 36], ".short": [0, 0, 263, 39], ".long": [0, 0, 263, 146] });
  const { rerender } = render(<Import says="" />);
  fireEvent.click(screen.getByRole("button"));
  expect(screen.getByText("Reading the CV…").style.top).toBe("780px");
  rerender(<Import says="This file could not be read as a CV." />);
  const box = screen.getByText("This file could not be read as a CV.");
  expect([box.style.top, box.style.bottom], "no room below any more").toEqual(["auto", "108px"]);
  expect(box.style.maxHeight, "whole, not as high as the room it had").toBe("");
});

it("scrolls inside a box that is higher than any room there is, and keeps it there as it is drawn again", () => {
  function List() {
    const { root, open, setOpen } = usePaneBox<HTMLDivElement>();
    return <div ref={root}><button type="button" onClick={() => { setOpen(!open); }}>Folders</button>{open && <p>All the folders</p>}</div>;
  }
  laidOut(1361, 480, { button: [1311, 267, 26, 26], p: [0, 0, 325, 330] });
  const { rerender } = render(<List />);
  fireEvent.click(screen.getByRole("button"));
  for (let drawn = 0; drawn < 3; drawn++) {
    const { top, bottom, maxHeight } = screen.getByText("All the folders").style;
    expect({ top, bottom, maxHeight }).toEqual({ top: "auto", bottom: "217px", maxHeight: "199px" });
    rerender(<List />);
  }
});

it("opens Move to whole beside a short list, its last message's too, and shuts it on a press elsewhere", () => {
  const item: Schemas["OutlookMessage"] = { id: "omg_test", folderId: "in", conversation: "t", subject: "Offer letter", sender: "mei.tan@example.test", senderName: "Mei Tan",
    receivedAt: "2026-12-22T03:10:00Z", isRead: true, isDraft: false, hasAttachments: false, participants: [], webUrl: null, flagged: false };
  const folders: Schemas["OutlookMailFolder"][] = ["Inbox", "Archive"].map((name) => ({ id: name, name, kind: "", parentId: null, unread: 0 }));
  // The docked pane at its narrowest: the menu is wider than the list, and the list ends just under its button.
  laidOut(1055, 900, { ".outlook-workspace": [690, 150, 354, 1100], ".outlook-messages": [740, 238, 303, 184], ".outlook-move > summary": [1010, 387, 26, 26], ".outlook-move-menu": [0, 0, 325, 330] });
  render(<section className="outlook-workspace"><div className="outlook-messages">
    <OutlookMessageRow item={item} selected={false} folders={folders} onOpen={vi.fn()} onMove={vi.fn()} onFlag={vi.fn()} />
  </div></section>);
  const button = screen.getByLabelText("Move to"), menu = screen.getByRole("menu", { name: "Move to folder" });
  fireEvent.click(button);
  expect([menu.style.left, menu.style.top], "inside the mail pane").toEqual(["711px", "417px"]);
  fireEvent.pointerDown(screen.getByText("Mei Tan"));
  expect(button.closest("details")?.open).toBe(false);
});

it("opens the reactions whole when their button stands at the pane's right", async () => {
  laidOut(1055, 900, { ".outlook-workspace": [690, 150, 354, 1100], ".outlook-reading": [740, 440, 303, 810], ".email-reaction.add": [960, 750, 43, 36], ".email-react-picker": [0, 0, 217, 51] });
  await readMessage(<EmailReactions messageKey="made-up@example.test" />);
  fireEvent.click(screen.getByRole("button", { name: "React" }));
  const picker = screen.getByRole("menu", { name: "Choose a reaction" });
  expect([picker.style.left, picker.style.top]).toEqual(["786px", "790px"]);
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(screen.queryByRole("menu", { name: "Choose a reaction" })).toBeNull();
});
