import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../../api/client";
import { failure, ok, renderWithClient, sentBody } from "../../test-utils";
import { type OwlFound, owlFind } from "../owl/owlAsks";
import { Bola } from "./Bola";
import { answered, benefits, clientele, shows, terms, TWO_RATES } from "./clientFixtures";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));
vi.mock("../owl/owlAsks", () => ({ owlFind: vi.fn() }));

type Answer = Schemas["AssistantAnswer"];
const READER: Permission[] = ["assistant:use", "companies:read"];
const NORTHWIND = "Northwind Trading Sdn Bhd", BLUEWATER = "Bluewater Logistics";
const RATE = answered("What rate did we sign with Northwind?", `Here are the terms of business saved for ${NORTHWIND}:`, [shows("client_terms", "comp_1", NORTHWIND)]);

let chatNow: Answer[] = [];
let read: string[] = [];
/** HyPlug with two clients in it, its AI on or off, and what it answers to each question: an answer, or no AI. */
function serve(enabled: boolean, answers: Record<string, Answer> = {}) {
  read = clientele({ comp_1: { terms: terms(), benefits: benefits() }, comp_2: { terms: TWO_RATES } }, {
    "/v1/assistant": () => ok({ enabled, usedPercent: 10 }), "/v1/assistant/answers": () => ok({ items: [...chatNow] }),
  });
  return vi.spyOn(api, "POST").mockImplementation(((_: string, o: { body: { question: string } }) => {
    const a = answers[o.body.question];
    if (!a) return Promise.resolve(failure("ASSISTANT_OFF", "The AI is off.", undefined, 409));
    chatNow = [a, ...chatNow];
    return Promise.resolve(ok(a));
  }) as never);
}
async function openChat(permissions = READER) {
  renderWithClient(<Bola permissions={permissions} />);
  fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
  const chat = await screen.findByRole("dialog");
  await within(chat).findByText(/^(?:Ready|No AI) · |^(?:Thinking|Writing)…$/, { selector: ".bola-chat-head *" });
  return chat;
}
const write = (chat: HTMLElement, words: string) => { fireEvent.change(within(chat).getByLabelText("Ask Bola"), { target: { value: words } }); };
function type(chat: HTMLElement, words: string) {
  write(chat, words);
  fireEvent.keyDown(within(chat).getByLabelText("Ask Bola"), { key: "Enter" });
}
const canSend = (chat: HTMLElement) => !within(chat).getByRole<HTMLButtonElement>("button", { name: "Send" }).disabled;
const hit = (name: string, id: string, alike = false) => ({ name, detail: "", url: `${window.location.origin}/#/companies/${id}`, alike });
const finds = (...hits: OwlFound["hits"]) => { vi.mocked(owlFind).mockResolvedValue({ groups: hits.length > 0 ? [{ label: "Companies", hits }] : [], searched: ["Companies"] }); };

beforeEach(() => { chatNow = []; window.location.hash = ""; vi.mocked(owlFind).mockReset(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

describe("a client's rate asked of Bola (1.299.0)", () => {
  it("comes at once, with its card under it and no thumbs: HyPlug said it, not the AI", async () => {
    const post = serve(true, { [RATE.question ?? ""]: RATE });
    const chat = await openChat();
    type(chat, "What rate did we sign with Northwind?");
    const card = await within(chat).findByRole("group", { name: `${NORTHWIND}: terms of business` });
    await within(card).findByText("20%");
    expect(within(chat).getByText(`Here are the terms of business saved for ${NORTHWIND}:`)).toBeTruthy();
    expect(within(chat).queryByRole("button", { name: "Good answer" })).toBeNull();
    expect(post).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(sentBody(post)), "no figure is sent").not.toContain("20");
  });

  it("has its card under what the AI answers too, done or failed, but not while it still writes", async () => {
    const byAi = { model: "m", answer: "Dana Lim is due a call first." }, both = [shows("client_terms", "comp_1", NORTHWIND)];
    chatNow = [
      answered("q3", "", both, { ...byAi, status: "queued", answer: "Dana Lim is", answeredAt: null }), answered("q2", "", both, { model: null, status: "failed", answer: null, error: "The AI did not answer in time." }), answered("q1", "", both, byAi),
    ];
    serve(true);
    const chat = await openChat();
    await waitFor(() => { expect(within(chat).getAllByText("20%")).toHaveLength(2); });
    const turns = [...chat.querySelectorAll<HTMLElement>(".bola-turn")].map((t) => [t.querySelector(".you")?.textContent, t.querySelectorAll(".bola-client").length, within(t).queryAllByRole("button", { name: "Good answer" }).length]);
    expect(turns, "the AI's own answer keeps its thumbs").toEqual([["q1", 1, 1], ["q2", 1, 0], ["q3", 0, 0]]);
    expect(read, "read once for them all").toEqual(["terms comp_1"]);
  });

  it("asked as “pull up the terms for Northwind” is asked of HyPlug, no record of such a name being there; one that is there opens", async () => {
    const said = "pull up the terms for northwind", post = serve(true, { [said]: RATE });
    finds(hit(NORTHWIND, "comp_1", true));
    const chat = await openChat();
    type(chat, said);
    await within(chat).findByText("20%");
    expect(within(chat).queryByText(/Did you mean/)).toBeNull();
    finds(hit("Rate Consulting", "comp_7"));
    type(chat, "open Rate Consulting");
    await within(chat).findByText(/^Opened/);
    expect(window.location.hash).toBe("#/companies/comp_7");
    finds(hit("Rate Consulting", "comp_7", true));
    type(chat, "open Rate Consultin");
    await within(chat).findByText("Nothing named “Rate Consultin”. Did you mean:");
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("on a phone, the chat folds when the client's page is opened from the card", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q === "(max-width: 520px)", media: q }));
    chatNow = [RATE];
    serve(true);
    const chat = await openChat();
    fireEvent.click(await within(chat).findByRole("link", { name: "Open Terms & benefits" }));
    await within(chat).findByRole("button", { name: "Open the chat" });
  });
});

describe("with the AI off", () => {
  it("a client's rate or benefits are asked of HyPlug all the same, and what goes on from its answer; the note says so", async () => {
    const more = answered("and Bluewater?", `Here are the terms of business saved for ${BLUEWATER}:`, [shows("client_terms", "comp_2", BLUEWATER)]);
    const post = serve(false, { [RATE.question ?? ""]: RATE, "and Bluewater?": more });
    const chat = await openChat();
    expect(within(chat).getByText(/A client's rate or benefits I still show too/)).toBeTruthy();
    write(chat, "and Bluewater?");
    expect(canSend(chat), "after nothing").toBe(false);
    write(chat, "What rate did we sign with Northwind?");
    expect(canSend(chat)).toBe(true);
    fireEvent.click(within(chat).getByRole("button", { name: "Send" }));
    await within(chat).findByText("20%");
    write(chat, "and Bluewater?");
    expect(canSend(chat)).toBe(true);
    fireEvent.click(within(chat).getByRole("button", { name: "Send" }));
    await within(chat).findByText("18%");
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("“show me the full list” is asked of HyPlug after an answer of its own; “show me Dana” still looks for Dana (1.300.0)", async () => {
    const all = answered("show me the full list", `Here is all that is saved of the benefits at ${NORTHWIND}:`, [shows("client_benefits", "comp_1", NORTHWIND, undefined, true)]);
    const post = serve(false, { [RATE.question ?? ""]: RATE, "show me the full list": all });
    finds(hit("Dana Lim", "can_1"));
    const chat = await openChat();
    type(chat, RATE.question ?? "");
    await within(chat).findByText("20%");
    type(chat, "show me the full list");
    await within(chat).findByText(/^Here is all that is saved/);
    type(chat, "show me Dana");
    await within(chat).findByRole("link", { name: /Dana Lim/ });
    expect([0, 1, 2].map((i) => sentBody(post, i))).toEqual([RATE.question, "show me the full list", "show me Dana"].map((question): unknown => expect.objectContaining({ question })));
    expect(within(chat).queryByText("The AI is off.")).toBeNull();
  });

  it("words that only sound like it still open a record or search the candidates, and no word of the AI being off stays", async () => {
    serve(false);
    finds(hit("Rate Consulting", "comp_7"));
    const chat = await openChat();
    type(chat, "open Rate Consulting");
    await within(chat).findByText(/^Opened/);
    expect(window.location.hash).toBe("#/companies/comp_7");
    type(chat, "search medical sales manager");
    await within(chat).findByText("search medical sales manager");
    await within(chat).findByText("Your role cannot search candidates."); // the plain search has it, as before
    expect(within(chat).queryByText("The AI is off.")).toBeNull();
  });

  it("what HyPlug cannot answer itself says why", async () => {
    serve(false);
    const chat = await openChat();
    type(chat, "is Northwind's fee normal in this market");
    await within(chat).findByText("The AI is off.");
  });

  it("a role that may not see companies is not offered it", async () => {
    const post = serve(false);
    const chat = await openChat(["assistant:use"]);
    expect(within(chat).queryByText(/A client's rate or benefits/)).toBeNull();
    write(chat, "What rate did we sign with Northwind?");
    expect(canSend(chat)).toBe(false);
    expect(post).not.toHaveBeenCalled();
  });
});

describe("read aloud", () => {
  let said: string[] = [];
  beforeEach(() => {
    said = [];
    localStorage.setItem("hyplug.bola.voice", "on");
    vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", { getVoices: () => [{ lang: "en-GB", localService: true, default: false, name: "en-GB" }], speak: (u: { text: string }) => { said.push(u.text); }, cancel: () => undefined,
      addEventListener: () => undefined, removeEventListener: () => undefined });
  });

  it("is what HyPlug answers with the figures of the card, and not an older answer the AI ends after it", async () => {
    const older = answered("Who first?", "Dana Lim first.", [], { model: "m", status: "queued", answer: null, answeredAt: null });
    chatNow = [older];
    serve(true, { [RATE.question ?? ""]: RATE });
    const chat = await openChat();
    await within(chat).findByText("Who first?");
    type(chat, "What rate did we sign with Northwind?");
    await waitFor(() => { expect(said).toEqual([`Here are the terms of business saved for ${NORTHWIND}: Fee: 20%.`, "Guarantee: 3 months.", "Payment terms: 30 days."]); });
    chatNow = [RATE, { ...older, status: "done", answer: "Dana Lim first." }];
    await within(chat).findByText("Dana Lim first.", undefined, { timeout: 4000 });
    expect(said).toHaveLength(3);
  });

  it("is not begun once it was silenced, or a new question asked, before the figures were there", async () => {
    serve(true, { [RATE.question ?? ""]: RATE });
    const chat = await openChat();
    let give: (() => void) | undefined;
    const get = vi.mocked(api.GET), as = get.getMockImplementation() as unknown as (...a: unknown[]) => unknown;
    get.mockImplementation(((path: string, o: unknown) => path.endsWith("/terms") ? new Promise((r) => { give = () => { r(as(path, o)); }; }) : as(path, o)) as never);
    type(chat, "What rate did we sign with Northwind?");
    await waitFor(() => { expect(give).toBeTruthy(); });
    fireEvent.click(within(chat).getByRole("button", { name: "Read answers aloud" }));
    give?.();
    await within(chat).findByText("20%");
    expect(said).toEqual([]);
  });
});
