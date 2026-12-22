// Bola's card for a client's benefits (1.256.0), answered by typing or by voice while it waits: yes, no or a company.
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { button, card, drop, EDITOR, fileOf, idOf, openBola, pageOf, paste, pause, serve, slow, type } from "./benefitsChatFixture";
import { B, CS, N } from "./benefitsMessagesFixtures";
import { B_ABBR, B_EN } from "./benefitsTextsFixtures";

const spoken = vi.hoisted(() => ({ words: "" }));
vi.mock("../dictation/Dictate", () => ({ DictateButton: ({ onText }: { onText: (t: string) => void }) => <button type="button" onClick={() => { onText(spoken.words); }}>Say it</button> }));
const say = (chat: HTMLElement, words: string) => { spoken.words = words; fireEvent.click(within(chat).getByRole("button", { name: "Say it" })); };

beforeEach(() => { localStorage.removeItem("hyplug.bola.spot"); localStorage.removeItem("hyplug.bola.side"); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.location.hash = ""; });

describe("an answer typed or said while the card waits", () => {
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

  it("takes yes and a company said in a sentence, a company by its city, and nothing that is not an answer", async () => {
    const { reads, asked } = serve();
    const chat = await openBola(EDITOR, pageOf(N));
    paste(chat, B_EN, "for Contoh");
    const ask = await card(chat);
    await within(ask).findByRole("radio", { name: /^Contoh Logistics Pte Ltd\s*· Singapore$/ });
    type(chat, "the Singapore one");
    await button(ask, `Read into ${CS}`);
    type(chat, "it's for Bluewater");
    await button(ask, `Read into ${B}`);
    type(chat, "add optical RM200");
    await waitFor(() => { expect(asked()).toEqual(["add optical RM200"]); });
    await pause();
    expect(reads, "only named, and an ordinary message: nothing read").not.toHaveBeenCalled();
    paste(chat, B_ABBR);
    await waitFor(() => { expect(within(chat).getAllByRole("group", { name: /Put them into HyPlug/ })).toHaveLength(2); });
    type(chat, "yes, parse them into ATS for Bluewater");
    await waitFor(() => { expect(reads).toHaveBeenCalledTimes(1); });
    expect(reads.mock.calls[0]?.[0]).toBe(`/v1/companies/${idOf(B)}/benefits/readings`);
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
});
