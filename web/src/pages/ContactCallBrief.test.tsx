// The tag Job brief on a call with a client's contact as it is written up (1.308.0).
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RESTORED } from "../components/callDraft";
import { A_SAVE_KEY, ok } from "../test-utils";
import { answer, DANA, endCallPages, MEI, openCall, reload, saves, startCallPages, typeNotes } from "./callPagesFixtures";

vi.mock("../components/dictation/useCallRecording", async (original) => ({
  ...await original<typeof import("../components/dictation/useCallRecording")>(),
  canRecordCall: () => true, useCallRecording: (await import("./callRecordingFixture")).useFakeRecording,
}));
beforeEach(startCallPages);
afterEach(endCallPages);

const reloaded = async () => { reload(); await screen.findByRole("button", { name: "Save" }); };
const pill = () => screen.getByRole("button", { name: "Job brief" });
const sent = () => (saves()[0]?.[1] as unknown as { body: Record<string, unknown> }).body;

describe.each([["bd", "bd_call"], ["update", "update_call"], ["meeting", "client_meeting"]] as const)("a contact's call: %s", (page, kind) => {
  it("is saved with the tag Job brief when it was pressed, and says so; else without", async () => {
    for (const presses of [1, 2]) {
      await openCall(`${MEI}/calls/${page}`);
      for (let n = 0; n < presses; n++) fireEvent.click(pill());
      expect(pill().getAttribute("aria-pressed")).toBe(String(presses === 1));
      typeNotes();
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => { expect(saves()).toHaveLength(1); });
      expect(sent()).toMatchObject({ saveKey: A_SAVE_KEY, kind });
      expect(sent().jobBrief).toBe(presses === 1 ? true : undefined);
      await answer(ok({ id: "note_1" }));
      await waitFor(() => { expect(screen.getByTestId("line").textContent).toMatch(presses === 1 ? / It is under Activity, tagged Job brief\.$/ : / It is under Activity\.$/); });
      await endCallPages();
      startCallPages();
    }
  });
});

describe("a call tagged Job brief", () => {
  it("keeps the tag with what was typed through a reload of the page; the tag alone is nothing to save, nor kept", async () => {
    await openCall(`${MEI}/calls/bd`);
    fireEvent.click(pill());
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
    await reloaded();
    expect(pill().getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByText(RESTORED)).toBeNull();
    fireEvent.click(pill());
    typeNotes();
    await reloaded();
    expect(screen.getByText(RESTORED)).toBeTruthy();
    expect(pill().getAttribute("aria-pressed")).toBe("true");
  });

  it("is one with a client's contact: a candidate's update call has no such tag, nor a draft that names it", async () => {
    await openCall(`${DANA}/update-call`);
    expect(screen.queryByRole("button", { name: "Job brief" })).toBeNull();
    typeNotes();
    const [key] = Object.keys(sessionStorage).filter((k) => k.startsWith("hiringplug.callDraft:"));
    sessionStorage.setItem(key ?? "", (sessionStorage.getItem(key ?? "") ?? "").replace("{", '{"jobBrief":true,'));
    await reloaded();
    expect(screen.getByText(RESTORED)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(saves()).toHaveLength(1); });
    expect(sent().jobBrief).toBeUndefined();
  });
});
