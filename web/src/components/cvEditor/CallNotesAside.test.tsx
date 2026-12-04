import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api, type Note, type Permission } from "../../api/client";
import { ok, renderWithClient, testMe } from "../../test-utils";
import { CallNotesAside, CallNotesToggle, useCallNotesShown } from "./CallNotesAside";

afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

const note = (id: string, kind: Note["kind"], body: string, at: string): Note => ({
  id, subjectType: "candidate", subjectId: "cand_1", kind, body, sensitive: false, authorId: "usr_1", authorName: "Aina Rahman", createdAt: at, mentions: [],
});

it("shows the candidate's call notes beside the CV, newest first, one kind at a time if asked (1.129.0)", async () => {
  vi.spyOn(api, "GET").mockResolvedValue(ok({ hiddenSensitive: 0, items: [
    note("note_3", "update_call", "Interviews and offers elsewhere: Final round at a bank", "2026-12-03T09:00:00Z"),
    note("note_2", "general", "Sent the CV to the client", "2026-12-02T09:00:00Z"),
    note("note_1", "screening", "RFL: No growth since the merger\nLF: Regional finance role", "2026-12-01T09:00:00Z"),
  ] }));
  renderWithClient(<CallNotesAside candidateId="cand_1" />);
  const aside = await screen.findByRole("complementary", { name: "Call notes" });
  const calls = await within(aside).findAllByRole("article");
  expect(calls.map((c) => c.querySelector("strong")?.textContent)).toEqual(["Update call", "Screening"]); // not a general note
  expect(within(calls[1] as HTMLElement).getByText("No growth since the merger")).toBeTruthy(); // as question and answer
  fireEvent.click(within(aside).getByRole("radio", { name: "Screening" }));
  expect(within(aside).getAllByRole("article")).toHaveLength(1);
});

function Toggle() {
  const [shown, set, canRead] = useCallNotesShown();
  return <>{canRead && <CallNotesToggle shown={shown} onToggle={set} />}{shown && <p>Notes here</p>}</>;
}
const asMe = (permissions: Permission[]) => vi.spyOn(api, "GET").mockResolvedValue(ok(testMe(permissions)));

it("hides and shows the call notes, remembered in this browser", async () => {
  asMe(["notes:read"]);
  renderWithClient(<Toggle />);
  expect(await screen.findByText("Notes here")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Hide call notes" }));
  expect(screen.queryByText("Notes here")).toBeNull();
  cleanup();
  renderWithClient(<Toggle />);
  expect(await screen.findByRole("button", { name: "Call notes" })).toBeTruthy();
});

it("offers no call notes to a role that may not read notes (review of 1.129.0)", async () => {
  const get = asMe([]);
  renderWithClient(<Toggle />);
  await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/me"); });
  expect(screen.queryByText("Notes here")).toBeNull();
  expect(screen.queryByRole("button", { name: /call notes/i })).toBeNull();
});
