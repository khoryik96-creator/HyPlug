// The call pages no longer ask how a call ended (1.200.2): a screening call
// and a contact's business development call save without an outcome.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Candidate, type Permission } from "../api/client";
import { setToken } from "../auth";
import { RESTORED, writeCallDraft } from "../components/callDraft";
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

  it("never saves the outcome of a draft kept from before 1.200.2, which the form can no longer show or take off", async () => {
    setToken(`h.${btoa(JSON.stringify({ tid: "tnt_1", sub: "usr_aina", jti: "sess_aina", exp: 4_000_000_000 })).replace(/=+$/, "")}.s`);
    writeCallDraft("contact.bd_call", contact.id, { answers: { next_steps: "Send terms on Monday" }, other: "", spoken: "", sensitive: false,
      call: null, waits: null, outcome: "interested" });
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : contact))) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "note_1" }));
    renderWithClient(<ContactCall contactId={contact.id} type="bd" permissions={["notes:create"]} />);
    expect(await screen.findByText(RESTORED), "what was typed comes back").toBeTruthy();
    await waitFor(() => { expect(screen.getByLabelText<HTMLTextAreaElement>("Next steps").value).toBe("Send terms on Monday"); });
    fireEvent.click(screen.getByRole("button", { name: "Save the business development call" }));
    await waitFor(() => { expect(bodyFor(post, "/v1/notes")).toBeDefined(); });
    expect(bodyFor(post, "/v1/notes")?.outcome, "how it ended is not sent").toBeUndefined();
  });

  it("brings nothing back from a draft that held only how the call ended", async () => {
    setToken(`h.${btoa(JSON.stringify({ tid: "tnt_1", sub: "usr_aina", jti: "sess_aina", exp: 4_000_000_000 })).replace(/=+$/, "")}.s`);
    writeCallDraft("contact.bd_call", contact.id, { answers: {}, other: "", spoken: "", sensitive: false, call: null, waits: null, outcome: "voicemail" });
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : contact))) as never);
    renderWithClient(<ContactCall contactId={contact.id} type="bd" permissions={["notes:create"]} />);
    await screen.findByRole("heading", { level: 2 });
    expect(screen.queryByText(RESTORED)).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save the business development call" }).disabled, "nothing to save").toBe(true);
  });
});
