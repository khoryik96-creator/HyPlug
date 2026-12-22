import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../api/client";
import { A_SAVE_KEY, ok, renderWithClient, sentBody, testFieldSettings } from "../test-utils";
import { ContactCall } from "./ContactCall";

// Who may keep a whole call: sensitive notes, and salaries (fee and salary talk is in it).
const KEEPER: Permission[] = ["notes:create", "dictations:create", "notes.sensitive:read", "candidates.compensation:read"];

// A recorded call, without a browser's sharing: Start hears one minute and ends.
vi.mock("../components/dictation/useCallRecording", async (original) => ({
  ...await original<typeof import("../components/dictation/useCallRecording")>(),
  canRecordCall: () => true,
  useCallRecording: (onText: (t: string) => void, onDone: (s: number) => void) => ({
    state: "idle", error: null, seconds: 0, waiting: 0, lost: 0, end: () => undefined, clearError: () => undefined,
    start: () => { onText("How are the two finance roles going? We liked Aina, second interview next week."); onDone(90); return Promise.resolve(); },
  }),
}));

const contact = { id: "cont_01jbz6w0m0k8q9x2r3s4t5v6w7", fullName: "Aisyah Rahman", companyName: "Maju Foods", version: 1 };

function bodyFor(post: { mock: { calls: unknown[][] } }, path: string): unknown {
  const call = post.mock.calls.find((c) => c[0] === path);
  return (call?.[1] as { body?: unknown } | undefined)?.body;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = "";
});

describe("a contact's calls", () => {
  it("writes a business development call in its sections, saved on the contact", async () => {
    // The company has not changed the list: the built-in sections are asked.
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : contact))) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "note_1" }));
    renderWithClient(<ContactCall contactId={contact.id} type="bd" permissions={["notes:create"]} />);
    expect((await screen.findByRole("heading", { level: 2 })).textContent).toBe("Business development call: Aisyah Rahman · Maju Foods");
    fireEvent.change(screen.getByLabelText("Hiring needs (roles, headcount, seniority)"), { target: { value: "Two finance managers by March" } });
    fireEvent.change(screen.getByLabelText("Next steps"), { target: { value: "Send terms on Monday" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the business development call" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ saveKey: A_SAVE_KEY,
      subjectType: "contact", subjectId: contact.id, kind: "bd_call", sensitive: false,
      body: "Hiring needs (roles, headcount, seniority): Two finance managers by March\nNext steps: Send terms on Monday",
    });
    await waitFor(() => { expect(window.location.hash, "back to the contact's page").toBe(`#/contacts/${contact.id}`); });
  });

  it("writes a client meeting in its own sections, saved on the contact as a meeting", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : contact))) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "note_1" }));
    renderWithClient(<ContactCall contactId={contact.id} type="meeting" permissions={["notes:create"]} />);
    expect((await screen.findByRole("heading", { level: 2 })).textContent).toBe("Client meeting: Aisyah Rahman · Maju Foods");
    fireEvent.change(screen.getByLabelText("Who attended"), { target: { value: "Aisyah and their finance director" } });
    fireEvent.change(screen.getByLabelText("Roles discussed"), { target: { value: "Two finance managers" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the client meeting" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ saveKey: A_SAVE_KEY,
      subjectType: "contact", subjectId: contact.id, kind: "client_meeting", sensitive: false,
      body: "Who attended: Aisyah and their finance director\nRoles discussed: Two finance managers",
    });
  });

  it("records an update call, sorts it into the update's sections and keeps the whole call", async () => {
    const settings = testFieldSettings() as unknown as { lists: { name: string; options: unknown[] }[] };
    settings.lists.push({ name: "contact_update_call", label: "Update call", kind: "open", options: [
      { key: "roles", label: "Roles update", hidden: false, builtIn: true },
      { key: "feedback", label: "Feedback on candidates", hidden: false, builtIn: true },
    ] } as never);
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/settings/fields" ? settings
        : path === "/v1/dictations/sorts/{sortId}" ? { id: "dso_1", status: "done", sections: [{ key: "feedback", text: "Liked Aina; second interview next week." }], other: "", error: null }
          : contact,
    ))) as never);
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/dictations/sorts" ? { id: "dso_1", status: "sorting", sections: [], other: null, error: null } : { id: "note_1" },
    ))) as never);
    renderWithClient(<ContactCall contactId={contact.id} type="update" permissions={KEEPER} />);
    fireEvent.click(await screen.findByRole("button", { name: "Record call" }));
    const sortIt = await screen.findByRole("button", { name: "Sort into the boxes" }, { timeout: 4000 }); // written in, sorted when asked
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save the update call" }).disabled, "the call is sorted before it is saved").toBe(true);
    expect(post.mock.calls.some((p) => p[0] === "/v1/dictations/sorts")).toBe(false);
    fireEvent.click(sortIt);
    await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("Feedback on candidates").value).toBe("Liked Aina; second interview next week."); }, { timeout: 4000 });
    const call = "How are the two finance roles going? We liked Aina, second interview next week.";
    expect(bodyFor(post, "/v1/dictations/sorts")).toEqual({ text: call, kind: "call",
      sections: [{ key: "roles", label: "Roles update" }, { key: "feedback", label: "Feedback on candidates" }] });
    const save = await screen.findByRole<HTMLButtonElement>("button", { name: "Save the update call" });
    await waitFor(() => { expect(save.disabled).toBe(false); });
    fireEvent.click(save);
    await waitFor(() => { expect(post.mock.calls.some((p) => p[0] === "/v1/notes")).toBe(true); });
    expect(bodyFor(post, "/v1/notes")).toEqual({ saveKey: A_SAVE_KEY,
      subjectType: "contact", subjectId: contact.id, kind: "update_call", sensitive: false,
      body: "Feedback on candidates: Liked Aina; second interview next week.", transcript: call,
    });
  });
});
