// The call pages no longer ask how a call ended (1.200.2): a screening call
// and a contact's business development call save without an outcome.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Candidate, type Permission } from "../api/client";
import { ok, RECRUITER, renderWithClient, testCandidate, testFieldSettings, testMe } from "../test-utils";
import { ContactCall } from "./ContactCall";
import { ScreeningCall } from "./ScreeningCall";

afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); window.location.hash = ""; });

const CALLER: Permission[] = [...RECRUITER, "notes:create", "automations.tasks:read"];
const contact = { id: "cont_01jbz6w0m0k8q9x2r3s4t5v6w7", fullName: "Aisyah Rahman", companyName: "Maju Foods", version: 1 };

const reads = (c: Candidate) => vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
  path === "/v1/settings/fields" ? testFieldSettings() : path === "/v1/me" ? testMe(CALLER)
    : path === "/v1/candidates/{candidateId}" ? c : path === "/v1/contacts/{contactId}" ? contact : { items: [] },
))) as never);

function bodyFor(post: { mock: { calls: unknown[][] } }, path: string): Record<string, unknown> | undefined {
  const call = post.mock.calls.find((c) => c[0] === path);
  return (call?.[1] as { body?: Record<string, unknown> } | undefined)?.body;
}

describe("the call pages, without asking how a call ended (1.200.2)", () => {
  it("offers no outcome on a screening call", async () => {
    const c = testCandidate({ compensation: null });
    reads(c);
    renderWithClient(<ScreeningCall candidateId={c.id} permissions={CALLER} />);
    const form = await screen.findByRole("form", { name: "Screening call" });
    expect(within(form).queryByRole("group", { name: "How did it end? (optional)" })).toBeNull();
    expect(within(form).queryByRole("button", { name: "Call back" })).toBeNull();
  });

  it("saves a business development call without an outcome", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : contact))) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "note_1" }));
    renderWithClient(<ContactCall contactId={contact.id} type="bd" permissions={["notes:create"]} />);
    await screen.findByRole("heading", { level: 2 });
    expect(screen.queryByRole("button", { name: "Voicemail" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Next steps"), { target: { value: "Send terms on Monday" } });
    fireEvent.click(screen.getByRole("button", { name: "Save the business development call" }));
    await waitFor(() => { expect(bodyFor(post, "/v1/notes")).toBeDefined(); });
    expect(bodyFor(post, "/v1/notes")).toMatchObject({ kind: "bd_call", body: "Next steps: Send terms on Monday" });
    expect(bodyFor(post, "/v1/notes")?.outcome).toBeUndefined();
  });
});
