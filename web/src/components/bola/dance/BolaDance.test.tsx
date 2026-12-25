import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../../api/client";
import { ok, renderWithClient } from "../../../test-utils";
import { Bola } from "../Bola";

const ALLOWED: Permission[] = ["assistant:use"];

beforeEach(() => {
  // Less movement asked for: it hangs there still, so the tests do not wait for the flight.
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), addEventListener: () => undefined, removeEventListener: () => undefined }));
  window.location.hash = "#/today";
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function dancing(enabled: boolean) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/assistant" ? ok({ enabled, usedPercent: 10 }) : ok({ items: [] }))) as never);
  const post = vi.spyOn(api, "POST");
  const page = vi.fn();
  renderWithClient(<><button type="button" onClick={page}>A button of the page</button><Bola permissions={ALLOWED} /></>);
  fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
  const chat = await screen.findByRole("dialog");
  await within(chat).findByText(enabled ? "Ready · drop a record or ask" : /No AI · open/);
  const box = within(chat).getByLabelText<HTMLTextAreaElement>("Ask Bola");
  fireEvent.change(box, { target: { value: "Can you dance?" } });
  expect(within(chat).getByRole<HTMLButtonElement>("button", { name: "Send" }).disabled, "sent without the AI too").toBe(false);
  fireEvent.keyDown(box, { key: "Enter" });
  await screen.findByText("Bola is dancing. Press anywhere to stop.");
  return { chat, post, page };
}
const folded = () => screen.queryByRole("button", { name: "Open the chat" }) !== null;

describe("Bola dances when asked to (1.268.0)", () => {
  it.each([["with the AI", true], ["without it", false]])("%s, in the middle of the page, asking nobody", async (_, enabled) => {
    const { chat, post } = await dancing(enabled);
    expect(document.querySelectorAll(".bola-dance canvas").length).toBeGreaterThan(1);
    expect(folded(), "the chat makes room").toBe(true);
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() => { expect(document.querySelector(".bola-dance")).toBeNull(); });
    expect(folded(), "and is back once watched").toBe(false);
    fireEvent.click(within(chat).getByRole("button", { name: "Dance again" }));
    expect(await screen.findByText("Bola is dancing. Press anywhere to stop.")).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it("stops at a press on the page, which does what it always does", async () => {
    const { page } = await dancing(true);
    const button = screen.getByRole("button", { name: "A button of the page" });
    fireEvent.pointerDown(button);
    fireEvent.click(button);
    expect(page).toHaveBeenCalledTimes(1);
    await waitFor(() => { expect(document.querySelector(".bola-dance")).toBeNull(); });
    expect(folded(), "the person went on working: the chat stays out of the way").toBe(true);
  });
});
