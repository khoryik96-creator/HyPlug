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

/** Two quick clicks as a browser sends them; the second may land on something else than the first. */
function twice(first: Element, second: Element = first, at = { clientX: 5, clientY: 5 }) {
  [first, second].forEach((el, i) => { fireEvent.mouseDown(el, { ...at, detail: i + 1 }); fireEvent.mouseUp(el, { ...at, detail: i + 1 }); fireEvent.click(el, { ...at, detail: i + 1 }); });
  fireEvent.doubleClick(second, { ...at, detail: 2 });
}

/** The word a browser picks for a double click, and where it stands on the screen. */
function picks(text: Element, box = { left: 40, right: 70, top: 100, bottom: 118 }) {
  const range = document.createRange();
  range.selectNodeContents(text);
  range.getClientRects = () => [box] as unknown as DOMRectList;
  const picked = window.getSelection() as Selection;
  picked.removeAllRanges(); picked.addRange(range);
  return picked;
}

beforeEach(() => { localStorage.removeItem("hyplug.bola.side"); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.getSelection()?.removeAllRanges(); });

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

  it("picks a word where it stands on one, to copy it; on the empty place beside the words it folds", async () => {
    const { said, folded } = await openChat();
    const picked = picks(said);
    twice(said, said, { clientX: 55, clientY: 110 });
    expect(folded()).toBe(false);
    expect(picked.toString(), "still picked").toBe(ANSWER);
    twice(said, said, { clientX: 300, clientY: 110 }); // the browser picks the nearest word here too
    expect(folded()).toBe(true);
    expect(picked.toString(), "nothing stays picked").toBe("");
  });

  it("leaves buttons and the question box what they are", async () => {
    const { chat, box, folded } = await openChat();
    twice(within(chat).getByRole("button", { name: "Move to the bottom left" }));
    twice(box);
    twice(chat.querySelector(".bola-pill") as Element);
    expect(folded()).toBe(false);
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
});
