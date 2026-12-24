import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { Bola } from "./Bola";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));

const ALLOWED: Permission[] = ["assistant:use"];
const ANSWER = "Call Dana Lim first.";

/** The chat, open, with one answer in it; everything the screen is asked for is made up. */
async function openChat() {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/assistant" ? { enabled: true, usedPercent: 10 } : {
    items: [{ id: "a1", subjectType: "chat", subjectId: "me", kind: "question", question: "Who to call?", status: "done", answer: ANSWER, error: null, people: [], actions: [], createdAt: "2026-12-24T03:30:00Z" }],
  }))) as never);
  renderWithClient(<Bola permissions={ALLOWED} />);
  fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
  const chat = await screen.findByRole("dialog", { name: "Bola" });
  const said = await within(chat).findByText(ANSWER);
  return { chat, said, body: chat.querySelector(".bola-chat-body") as HTMLElement, box: within(chat).getByLabelText<HTMLTextAreaElement>("Ask Bola"), folded: () => chat.classList.contains("min") };
}

type At = { clientX: number; clientY: number };
/** Two quick clicks as a browser sends them; the second may land on something else than the first, and let go elsewhere than it went down. */
function twice(first: Element, second: Element = first, at: At = { clientX: 5, clientY: 5 }, letGo: At = at) {
  [first, second].forEach((el, i) => {
    const up = i ? letGo : at;
    fireEvent.mouseDown(el, { ...at, detail: i + 1 }); fireEvent.mouseUp(el, { ...up, detail: i + 1 }); fireEvent.click(el, { ...up, detail: i + 1 });
  });
  fireEvent.doubleClick(second, { ...letGo, detail: 2 });
}

/** The words a browser picks for a double click, also for one beside them. */
function picks(text: Node) {
  const picked = window.getSelection() as Selection;
  picked.selectAllChildren(text);
  return picked;
}

// jsdom draws nothing: the answer stands on two lines, the second one short.
const LINES = [{ left: 40, right: 170, top: 100, bottom: 116 }, { left: 40, right: 90, top: 121, bottom: 137 }];
beforeEach(() => {
  localStorage.removeItem("hyplug.bola.side");
  Range.prototype.getClientRects = function rects(this: Range) { return (this.toString() === ANSWER ? LINES : []) as unknown as DOMRectList; };
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.getSelection()?.removeAllRanges(); Reflect.deleteProperty(Range.prototype, "getClientRects"); });

describe("a double click on Bola's open chat (1.261.15)", () => {
  it("folds it to its small bar: on its top, on an empty place among the messages and under the question box", async () => {
    const { chat, body, box, folded } = await openChat();
    fireEvent.change(box, { target: { value: "find Dana" } });
    for (const place of [within(chat).getByText("Bola"), body, chat.querySelector(".bola-hint") as Element]) {
      fireEvent.click(place);
      expect(folded(), "one click leaves it open").toBe(false);
      twice(place);
      expect(folded()).toBe(true);
      expect(box.closest("form")?.hidden, "only the bar is left").toBe(true);
      fireEvent.click(within(chat).getByRole("button", { name: "Open the chat" }));
      expect(folded()).toBe(false);
    }
    expect(box.value, "what was being typed is still there").toBe("find Dana");
  });

  it("picks a word on an answer's words, to copy it; on the empty place beside them it folds", async () => {
    const { said, folded } = await openChat();
    const picked = picks(said);
    for (const [where, clientX, clientY] of [["on a word", 55, 110], ["on the end of a line's last letter", 171, 110], ["between two lines", 55, 118], ["on the short line", 85, 130]] as const) {
      twice(said, said, { clientX, clientY });
      expect(folded(), where).toBe(false);
      expect(picked.toString(), `${where}: still picked`).toBe(ANSWER);
    }
    const cleared = vi.spyOn(picked, "removeAllRanges");
    twice(said, said, { clientX: 140, clientY: 130 }); // beside the short line; the browser picks the nearest word here too
    expect(folded()).toBe(true);
    expect(cleared, "nothing stays picked").toHaveBeenCalledOnce();
  });

  it("stays open while words are picked by drawing over them, wherever the mouse lets go", async () => {
    const { said, body, folded } = await openChat();
    const picked = picks(said);
    twice(said, said, { clientX: 173, clientY: 110 }, { clientX: 178, clientY: 110 }); // from the line's last word just past its end
    expect(folded()).toBe(false);
    twice(body, body, { clientX: 260, clientY: 110 }, { clientX: 20, clientY: 150 }); // from beside the words, over them
    expect(folded()).toBe(false);
    expect(picked.toString()).toBe(ANSWER);
  });

  it("keeps the words picked on the page behind", async () => {
    const { chat, folded } = await openChat();
    const page = document.body.appendChild(document.createElement("p"));
    page.textContent = "Notice period: two months";
    const cleared = vi.spyOn(picks(page), "removeAllRanges");
    twice(within(chat).getByText("Bola"));
    expect(folded()).toBe(true);
    expect(cleared).not.toHaveBeenCalled();
    page.remove();
  });

  it("leaves buttons, links, fields and the question box what they are", async () => {
    const { chat, body, box, folded } = await openChat();
    twice(within(chat).getByRole("button", { name: "Move to the bottom left" }));
    twice(box);
    twice(chat.querySelector(".bola-pill") as Element);
    for (const tag of ["a", "label", "input", "select", "summary"]) { // as in a search's results or a benefits list
      const own = body.appendChild(document.createElement(tag));
      twice(own);
      expect(folded(), tag).toBe(false);
      own.remove();
    }
  });

  it("stays open when the first of the two clicks was for something else", async () => {
    const { chat, body, folded } = await openChat();
    twice(within(chat).getByRole("button", { name: "Move to the bottom left" }), body); // what was pressed has gone from under the mouse
    expect(folded()).toBe(false);
    twice(body);
    expect(folded()).toBe(true);
    twice(within(chat).getByText("Bola")); // the small bar: the first click opens the chat, the second lands on it
    expect(folded(), "a double click on the bar opens it, and it stays open").toBe(false);
  });

  it("stays open when a double tap on the ball opened it again, the tap's double click landing on the chat", async () => {
    const { body, folded } = await openChat();
    twice(body);
    expect(folded()).toBe(true);
    fireEvent.doubleClick(screen.getByRole("button", { name: /^Bola/ }));
    expect(folded()).toBe(false);
    fireEvent.doubleClick(body, { clientX: 5, clientY: 5, detail: 2 });
    expect(folded()).toBe(false);
  });
});
