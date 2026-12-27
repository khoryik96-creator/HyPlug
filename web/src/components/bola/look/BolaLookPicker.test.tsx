import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../../api/client";
import { failure, ok, renderWithClient, sentBody } from "../../../test-utils";
import { BolaLookPicker } from "./BolaLookPicker";
import { LOOKS, onFlyby } from "./looks";

/** The person's settings as the server keeps them. */
let kept: Record<string, unknown> = {};
const flown = vi.fn();
let stop = () => {};
beforeEach(() => {
  kept = { candidateColumns: ["status"] }; flown.mockReset(); stop = onFlyby(flown);
  vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok({ ...kept }))) as never);
});
afterEach(() => { cleanup(); stop(); vi.restoreAllMocks(); });

const saves = () => vi.spyOn(api, "PUT").mockImplementation(((_: string, { body }: { body: Record<string, unknown> }) => {
  kept = { ...kept, ...body };
  return Promise.resolve(ok({ ...kept }));
}) as never);
/** What it says of the look (the size below has its own). */
const said = () => screen.getAllByRole("status")[0] as HTMLElement;
const checked = () => screen.getAllByRole<HTMLInputElement>("radio").filter((r) => r.checked).map((r) => r.closest("label")?.textContent);

describe("Settings › Bola: how Bola looks", () => {
  it("offers every look, on the one everyone starts with until one is chosen", async () => {
    renderWithClient(<BolaLookPicker />);
    expect(screen.getAllByRole("radio").map((r) => r.closest("label")?.textContent)).toEqual(LOOKS.map((l) => l.name));
    await waitFor(() => { expect(checked()).toEqual(["Silk light"]); });
    expect(said().textContent).toBe(LOOKS.find((l) => l.id === "silk")?.what);
    expect(flown, "nothing flies before one is chosen").not.toHaveBeenCalled();
    expect(screen.getByText(/only for you: nobody else's Bola changes/)).toBeTruthy();
  });

  it("saves the one pressed at once, that setting alone, and flies it round the page", async () => {
    const put = saves();
    renderWithClient(<BolaLookPicker />);
    await waitFor(() => { expect(checked()).toEqual(["Silk light"]); });
    fireEvent.click(screen.getByRole("radio", { name: "Pearl" }));
    await waitFor(() => { expect(checked()).toEqual(["Pearl"]); });
    await waitFor(() => { expect(said().textContent).toContain("Saved."); });
    expect(put).toHaveBeenCalledTimes(1);
    expect(sentBody(put)).toEqual({ bolaLook: "pearl" });
    expect(flown).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Fly round the page" }));
    expect(flown).toHaveBeenCalledTimes(2);
    cleanup();
    renderWithClient(<BolaLookPicker />);
    await waitFor(() => { expect(checked(), "still theirs the next time").toEqual(["Pearl"]); });
  });

  it("keeps the last of several pressed quickly", async () => {
    saves();
    renderWithClient(<BolaLookPicker />);
    await waitFor(() => { expect(checked()).toEqual(["Silk light"]); });
    for (const name of ["Northern lights", "Liquid colour", "Classic"]) {
      fireEvent.click(screen.getByRole("radio", { name }));
      await waitFor(() => { expect(checked()).toEqual([name]); });
    }
    await waitFor(() => { expect(kept.bolaLook).toBe("classic"); });
    expect(checked()).toEqual(["Classic"]);
  });

  it("goes back to the one before, and says why, when it could not be saved", async () => {
    vi.spyOn(api, "PUT").mockResolvedValue(failure("INTERNAL", "Something went wrong on our side.", undefined, 500));
    renderWithClient(<BolaLookPicker />);
    await waitFor(() => { expect(checked()).toEqual(["Silk light"]); });
    fireEvent.click(screen.getByRole("radio", { name: "Northern lights" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(checked()).toEqual(["Silk light"]);
    expect(said().textContent).not.toContain("Saved.");
  });

  it("says so where the browser cannot draw them (as here)", () => {
    renderWithClient(<BolaLookPicker />);
    expect(screen.getByText(/cannot draw the moving looks/)).toBeTruthy();
  });
});
