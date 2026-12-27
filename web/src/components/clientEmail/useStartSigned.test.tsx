import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../../api/client";
import { ok, renderWithClient, testMe } from "../../test-utils";
import { EmailComposer } from "../EmailComposer";
import { ClientEmail } from "./ClientEmail";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SIGNATURE = "<p>Nurul Huda<br>Senior Recruiter, Contoh Recruitment</p>";
const template: Schemas["EmailTemplate"] = {
  id: "etpl_1", version: 1, name: "Catching up", subject: "Catching up", body: "x",
  bodyHtml: "<p>Dear Aisyah,</p><p>How are you?</p>", shared: true, createdAt: "x", updatedAt: "x",
};
const reads = (permissions: Permission[]) =>
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/me") return Promise.resolve(ok(testMe(permissions)));
    if (path === "/v1/email-signature") return Promise.resolve(ok({ bodyHtml: SIGNATURE, version: 1, updatedAt: null }));
    if (path === "/v1/email-templates") return Promise.resolve(ok({ items: [template], placeholders: [], fields: [] }));
    return Promise.resolve(ok({ items: [] }));
  }) as never);
const writes = () =>
  vi.spyOn(api, "POST").mockImplementation(((path: string) => {
    if (path === "/v1/email-previews") return Promise.resolve(ok({ subject: "", bodyHtml: "", missing: [], salary: false, clientEmail: "hr@client.test", fieldValues: {} }));
    if (path === "/v1/email-drafts") return Promise.resolve(ok({ to: ["aisyah@mail.test"], subject: "Catching up", body: "", bodyHtml: template.bodyHtml, missing: [] }));
    if (path === "/v1/email-templates") return Promise.resolve(ok({ ...template, id: "etpl_2", name: "Mine" }));
    return Promise.resolve(ok({ id: "eml_1" }));
  }) as never);
const bodyOf = (post: ReturnType<typeof writes>, path: string) =>
  (post as unknown as { mock: { calls: [string, { body: { bodyHtml: string } }][] } }).mock.calls.find((c) => c[0] === path)?.[1].body.bodyHtml ?? "";
const times = (html: string, text: string) => html.split(text).length - 1;

// Every email written from a candidate's, contact's or job's Email button starts
// with the person's own signature, as Outlook adds it (1.140.3).
describe("your signature in emails written in HyPlug", () => {
  it("starts an email to a candidate or contact with it, keeps it below a template, and sends it", async () => {
    reads(["emails:send"]);
    const post = writes();
    renderWithClient(<EmailComposer candidateId="cand_1" defaultTo="aisyah@mail.test" permissions={["emails:send"]} canManageTemplates={false} canCreateTemplates onDone={vi.fn()} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    await waitFor(() => { expect(box.innerHTML).toContain("Senior Recruiter, Contoh Recruitment"); });
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await new Promise((r) => setTimeout(r, 50));
    expect(bodyOf(post, "/v1/emails"), "a signature alone is not a message").toBe("");

    fireEvent.change(await screen.findByLabelText("Template"), { target: { value: "etpl_1" } });
    await waitFor(() => { expect(box.innerHTML).toContain("Dear Aisyah,"); });
    expect(times(box.innerHTML, "Contoh Recruitment"), "once, never twice").toBe(1);
    expect(box.innerHTML.indexOf("Dear Aisyah,")).toBeLessThan(box.innerHTML.indexOf("Contoh Recruitment"));

    fireEvent.click(screen.getByRole("button", { name: "Save as template" }));
    fireEvent.change(screen.getByLabelText("New template name"), { target: { value: "Mine" } });
    fireEvent.click(screen.getByRole("button", { name: "Save template" }));
    await waitFor(() => { expect(bodyOf(post, "/v1/email-templates")).toContain("Dear Aisyah,"); });
    expect(bodyOf(post, "/v1/email-templates"), "a template is for everyone: not your signature").not.toContain("Contoh Recruitment");

    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => { expect(bodyOf(post, "/v1/emails")).toContain("Dear Aisyah,"); });
    expect(bodyOf(post, "/v1/emails")).toContain("Senior Recruiter, Contoh Recruitment");
  });

  it("starts an email to the client from the job with it, and keeps it below a template", async () => {
    const permissions: Permission[] = ["emails:send", "emails.templates:manage"];
    reads(permissions);
    const post = writes();
    renderWithClient(<ClientEmail candidateId="cand_1" applicationId="appl_1" permissions={permissions} onClose={vi.fn()} />);
    const panel = screen.getByRole("region", { name: "Email client" });
    const box = within(panel).getByRole("textbox", { name: "Message" });
    await waitFor(() => { expect(box.innerHTML).toContain("Senior Recruiter, Contoh Recruitment"); });

    await within(panel).findByRole("option", { name: "Catching up" });
    fireEvent.change(within(panel).getByLabelText("Template"), { target: { value: "etpl_1" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Use selected template" }));
    await waitFor(() => { expect(box.innerHTML).toContain("Dear Aisyah,"); });
    expect(times(box.innerHTML, "Contoh Recruitment")).toBe(1);

    fireEvent.change(within(panel).getByLabelText("Template name"), { target: { value: "Mine" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Save as new" }));
    await waitFor(() => { expect(bodyOf(post, "/v1/email-templates")).toContain("Dear Aisyah,"); });
    expect(bodyOf(post, "/v1/email-templates")).not.toContain("Contoh Recruitment");
  });

  it("keeps an indented paragraph or a rule as part of the message (not a quoted email)", async () => {
    reads(["emails:send"]);
    const post = writes();
    renderWithClient(<EmailComposer candidateId="cand_1" defaultTo="aisyah@mail.test" permissions={["emails:send"]} canManageTemplates={false} canCreateTemplates onDone={vi.fn()} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    await waitFor(() => { expect(box.innerHTML).toContain("Contoh Recruitment"); });
    box.innerHTML = `<p>Hi Aisyah,</p><blockquote><p>An indented point</p></blockquote><hr><p>After the rule</p>${box.innerHTML}`;
    fireEvent.input(box);
    fireEvent.click(screen.getByRole("button", { name: "Save as template" }));
    fireEvent.change(screen.getByLabelText("New template name"), { target: { value: "Mine" } });
    fireEvent.click(screen.getByRole("button", { name: "Save template" }));
    await waitFor(() => { expect(bodyOf(post, "/v1/email-templates")).toContain("After the rule"); });
    expect(bodyOf(post, "/v1/email-templates")).toContain("An indented point");
    expect(bodyOf(post, "/v1/email-templates")).not.toContain("Contoh Recruitment");
  });

  it("puts it back with Insert signature after it was deleted", async () => {
    reads(["emails:send"]);
    writes();
    renderWithClient(<EmailComposer candidateId="cand_1" defaultTo="aisyah@mail.test" permissions={["emails:send"]} canManageTemplates={false} onDone={vi.fn()} />);
    const box = screen.getByRole("textbox", { name: "Message" });
    await waitFor(() => { expect(box.innerHTML).toContain("Contoh Recruitment"); });
    box.innerHTML = "<p>Hi Aisyah,</p>";
    fireEvent.input(box);
    fireEvent.click(screen.getByRole("button", { name: "More formatting" }));
    fireEvent.click(screen.getByRole("button", { name: "Insert signature" }));
    await waitFor(() => { expect(box.innerHTML).toContain("Contoh Recruitment"); });
    expect(box.innerHTML).toContain("Hi Aisyah,");
  });
});
