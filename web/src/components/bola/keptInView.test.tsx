import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { failure, ok } from "../../test-utils";
import { ROWS } from "../today/todayFixtures";
import type { TodayItem } from "../today/todayModel";
import { button, card, EDITOR, openBola, pageOf, paste, serve, type } from "./benefitsChatFixture";
import { answered, benefits, shows } from "./clientFixtures";
import { B, N } from "./benefitsMessagesFixtures";
import { B_EN } from "./benefitsTextsFixtures";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));

// jsdom lays nothing out, so the chat is laid out here as a browser does: 400
// px of it seen, each thing in it under the one before, as high as what it holds.
const VIEW = 400, YOU = 40, LINE = 40, ROW = 80;
let scrolled = 0;
const count = (el: Element, what: string) => el.querySelectorAll(what).length;
/** How high one of Bola's messages is. */
const messageHigh = (el: Element) => LINE * (el.querySelector(".bola-client[aria-busy=false]") ? 15 : el.querySelector(".bola-benefits-ask") ? 5 + 2 * count(el, "input:not([type=radio])") + count(el, ".picker-results button")
  : el.querySelector(".bola-benefits") ? 6 : Math.max(1, count(el, ".ad-text p, p:not(.bola-typing)")));
const high = (el: Element): number => el.matches(".bola-nudges") ? ROW * count(el, "li") : el.matches(".bola-turn") ? YOU + messageHigh(el) : 0;
const inChat = (body: Element) => [...body.children].reduce((sum, el) => sum + high(el), 0);
/** Where something is, from the top of all that is in the chat, and how high. */
function laid(el: Element): { top: number; height: number } {
  const body = el.closest(".bola-chat-body");
  if (!body || el === body) return { top: scrolled, height: VIEW };
  const piece = [...body.children].find((c) => c.contains(el)) as Element;
  const top = [...body.children].slice(0, [...body.children].indexOf(piece)).reduce((sum, c) => sum + high(c), 0);
  const message = piece.querySelector(".bola-msg.bola");
  if (el === piece || !message || !piece.matches(".bola-turn") || !message.contains(el)) return { top, height: high(piece) };
  if (el === message) return { top: top + YOU, height: messageHigh(piece) };
  if (el.matches(".bola-client")) return { top: top + YOU + LINE, height: messageHigh(piece) - LINE }; // under the sentence
  const end = top + high(piece); // in the card: the question first, the box and what it found, the buttons last
  if (el.matches(".row button, .bola-benefits button")) return { top: end - LINE, height: LINE };
  return { top: top + YOU + (el.matches("input, label") ? 2 * LINE : 0), height: LINE };
}
const resized = new Set<() => void>();
/** What Chrome keeps where it is seen as something above it grows (scroll anchoring; Safari has none): the first turn that is seen whole or from its start. */
let held: { turn: Element; top: number } | null = null;
let holds = false;
function hold(body: Element) {
  if (!holds) return;
  if (held && body.contains(held.turn)) scrolled += laid(held.turn).top - held.top;
  const turn = [...body.querySelectorAll(".bola-turn")].find((t) => laid(t).top >= scrolled);
  held = turn && scrolled > 0 ? { turn, top: laid(turn).top } : null;
}
/** Whether all of it is seen in the chat, once the chat has had its sizes. */
const seen = (el: Element) => {
  resized.forEach((f) => { f(); });
  const { top, height } = laid(el);
  return top >= scrolled && top + height <= scrolled + VIEW;
};
const bodyOf = (chat: HTMLElement) => chat.querySelector(".bola-chat-body") as HTMLElement;
const atEnd = (chat: HTMLElement) => scrolled === Math.max(0, inChat(bodyOf(chat)) - VIEW);

const MAY: Permission[] = [...EDITOR, "today:read"];
const task = ROWS.find((r) => r.kind === "task") as TodayItem;
/** So many follow-ups due. */
const due = (n: number) => Array.from({ length: n }, (_, i) => ({ ...task, key: `task:t_${String(i)}` }));

beforeEach(() => {
  scrolled = 0;
  holds = false;
  held = null;
  resized.clear();
  vi.stubGlobal("ResizeObserver", class { constructor(private f: () => void) {} observe() { resized.add(this.f); } disconnect() { resized.delete(this.f); } });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) { return laid(this).height; });
  vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(function (this: Element) { return laid(this).height; });
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(function (this: Element) { return Math.max(VIEW, inChat(this)); });
  vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(function (this: Element) { hold(this); return scrolled; });
  vi.spyOn(Element.prototype, "scrollTop", "set").mockImplementation(function (this: Element, to: number) { scrolled = Math.max(0, Math.min(to, inChat(this) - VIEW)); held = null; hold(this); });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const { top, height } = laid(this);
    return new DOMRect(0, 100 + top - scrolled, 300, height);
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.location.hash = ""; localStorage.clear(); });

describe("what was asked last stays in view, over what needs the recruiter", () => {
  it.each([0, 2, 4, 5])("the question before a client's benefits are read, and its button, with %i rows due", async (n) => {
    serve({ today: due(n) });
    const chat = await openBola(MAY, pageOf(N));
    if (n > 0) await within(chat).findByRole("region", { name: "Needs you now" });
    paste(chat, B_EN);
    const ask = await card(chat), go = await button(ask, /^Read into/);
    expect(seen(within(ask).getByText(/Put them into HyPlug/))).toBe(true);
    expect(seen(go)).toBe(true);
    fireEvent.click(go);
    const save = await button(chat, "Review and save");
    expect(seen(save)).toBe(true);
    expect(seen(save.closest(".bola-msg") as Element)).toBe(true);
  });

  it("the box another company is searched for in, with many found under it", async () => {
    const { get } = serve({ today: due(2) });
    const answer = get.getMockImplementation() as unknown as (...a: unknown[]) => unknown;
    get.mockImplementation(((path: string, o?: { params?: { query?: { q?: string } } }) => path === "/v1/companies" && o?.params?.query?.q
      ? Promise.resolve(ok({ items: Array.from({ length: 8 }, (_, i) => ({ id: `comp_9${String(i)}`, name: `Bluewater ${String(i)}`, city: null, country: "MY" })), nextCursor: null })) : answer(path, o)) as never);
    const chat = await openBola(MAY, pageOf(N));
    paste(chat, B_EN);
    const ask = await card(chat);
    fireEvent.click(await button(ask, "Another company"));
    const search = await within(ask).findByLabelText("Another company");
    await waitFor(() => { expect(document.activeElement).toBe(search); });
    expect(seen(search)).toBe(true);
    expect(seen(await button(ask, /^Read into/))).toBe(true);
    fireEvent.change(search, { target: { value: "bluewater" } });
    await button(ask, /Bluewater 7/);
    expect(seen(search)).toBe(true);
  });

  it("an answer of Bola's, and the card again when the chat was folded; the rows once the chat is opened anew", async () => {
    serve({ today: due(5) });
    const chat = await openBola(MAY, pageOf(N));
    const rows = await within(chat).findByRole("region", { name: "Needs you now" });
    type(chat, "Who is at Interview?");
    const answer = await within(chat).findByText("Noted.");
    expect(seen(answer.closest(".bola-turn") as Element)).toBe(true);
    expect(seen(rows)).toBe(false);
    paste(chat, B_EN);
    const go = await button(await card(chat), /^Read into/);
    fireEvent.click(within(chat).getByRole("button", { name: "Minimise" }));
    scrolled = 0; // what is hidden is not scrolled
    fireEvent.click(within(chat).getByRole("button", { name: "Open the chat" }));
    expect(seen(go)).toBe(true);
    expect(seen(within(chat).getByText(/Put them into HyPlug/))).toBe(true);
    cleanup();
    const again = await openBola(MAY, pageOf(N));
    await within(again).findByRole("region", { name: "Needs you now" });
    expect(atEnd(again)).toBe(true);
  });
});

describe("a client's benefits under an answer (1.299.0)", () => {
  it("are read from their start: once they are in, the question stands at the top with them under it, longer than the chat or not", async () => {
    const { get } = serve();
    const was = get.getMockImplementation() as unknown as (...a: unknown[]) => unknown;
    let give: (() => void) | undefined;
    get.mockImplementation(((path: string, o?: object) => path === "/v1/companies/{companyId}/benefits" ? new Promise((r) => { give = () => { r(ok(benefits())); }; }) : was(path, o)) as never);
    const chat = await openBola(EDITOR, pageOf(N));
    for (const n of [1, 2, 3, 4, 5]) { type(chat, `Question ${String(n)}?`); await waitFor(() => { expect(within(chat).getAllByText("Noted.")).toHaveLength(n); }); }
    vi.spyOn(api, "POST").mockResolvedValue(ok(answered("What are the benefits?", "Here is all that is saved of the benefits:", [shows("client_benefits", "comp_0", N)], { createdAt: new Date().toISOString() })));
    type(chat, "What are the benefits?");
    const client = await within(chat).findByRole("group", { name: `${N}: benefits` });
    await waitFor(() => { expect(give).toBeTruthy(); });
    const top = laid(client.closest(".bola-turn") as Element).top;
    expect(atEnd(chat) && scrolled < top - 100, "as far as the chat goes while they are read").toBe(true);
    give?.();
    await within(client).findByText("Dental & optical");
    expect(laid(client).height, "longer than what is seen of the chat").toBeGreaterThan(VIEW);
    await waitFor(() => { expect(scrolled).toBe(top - 10); });
  });
});

describe("a chat opened again with clients' cards in it (1.299.0)", () => {
  /** Opens a chat with these answers in it, the newest first, each about a client's benefits; `give` lets the next client's benefits come in. */
  async function opened() {
    const { get } = serve();
    const was = get.getMockImplementation() as unknown as (...a: unknown[]) => unknown;
    const waiting: (() => void)[] = [];
    const answers = [3, 2, 1].map((n) => answered(`Benefits ${String(n)}?`, "Here is all that is saved of the benefits:", [shows("client_benefits", `comp_${String(n)}`, N)], { id: `ans_${String(n)}`, createdAt: new Date().toISOString() }));
    get.mockImplementation(((path: string, o?: object) => path === "/v1/assistant/answers" ? Promise.resolve(ok({ items: answers }))
      : path === "/v1/companies/{companyId}/benefits" ? new Promise((r) => { waiting.push(() => { r(ok(benefits())); }); }) : was(path, o)) as never);
    const chat = await openBola(EDITOR, pageOf(N));
    await waitFor(() => { expect(waiting).toHaveLength(3); });
    const cards = () => [...chat.querySelectorAll(".bola-client[aria-busy=false]")].length;
    const give = async () => { const n = cards(); waiting.shift()?.(); await waitFor(() => { expect(cards()).toBe(n + 1); }); };
    return { chat, give };
  }

  it.each([false, true])("stays at its end as they come in, from the first to the last (the browser keeps what is seen in place: %s)", async (keeps) => {
    holds = keeps;
    const { chat, give } = await opened();
    expect(atEnd(chat)).toBe(true);
    for (const n of [1, 2, 3]) {
      await give();
      await waitFor(() => { expect(atEnd(chat), `after card ${String(n)}`).toBe(true); });
    }
  });

  it.each([false, true])("leaves one who has scrolled up to an older answer there (the browser keeps what is seen in place: %s)", async (keeps) => {
    holds = keeps;
    const { chat, give } = await opened();
    await give();
    bodyOf(chat).scrollTop = 0;
    await give();
    await give();
    expect(scrolled).toBe(0);
  });
});

describe("a question that cannot be asked (1.299.0)", () => {
  it("stands where it was typed with the reason under it, in view, and the next one after it; not at the top of a long chat", async () => {
    serve();
    const chat = await openBola(EDITOR, pageOf(N));
    for (const n of [1, 2, 3, 4, 5, 6]) { type(chat, `Question ${String(n)}?`); await waitFor(() => { expect(within(chat).getAllByText("Noted.")).toHaveLength(n); }); }
    const post = vi.spyOn(api, "POST").mockResolvedValue(failure("ASSISTANT_LIMIT_REACHED", "Your company has used this month's AI allowance.", undefined, 429));
    type(chat, "Who is free this week?");
    const why = await within(chat).findByText("Your company has used this month's AI allowance.");
    expect(why.closest(".bola-turn")?.querySelector(".you")?.textContent).toBe("Who is free this week?");
    expect(scrolled).toBeGreaterThan(0);
    expect(seen(why)).toBe(true);
    post.mockResolvedValue(ok(answered("And next week?", "Dana Lim.", [], { createdAt: new Date().toISOString() })));
    type(chat, "And next week?");
    const answer = await within(chat).findByText("Dana Lim.");
    expect(seen(answer)).toBe(true);
    expect([...chat.querySelectorAll(".bola-turn .you")].map((x) => x.textContent).slice(-3)).toEqual(["asked", "Who is free this week?", "And next week?"]);
  });
});

describe("one who has scrolled elsewhere", () => {
  it("is left there while an answer is written; it is followed for the others", async () => {
    const { get } = serve({ today: due(5) });
    const said = ["One."];
    const now = () => ({ id: "ans_1", status: said.length < 4 ? "queued" : "done", question: "asked", answer: said.join("\n\n"), people: [], actions: [], createdAt: new Date().toISOString() });
    vi.spyOn(api, "POST").mockImplementation((() => Promise.resolve(ok(now()))) as never);
    const chat = await openBola(MAY);
    await within(chat).findByRole("region", { name: "Needs you now" });
    const answer = get.getMockImplementation() as unknown as (...a: unknown[]) => unknown;
    get.mockImplementation(((path: string, o?: object) => path === "/v1/assistant/answers" ? Promise.resolve(ok({ items: [now()] })) : answer(path, o)) as never);
    type(chat, "Who is at Interview?");
    const turn = (await within(chat).findByText("One.")).closest(".bola-turn") as Element;
    expect(seen(turn)).toBe(true);
    said.push("Two.");
    await within(chat).findByText("Two.");
    expect(seen(turn)).toBe(true);
    bodyOf(chat).scrollTop = 9999; // down to the rows
    said.push("Three.", "Four.");
    const there = scrolled;
    await within(chat).findByText("Four.");
    await waitFor(() => { expect(turn.querySelector(".bola-typing")).toBeNull(); });
    expect(scrolled).toBe(there);
  });

  it("is left there as benefits are read, and Review and save is kept in view for the others", async () => {
    serve();
    const chat = await openBola(EDITOR, pageOf(B));
    for (const n of [1, 2, 3]) { type(chat, `Question ${String(n)}?`); await waitFor(() => { expect(within(chat).getAllByText("Noted.")).toHaveLength(n); }); }
    paste(chat, B_EN);
    fireEvent.click(await button(await card(chat), `Read into ${B}`));
    const save = await button(chat, "Review and save");
    scrolled = 0; // up, to read the first answer
    expect(seen(save)).toBe(false);
    expect(scrolled).toBe(0);
  });
});
