// Bola asks before it reads a client's benefits, and for which company (1.256.0), however they are given.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithClient } from "../../test-utils";
import { Bola } from "./Bola";
import { box, button, card, drop, EDITOR, fileOf, idOf, openBola, pageOf, paste, pause, READER, serve, type } from "./benefitsChatFixture";
import { B, CK, CS, N } from "./benefitsMessagesFixtures";
import { B_ABBR, B_EN, B_HEADED, B_MALAY, CV_MEDICAL, OFFERS, PAYSLIP } from "./benefitsTextsFixtures";

const spoken = vi.hoisted(() => ({ words: "" }));
vi.mock("../dictation/Dictate", () => ({ DictateButton: ({ onText }: { onText: (t: string) => void }) => <button type="button" onClick={() => { onText(spoken.words); }}>Say it</button> }));

/** Bluewater's choice on the card, on its own page. */
const ON_PAGE = /^Bluewater Logistics\s*· the page you are on$/;
/** From here on HyPlug takes a while to answer. */
const slow = (get: ReturnType<typeof serve>["get"]) => {
  const answer = get.getMockImplementation() as unknown as (...a: unknown[]) => unknown;
  get.mockImplementation((async (...args: unknown[]) => { await pause(); return answer(...args); }) as never);
};
const say = (chat: HTMLElement, words: string) => { spoken.words = words; fireEvent.click(within(chat).getByRole("button", { name: "Say it" })); };

beforeEach(() => { localStorage.removeItem("hyplug.bola.spot"); localStorage.removeItem("hyplug.bola.side"); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.location.hash = ""; });

describe("benefits given to Bola any way", () => {
  const ONE_LINER = "Contoh Logistik: AL 14, MC 14, GHS, dental RM300";
  type Way = { way: string; page?: string; give: (chat: HTMLElement) => void; choose?: string; into: string; sent?: string };
  it.each<Way>([
    { way: "pasted without a word, on a company's page", page: pageOf(B), give: (c) => { paste(c, B_EN); }, into: B, sent: B_EN },
    { way: "pasted without a word elsewhere, named in the text", give: (c) => { paste(c, B_HEADED); }, into: N, sent: B_HEADED },
    { way: "pasted with a company's name and nothing else", give: (c) => { paste(c, B_ABBR, "northwind"); }, into: N, sent: B_ABBR },
    { way: "pasted on another company's page: the words win", page: pageOf(B), give: (c) => { paste(c, B_EN, "for Northwind"); }, into: N, sent: B_EN },
    { way: "pasted with \"put into ATS\"", page: pageOf(N), give: (c) => { paste(c, B_ABBR, "put into ATS"); }, into: N, sent: B_ABBR },
    { way: "pasted with \"fill these benefits\", the company certain", page: pageOf(N), give: (c) => { paste(c, B_EN, "fill these benefits"); }, into: N, sent: B_EN },
    { way: "pasted in Malay, for a name two companies have", give: (c) => { paste(c, B_MALAY, "masukkan benefit ni untuk Contoh"); }, choose: CS, into: CS, sent: B_MALAY },
    { way: "typed in one line", give: (c) => { type(c, ONE_LINER); }, into: CK, sent: ONE_LINER },
    { way: "said aloud", give: (c) => { say(c, "Bluewater staff get annual leave 14 days, medical leave 14 days, dental 300 and EPF 13%."); }, into: B },
    { way: "a PDF dropped away from any company", give: (c) => { drop(c, fileOf("Northwind Benefits 2027.pdf")); }, into: N },
    { way: "a Word file dropped on a company's page", page: pageOf(B), give: (c) => { drop(c, fileOf("Employee Handbook - Benefits.docx")); }, into: B },
    { way: "a text file", page: pageOf(CK), give: (c) => { drop(c, fileOf("perks.txt", B_ABBR)); }, into: CK },
  ])("$way: asks once, and reads only after yes", async ({ page, give, choose, into, sent }) => {
    const { reads, asked } = serve();
    const chat = await openBola(EDITOR, page);
    give(chat);
    const ask = await card(chat);
    if (choose) {
      expect(await button(ask, "Choose the company first")).toHaveProperty("disabled", true);
      fireEvent.click(within(ask).getByRole("radio", { name: choose }));
    }
    const yes = await button(ask, `Read into ${into}`);
    await pause();
    expect(reads, "nothing read before yes").not.toHaveBeenCalled();
    fireEvent.click(yes);
    fireEvent.click(yes); // a double click
    expect(await within(chat).findByText(`Found 3 of 5 items for ${into}`)).toBeTruthy();
    expect(reads, "read once").toHaveBeenCalledTimes(1);
    expect(reads.mock.calls[0]?.[0]).toBe(`/v1/companies/${idOf(into)}/benefits/readings`);
    if (sent) expect(reads.mock.calls[0]?.[1].body.get("text")).toBe(sent);
    expect(asked(), "not asked as a question too").toEqual([]);
  });

  it("a file dropped on the ball away from any company opens the chat with the card and a company to choose", async () => {
    const { reads } = serve();
    window.location.hash = "#/jobs/jo_1";
    renderWithClient(<Bola permissions={EDITOR} />);
    const ball = screen.getByRole("button", { name: "Bola" });
    expect(fireEvent.dragOver(ball, { dataTransfer: { types: ["Files"], dropEffect: "" } }), "taken on any page").toBe(false);
    drop(ball, fileOf("IMG_4471.jpg"));
    const ask = await card(await screen.findByRole("dialog", { name: "Bola" }));
    expect(ask.textContent, "its name gives no hint").toContain("Are these a client's benefits?");
    fireEvent.change(await within(ask).findByLabelText("Which company?"), { target: { value: "blue" } });
    fireEvent.click(await button(ask, /Bluewater Logistics \[MY\]/));
    fireEvent.click(await button(ask, "Read into Bluewater Logistics"));
    await waitFor(() => { expect(reads).toHaveBeenCalledTimes(1); });
    expect(reads.mock.calls[0]?.[1].body.get("file")).toBeInstanceOf(File);
  });

  it("a screenshot pasted into the box is taken as a file", async () => {
    const { reads } = serve();
    const chat = await openBola(EDITOR, pageOf(N));
    fireEvent.paste(box(chat), { clipboardData: { getData: () => "", files: [fileOf("image.png")] } });
    expect(await within(chat).findByText("Pasted: image.png")).toBeTruthy();
    fireEvent.click(await button(await card(chat), `Read into ${N}`));
    await waitFor(() => { expect(reads).toHaveBeenCalledTimes(1); });
  });
});

describe("Bola's card", () => {
  it("No, just chat sends the words and the paste to Bola as the question they are, once", async () => {
    const { reads, asked } = serve();
    const chat = await openBola(EDITOR, pageOf(B));
    paste(chat, B_EN, "summarise this");
    fireEvent.click(await button(await card(chat), "No, just chat"));
    await waitFor(() => { expect(asked()).toEqual([`summarise this\n\n${B_EN}`.slice(0, 1000)]); });
    expect(within(chat).queryByRole("group", { name: /Put them into HyPlug/ })).toBeNull();
    type(chat, "Contoh: AL 14, MC 14, GHS, dental RM300");
    fireEvent.click(await button(await card(chat), "No, just chat"));
    await waitFor(() => { expect(asked()[1], "typed: said once").toBe("Contoh: AL 14, MC 14, GHS, dental RM300"); });
    expect(reads).not.toHaveBeenCalled();
  });

  it("says a company is not in HyPlug yet, with the search filled in, and the page's company to choose", async () => {
    serve();
    const chat = await openBola(EDITOR, pageOf(B));
    paste(chat, B_EN, "Fabrikam");
    const ask = await card(chat);
    expect(await within(ask).findByText("Bola found no company called “Fabrikam”.")).toBeTruthy();
    expect(within(ask).getByLabelText<HTMLInputElement>("Another company").value).toBe("Fabrikam");
    expect(await within(ask).findByText("No company matches. Add it under Companies first.")).toBeTruthy();
    expect(within(ask).getByRole<HTMLInputElement>("radio", { name: ON_PAGE }).checked).toBe(false);
    expect(within(ask).getByRole("button", { name: "Choose the company first" })).toHaveProperty("disabled", true);
  });

  it("picks neither when the text names another company than the page", async () => {
    serve();
    const chat = await openBola(EDITOR, pageOf(B));
    paste(chat, B_HEADED);
    const ask = await card(chat);
    const radios = await within(ask).findAllByRole<HTMLInputElement>("radio");
    expect(radios.map((r) => [r.closest("label")?.textContent, r.checked])).toEqual([[N, false], [`${B} · the page you are on`, false]]);
  });

  it("lets another company be searched for when one is picked, keeping the focus out of the way of Enter", async () => {
    serve();
    const chat = await openBola(EDITOR, pageOf(B));
    box(chat).focus();
    paste(chat, B_EN);
    const ask = await card(chat);
    fireEvent.click(await button(ask, "Another company"));
    const search = await within(ask).findByLabelText("Another company");
    await waitFor(() => { expect(document.activeElement).toBe(search); });
    fireEvent.change(search, { target: { value: "litware" } });
    fireEvent.click(await button(ask, /Litware/));
    expect(await button(ask, "Read into Litware Solutions Sdn Bhd")).toBeTruthy();
    expect(within(ask).getByRole("radio", { name: ON_PAGE })).toBeTruthy();
  });

  it("keeps its buttons in view as it grows, and Review and save once read, but not for one who has scrolled up", async () => {
    const resized = new Set<() => void>();
    vi.stubGlobal("ResizeObserver", class { constructor(private f: () => void) {} observe() { resized.add(this.f); } disconnect() { resized.delete(this.f); } });
    serve();
    const chat = await openBola(EDITOR, pageOf(B));
    paste(chat, B_EN);
    const ask = await card(chat), body = chat.querySelector<HTMLElement>(".bola-chat-body"), message = ask.closest(".bola-msg");
    const sizes = (height: number, end: number, top: number) => {
      Object.defineProperty(message, "offsetHeight", { configurable: true, value: height });
      Object.defineProperties(body, { scrollHeight: { configurable: true, value: end }, clientHeight: { configurable: true, value: 300 }, scrollTop: { configurable: true, writable: true, value: top } });
      resized.forEach((f) => { f(); });
    };
    sizes(200, 400, 100); // its end in view
    sizes(280, 480, 100);
    expect(body?.scrollTop).toBe(480);
    fireEvent.click(await button(ask, `Read into ${B}`));
    sizes(40, 240, 0); // the dots
    expect(await button(chat, "Review and save")).toBeTruthy();
    expect(message?.isConnected).toBe(true);
    sizes(220, 420, 0); // what was read
    expect(body?.scrollTop).toBe(420);
    sizes(300, 500, 20); // scrolled up to read something else
    expect(body?.scrollTop).toBe(20);
  });

  it("does not move the focus out of the chat's box", async () => {
    serve();
    const chat = await openBola(EDITOR, pageOf(B));
    box(chat).focus();
    paste(chat, B_EN);
    await button(await card(chat), `Read into ${B}`);
    expect(document.activeElement).toBe(box(chat));
  });

  it("takes a company's name and yes, typed while it waits, but not an ordinary question", async () => {
    const { reads, asked } = serve();
    const chat = await openBola();
    paste(chat, B_EN);
    const ask = await card(chat);
    await within(ask).findByLabelText("Which company?");
    type(chat, "yes");
    expect(await within(ask).findByText("Choose the company first, or type its name.")).toBeTruthy();
    type(chat, "Bluewater");
    await button(ask, `Read into ${B}`);
    expect(reads, "a name picks, it does not read").not.toHaveBeenCalled();
    type(chat, "yes");
    await waitFor(() => { expect(reads).toHaveBeenCalledTimes(1); });
    expect(asked()).toEqual([]);
    type(chat, "yes"); // nothing waits any more
    await waitFor(() => { expect(asked()).toEqual(["yes"]); });
  });

  it("reads at once on \"yes, Bluewater\", leaves on \"no\", and asks Bola about a name HyPlug does not know", async () => {
    const { reads, asked } = serve();
    const chat = await openBola();
    paste(chat, B_EN);
    const ask = await card(chat);
    type(chat, "yes, Fabrikam");
    expect(await within(ask).findByText("Bola found no company called “Fabrikam”.")).toBeTruthy();
    expect([asked(), reads.mock.calls.length], "yes to a company that is not there").toEqual([[], 0]);
    type(chat, "Dana Lim");
    await waitFor(() => { expect(asked()).toEqual(["Dana Lim"]); });
    cleanup();
    const again = await openBola();
    paste(again, B_EN);
    await card(again);
    say(again, "Yes, Bluewater.");
    await waitFor(() => { expect(reads).toHaveBeenCalledTimes(1); });
    expect(reads.mock.calls[0]?.[0]).toBe(`/v1/companies/${idOf(B)}/benefits/readings`);
    drop(again, fileOf("IMG_1.png"));
    await card(again);
    type(again, "no");
    await waitFor(() => { expect(within(again).queryByText("Dropped: IMG_1.png")).toBeNull(); });
    expect(asked(), "a file left is no question").toEqual(["Dana Lim"]);
  });

  it("reads nothing after No, even when \"yes, Bluewater\" was still being looked up", async () => {
    const { get, reads, asked } = serve();
    const chat = await openBola();
    paste(chat, B_EN);
    const ask = await card(chat);
    await within(ask).findByLabelText("Which company?");
    slow(get);
    type(chat, "yes, Bluewater");
    fireEvent.click(await button(ask, "No, just chat"));
    await waitFor(() => { expect(asked()).toHaveLength(1); });
    await pause();
    await pause();
    await pause();
    expect(reads).not.toHaveBeenCalled();
  });

  it("reads once, into the company whose button was pressed, when \"yes, Bluewater\" was still being looked up", async () => {
    const { get, reads } = serve();
    const chat = await openBola(EDITOR, pageOf(N));
    paste(chat, B_EN);
    const read = await button(await card(chat), `Read into ${N}`);
    slow(get);
    type(chat, "yes, Bluewater");
    fireEvent.click(read);
    await within(chat).findByText(`Found 3 of 5 items for ${N}`);
    await pause();
    await pause();
    await pause();
    expect(reads.mock.calls.map(([url]) => url)).toEqual([`/v1/companies/${idOf(N)}/benefits/readings`]);
  });

  it("says why the company could not be looked up, with the search box still there", async () => {
    serve({ searchFails: true });
    const chat = await openBola();
    paste(chat, B_EN, "for Northwind");
    const ask = await card(chat);
    expect(await within(ask).findByText("HyPlug could not search the companies.")).toBeTruthy();
    expect(within(ask).getByLabelText("Which company?")).toBeTruthy();
  });
});

describe("what Bola does not read", () => {
  it("a file named as a CV is left, unless the recruiter says it is benefits", async () => {
    const { reads, searches } = serve();
    const chat = await openBola(EDITOR, pageOf(N));
    drop(chat, fileOf("Dana_Lim_CV_2026.pdf"));
    expect(await within(chat).findByText("Dana_Lim_CV_2026.pdf looks like a CV or a candidate's paper, not a client's benefits, so nothing was read.")).toBeTruthy();
    expect(searches()).toEqual([]);
    fireEvent.click(within(chat).getByRole("button", { name: "It is a client's benefits" }));
    const ask = await card(chat);
    expect(ask.textContent).toContain("These look like a client's benefits.");
    await pause();
    expect(reads).not.toHaveBeenCalled();
  });

  it("a text file that reads like something else, a spreadsheet, and two files at once", async () => {
    const { reads } = serve();
    const chat = await openBola(EDITOR, pageOf(N));
    drop(chat, fileOf("dana.txt", CV_MEDICAL));
    expect(await within(chat).findByText("dana.txt reads like something else, not a client's benefits, so nothing was read.")).toBeTruthy();
    drop(chat, fileOf("benefits.xlsx"));
    expect(await within(chat).findByText(/For a spreadsheet, copy the cells and paste them here/)).toBeTruthy();
    drop(chat, fileOf("a.pdf"), fileOf("b.pdf"));
    expect(await within(chat).findByText("Drop one file at a time.")).toBeTruthy();
    expect(within(chat).queryByRole("group", { name: /Put them into HyPlug/ })).toBeNull();
    expect(reads).not.toHaveBeenCalled();
  });

  it("without permission to change companies: no card, no search, no reading; asked for, it says why", async () => {
    const { reads, asked, searches } = serve();
    const chat = await openBola(READER, pageOf(B));
    paste(chat, B_EN);
    await waitFor(() => { expect(asked(), "an ordinary question").toHaveLength(1); });
    paste(chat, B_EN, "fill these benefits");
    expect(await within(chat).findAllByText("Your role can't change a client's benefits, so nothing was read.")).toHaveLength(1);
    drop(chat, fileOf("Northwind Benefits 2027.pdf"));
    await waitFor(() => { expect(within(chat).getAllByText("Your role can't change a client's benefits, so nothing was read.")).toHaveLength(2); });
    expect(within(chat).queryByRole("group", { name: /Put them into HyPlug/ })).toBeNull();
    expect([asked().length, searches(), reads.mock.calls.length]).toEqual([1, [], 0]);
  });

  it("a payslip and a candidate's offers go nowhere but to the question they are; a real list's figures never go into the search", async () => {
    const { reads, asked, searches } = serve();
    const chat = await openBola();
    paste(chat, PAYSLIP);
    await waitFor(() => { expect(asked()).toHaveLength(1); });
    await pause(); // sent: the next can go
    paste(chat, OFFERS, "Dana got 2 offers, which one is better?");
    await waitFor(() => { expect(asked()).toHaveLength(2); });
    expect([searches(), reads.mock.calls.length]).toEqual([[], 0]);
    paste(chat, B_ABBR, "for Northwind Trading");
    await button(await card(chat), `Read into ${N}`);
    expect(searches().length).toBeGreaterThan(0);
    expect(searches().every((q) => /^northwind trading$/i.test(q)), searches().join(" | ")).toBe(true);
  });

  it("with the AI off shows no card, and says it cannot read benefits", async () => {
    const { reads, searches } = serve({ enabled: false });
    const chat = await openBola(EDITOR, pageOf(N));
    paste(chat, B_EN);
    expect(await within(chat).findByText(/The AI is off, so Bola cannot read benefits/)).toBeTruthy();
    expect(within(chat).queryByRole("group", { name: /Put them into HyPlug/ })).toBeNull();
    expect([searches(), reads.mock.calls.length]).toEqual([[], 0]);
  });
});
