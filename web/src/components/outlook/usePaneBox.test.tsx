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
    const [left, top, wide, full] = Object.entries(rects).find(([selector]) => this.matches(selector))?.[1] ?? [0, 0, 0, 0];
    const most = this instanceof HTMLElement ? /([\d.]+)px/.exec(this.style.maxHeight)?.[1] : undefined;
    const height = Math.min(full, Number(most ?? Infinity)); // no higher than it may be
    const width = wide + (height < full ? 15 : 0); // then with a scroll bar, as on Windows
    this.scrollTop = Math.min(this.scrollTop, full - height); // and scrolled no further than it goes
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

describe("Move to", () => {
  const item: Schemas["OutlookMessage"] = { id: "omg_test", folderId: "in", conversation: "t", subject: "Offer letter", sender: "mei.tan@example.test", senderName: "Mei Tan",
    receivedAt: "2026-12-22T03:10:00Z", isRead: true, isDraft: false, hasAttachments: false, participants: [], webUrl: null, flagged: false };
  const folders: Schemas["OutlookMailFolder"][] = ["Inbox", "Archive"].map((name) => ({ id: name, name, kind: "", parentId: null, unread: 0 }));
  const BUTTON = ".outlook-move > summary", LIST = ".outlook-move-menu";
  const list = () => <section className="outlook-workspace"><div className="outlook-messages" aria-label="Messages">
    <OutlookMessageRow item={item} selected={false} folders={folders} onOpen={vi.fn()} onMove={vi.fn()} onFlag={vi.fn()} />
  </div></section>;
  function drawn() {
    const { rerender } = render(list());
    const button = screen.getByLabelText("Move to"), menu = screen.getByRole("menu", { name: "Move to folder" });
    return { button, menu, drawAgain: () => { rerender(list()); }, isOpen: () => button.closest("details")?.open };
  }
  /** A laptop's low window, its wide Outlook page: more folders than there is room for under a message half way down. */
  const LAPTOP = { ".outlook-workspace": [19, 150, 1328, 500], ".outlook-messages": [227, 205, 380, 440], [LIST]: [0, 0, 246, 330] } satisfies Record<string, Rect>;

  it("opens whole beside a short list, its last message's too, and shuts on a press elsewhere", () => {
    // The docked pane at its narrowest: the menu is wider than the list, and the list ends just under its button.
    laidOut(1055, 900, { ".outlook-workspace": [690, 150, 354, 1100], ".outlook-messages": [740, 238, 303, 184], [BUTTON]: [1010, 387, 26, 26], [LIST]: [0, 0, 325, 330] });
    const { button, menu, isOpen } = drawn();
    fireEvent.click(button);
    expect([menu.style.left, menu.style.top], "inside the mail pane").toEqual(["711px", "417px"]);
    fireEvent.pointerDown(screen.getByText("Mei Tan"));
    expect(isOpen()).toBe(false);
  });

  it("has the room there is each time it opens, not the room it had the last time", () => {
    laidOut(1366, 657, { ...LAPTOP, [BUTTON]: [571, 343, 26, 26] });
    const { button, menu } = drawn();
    const at = () => ({ left: menu.style.left, top: menu.style.top, maxHeight: menu.style.maxHeight });
    fireEvent.click(button);
    expect(at(), "up to its button's right edge, scroll bar and all").toEqual({ left: "336px", top: "373px", maxHeight: "276px" });
    fireEvent.keyDown(document.body, { key: "Escape" });
    rects[BUTTON] = [571, 337, 26, 26]; // the messages scrolled a little
    fireEvent.click(button);
    expect(at(), "its last folder is not below the window").toEqual({ left: "336px", top: "367px", maxHeight: "282px" });
    fireEvent.keyDown(document.body, { key: "Escape" });
    rects[BUTTON] = [571, 240, 26, 26];
    fireEvent.click(button);
    expect(at(), "room for all of it").toEqual({ left: "351px", top: "270px", maxHeight: "" });
  });

  it("stays at the folders it was scrolled to when the mail is drawn again, with the room there is then", () => {
    laidOut(1366, 657, { ...LAPTOP, [BUTTON]: [571, 343, 26, 26] });
    const { button, menu, drawAgain } = drawn();
    fireEvent.click(button);
    menu.scrollTop = 54; // its last folders
    drawAgain();
    expect([menu.style.maxHeight, menu.scrollTop]).toEqual(["276px", 54]);
    rects[BUTTON] = [571, 312, 26, 26]; // "Checking Outlook for new mail…" above it has gone
    drawAgain();
    expect([menu.style.top, menu.style.maxHeight]).toEqual(["342px", "307px"]);
  });

  it("stays open when it is scrolled itself, or the page beside the pane, also once the pane has moved", () => {
    laidOut(1366, 657, { ...LAPTOP, [BUTTON]: [571, 343, 26, 26] });
    const { button, menu, drawAgain, isOpen } = drawn();
    fireEvent.click(button);
    rects[BUTTON] = [571, 312, 26, 26];
    drawAgain();
    fireEvent.scroll(document);
    expect(isOpen(), "the page beside the pane").toBe(true);
    rects[BUTTON] = [571, 289, 26, 26]; // the note on an email just sent got shorter: the messages are not drawn again
    fireEvent.scroll(menu);
    expect(isOpen(), "to a folder further down").toBe(true);
    fireEvent.scroll(screen.getByLabelText("Messages"));
    expect(isOpen(), "the messages, from under it").toBe(false);
  });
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
