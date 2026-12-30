import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { clearToken, setToken } from "../auth";
import { ok, renderWithClient, sentBody, testMe } from "../test-utils";
import { ClientEmail } from "./clientEmail/ClientEmail";
import { ContactEmails } from "./ContactEmails";
import { keptEmail } from "./keepOnClose";
import { OutlookDraftEditor } from "./outlook/OutlookDraftEditor";
import { tokenOf } from "./repliesTestApi";
import { allowDialogs } from "./whatsAppTestApi";

beforeEach(() => { localStorage.clear(); });
afterEach(() => {
  cleanup();
  clearToken();
  vi.restoreAllMocks();
});

function serve(mailbox: Record<string, unknown>, outlookDraft: "ok" | "fails" = "ok") {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/mailbox" ? { storageReady: true, microsoftReady: true, googleReady: false, serverMode: "live", version: 1, ...mailbox }
      : path === "/v1/me" ? testMe([]) : path === "/v1/email-templates" ? { items: [], placeholders: [], fields: [] } : { items: [] },
  ))) as never);
  return vi.spyOn(api, "POST").mockImplementation(((path: string) => {
    if (path === "/v1/outlook/drafts") return Promise.resolve(outlookDraft === "ok" ? ok({ messageId: "omg_1" }) : { error: { error: { code: "INTERNAL", message: "down" } }, response: new Response(null, { status: 503 }) });
    return Promise.resolve(ok({ subject: "", bodyHtml: "", missing: [], salary: false, clientEmail: null, fieldValues: {} }));
  }) as never);
}

async function writeAndCancel() {
  renderWithClient(<ContactEmails contactId="cont_1" email="aisyah@contoh.test" permissions={["emails:read", "emails:send"]} />);
  fireEvent.click(await screen.findByRole("button", { name: "Write email" }));
  fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Catching up" } });
  const box = screen.getByRole("textbox", { name: "Message" });
  box.innerHTML = "<p>Dear Aisyah,</p>";
  fireEvent.input(box);
  fireEvent.change(screen.getByLabelText("To"), { target: { value: "aisyah@contoh.test, half-typed@" } });
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
}

describe("an email closed unsent is kept (1.174.0)", () => {
  it("goes to Outlook's Drafts when the Outlook mailbox is connected", async () => {
    const post = serve({ connected: true, provider: "microsoft" });
    await writeAndCancel();
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/outlook/drafts", expect.anything()); });
    const call = post.mock.calls.findIndex((c) => c[0] === "/v1/outlook/drafts");
    expect(sentBody(post, call)).toMatchObject({ to: ["aisyah@contoh.test"], subject: "Catching up" }); // a half-typed address left out
    expect((sentBody(post, call) as { bodyHtml: string }).bodyHtml).toContain("Dear Aisyah");
    await waitFor(() => { expect(screen.queryByRole("form", { name: "Write email" })).toBeNull(); });
    expect(keptEmail("contact:cont_1:"), "not kept twice").toBeNull();
  });

  it("is kept here without one, and comes back the next time, to send or discard", async () => {
    const post = serve({ connected: false });
    await writeAndCancel();
    await waitFor(() => { expect(screen.queryByRole("form", { name: "Write email" })).toBeNull(); });
    expect(post).not.toHaveBeenCalledWith("/v1/outlook/drafts", expect.anything());
    fireEvent.click(screen.getByRole("button", { name: "Write email" }));
    expect(screen.getByText(/Your email from before, not sent yet/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>("Subject").value).toBe("Catching up");
    fireEvent.click(screen.getByRole("button", { name: "Discard it" }));
    expect(screen.getByLabelText<HTMLInputElement>("Subject").value).toBe("");
    expect(keptEmail("contact:cont_1:")).toBeNull();
  });

  it("is kept here when Outlook cannot take it: never lost", async () => {
    serve({ connected: true, provider: "microsoft" }, "fails");
    await writeAndCancel();
    await waitFor(() => { expect(keptEmail("contact:cont_1:")?.subject).toBe("Catching up"); });
  });

  it("closes with nothing kept when nothing was written", async () => {
    const post = serve({ connected: true, provider: "microsoft" });
    renderWithClient(<ContactEmails contactId="cont_1" email="aisyah@contoh.test" permissions={["emails:read", "emails:send"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Write email" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => { expect(screen.queryByRole("form", { name: "Write email" })).toBeNull(); });
    expect(post).not.toHaveBeenCalledWith("/v1/outlook/drafts", expect.anything());
    expect(keptEmail("contact:cont_1:")).toBeNull();
  });

  // On a computer two people use: the next one to sign in is never shown it.
  const windows = {
    "to a contact": async () => {
      renderWithClient(<ContactEmails contactId="cont_1" email="aisyah@contoh.test" permissions={["emails:read", "emails:send"]} />);
      fireEvent.click(await screen.findByRole("button", { name: "Write email" }));
    },
    "to a client": () => {
      renderWithClient(<ClientEmail candidateId="cand_1" applicationId="appl_1" permissions={["emails:send"]} onClose={vi.fn()} />);
      return Promise.resolve();
    },
    "in the docked Outlook": () => {
      allowDialogs();
      renderWithClient(<OutlookDraftEditor inDock id={null} onClose={vi.fn()} />);
      return Promise.resolve();
    },
  };
  const subject = () => screen.getByLabelText<HTMLInputElement>("Subject").value;

  it.each(Object.keys(windows) as (keyof typeof windows)[])("comes back only for the person who wrote it: %s", async (which) => {
    const docked = which === "in the docked Outlook";
    serve(docked ? { connected: true, provider: "microsoft" } : { connected: false }, "fails");
    setToken(tokenOf("usr_1"));
    await windows[which]();
    if (docked) clearToken(); // signing out closes the dock, and by then nobody is signed in
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Catching up" } });
    if (docked) cleanup();
    else fireEvent.click(screen.getAllByRole("button", { name: /^(Cancel|Close)$/ })[0] as HTMLElement);
    await waitFor(() => { expect(Object.keys(localStorage).join(), "kept").toContain("unsent"); });
    cleanup();

    setToken(tokenOf("usr_2"));
    await windows[which]();
    expect(subject(), "someone else").toBe("");
    cleanup();

    setToken(tokenOf("usr_1"));
    await windows[which]();
    expect(subject()).toBe("Catching up");
  });

  it.each([["for them", "tnt_1:usr_1:"], ["before HyPlug told people apart (1.306.1)", ""]])("comes back once when it was kept %s", async (_, whose) => {
    serve({ connected: false });
    setToken(tokenOf("usr_1"));
    localStorage.setItem(`hyplug.email.unsent.${whose}contact:cont_1:`, JSON.stringify({ to: "aisyah@contoh.test", cc: "", bcc: "", subject: "Catching up", html: "" }));
    await windows["to a contact"]();
    expect(subject()).toBe("Catching up");
    fireEvent.click(screen.getByRole("button", { name: "Discard it" }));
    cleanup();
    await windows["to a contact"]();
    expect(subject()).toBe("");
  });
});
