import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../../api/client";
import { failure, ok, renderWithClient, sentBody } from "../../../test-utils";
import { ballSize, showSize, START_SIZE } from "../bolaSize";
import { BolaSizePicker } from "./BolaSizePicker";

/** The person's settings as the server keeps them. */
let kept: Record<string, unknown> = {};
beforeEach(() => {
  kept = { bolaLook: "pearl" };
  vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok({ ...kept }))) as never);
});
afterEach(() => { cleanup(); showSize(undefined); vi.restoreAllMocks(); });

const saves = () => vi.spyOn(api, "PUT").mockImplementation(((_: string, { body }: { body: Record<string, unknown> }) => {
  kept = { ...kept, ...body };
  return Promise.resolve(ok({ ...kept }));
}) as never);
const slider = () => screen.getByRole<HTMLInputElement>("slider", { name: "Bola's size" });
const ready = async (at = START_SIZE) => { await waitFor(() => { expect(slider().disabled).toBe(false); expect(slider().value).toBe(String(at)); }); };

describe("Settings › Bola: how large Bola is", () => {
  it("follows the slider while it is moved, and saves once, when it is let go", async () => {
    const put = saves();
    renderWithClient(<BolaSizePicker />);
    await ready();
    expect(screen.queryByRole("button", { name: "Back to normal" })).toBeNull();
    for (const step of ["36", "40", "44"]) {
      fireEvent.input(slider(), { target: { value: step } });
      expect(ballSize(), "the ball in the bar follows it at once").toBe(Number(step));
    }
    expect(put).not.toHaveBeenCalled();
    fireEvent.change(slider(), { target: { value: "52" } });
    await waitFor(() => { expect(screen.getByRole("status").textContent).toBe("Saved."); });
    expect(put).toHaveBeenCalledTimes(1);
    expect(sentBody(put)).toEqual({ bolaSize: 52 });
    expect(slider().value).toBe("52");
    cleanup();
    renderWithClient(<BolaSizePicker />);
    await ready(52);
  });

  it("goes back to the size everyone starts with", async () => {
    kept.bolaSize = 56;
    const put = saves();
    renderWithClient(<BolaSizePicker />);
    await ready(56);
    fireEvent.click(screen.getByRole("button", { name: "Back to normal" }));
    await ready(START_SIZE);
    expect(sentBody(put)).toEqual({ bolaSize: START_SIZE });
    await waitFor(() => { expect(screen.queryByRole("button", { name: "Back to normal" })).toBeNull(); });
  });

  it("goes back to the size before, and says why, when it could not be saved", async () => {
    vi.spyOn(api, "PUT").mockResolvedValue(failure("INTERNAL", "Something went wrong on our side.", undefined, 500));
    renderWithClient(<BolaSizePicker />);
    await ready();
    fireEvent.input(slider(), { target: { value: "40" } });
    fireEvent.change(slider(), { target: { value: "52" } });
    expect(await screen.findByRole("alert")).toBeTruthy();
    await ready();
    expect(screen.getByRole("status").textContent).not.toContain("Saved.");
  });

  it("ends on the last one asked for, pressed while the one before is still being saved", async () => {
    let first = () => {};
    const put = vi.spyOn(api, "PUT").mockImplementation((async (_: string, { body }: { body: Record<string, unknown> }) => {
      if (body.bolaSize === 52) await new Promise<void>((done) => { first = done; });
      kept = { ...kept, ...body };
      return ok({ ...kept });
    }) as never);
    renderWithClient(<BolaSizePicker />);
    await ready();
    fireEvent.change(slider(), { target: { value: "52" } });
    await waitFor(() => { expect(put).toHaveBeenCalledTimes(1); });
    fireEvent.click(screen.getByRole("button", { name: "Back to normal" }));
    expect(document.activeElement, "the button goes: the keyboard stays at the slider").toBe(slider());
    first();
    await waitFor(() => { expect(put).toHaveBeenCalledTimes(2); });
    await waitFor(() => { expect(screen.getByRole("status").textContent).toBe("Saved."); });
    expect(slider().value).toBe(String(START_SIZE));
    expect(ballSize()).toBe(START_SIZE);
    expect(kept.bolaSize).toBe(START_SIZE);
  });

  it("leaves the ball as it was when the page is left while still sliding", async () => {
    kept.bolaSize = 40;
    const put = saves();
    renderWithClient(<BolaSizePicker />);
    await ready(40);
    fireEvent.input(slider(), { target: { value: "56" } });
    expect(ballSize()).toBe(56);
    cleanup();
    expect(ballSize()).toBe(40);
    expect(put).not.toHaveBeenCalled();
  });
});
