import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient, sentBody } from "../test-utils";
import { EmailTemplates } from "./EmailTemplates";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const template = {
  id: "etpl_1", version: 2, name: "Submit to client", subject: "Candidate for you", body: "Hi\nSalary: [Expected salary]", shared: true,
  bodyHtml: "<p>Hi <b>there</b></p><p>Salary: [Expected salary]</p>", createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
};
const fields = [
  { token: "[Candidate name]", key: "candidate.fullName", label: "Candidate name", salary: false },
  { token: "[Expected salary]", key: "candidate.expectedSalary", label: "Expected salary", salary: true },
];
const reads = () => vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
  path === "/v1/email-templates" ? { items: [template], fields, placeholders: [] } : { items: [] },
))) as never);

describe("email templates", () => {
  it("show their formatting, and are edited with CV Studio's toolbar and a field picker", async () => {
    reads();
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(template));
    renderWithClient(<EmailTemplates canManage />);
    const shown = await screen.findByRole("region", { name: "Submit to client" });
    expect(within(shown).getByText("there").tagName).toBe("B");
    fireEvent.click(within(shown).getByRole("button", { name: "Change Submit to client" }));

    const toolbar = screen.getByRole("toolbar", { name: "Formatting" });
    for (const name of ["Bold", "Italic", "Underline", "Indent", "Outdent", "Bullets"]) {
      expect(within(toolbar).getByRole("button", { name })).toBeTruthy();
    }
    const fieldsInBody = within(toolbar).getByLabelText<HTMLSelectElement>("Insert field");
    expect(Array.from(fieldsInBody.options).map((o) => o.text)).toEqual(["Insert field…", "Candidate name", "Expected salary (salary)"]);
    fireEvent.change(fieldsInBody, { target: { value: "[Candidate name]" } });
    expect(screen.getByRole("textbox", { name: "Message" }).textContent).toContain("[Candidate name]");

    // The same picker puts a field in the subject when the cursor was last there.
    const subject = screen.getByRole("textbox", { name: "Subject" });
    fireEvent.focus(subject);
    fireEvent.change(fieldsInBody, { target: { value: "[Candidate name]" } });
    expect((screen.getByRole("textbox", { name: "Message" }).textContent.match(/\[Candidate name\]/g) ?? []).length).toBe(1);
    fireEvent.focus(screen.getByRole("textbox", { name: "Message" }));
    fireEvent.change(fieldsInBody, { target: { value: "[Candidate name]" } });
    expect((screen.getByRole("textbox", { name: "Message" }).textContent.match(/\[Candidate name\]/g) ?? []).length).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    const sent = sentBody(put) as { subject: string; bodyHtml: string; version: number };
    expect(sent.version).toBe(2);
    expect(sent.subject).toBe("Candidate for you[Candidate name]");
    expect(sent.bodyHtml).toContain("<b>there</b>");
    expect(sent.bodyHtml).toContain("[Candidate name][Candidate name]");
  });

  it("are only read by those who may not change them", async () => {
    reads();
    renderWithClient(<EmailTemplates canManage={false} />);
    await screen.findByRole("region", { name: "Submit to client" });
    expect(screen.queryByRole("button", { name: /^Change/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add template" })).toBeNull();
  });

  const own = { ...template, id: "etpl_2", name: "Quick hello", subject: "Hello", shared: false };
  const readsBoth = () => vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/email-templates" ? { items: [own, template], fields, placeholders: [] } : { items: [] },
  ))) as never);

  it("are one's own, and the company's: a recruiter changes theirs and adds for themselves (1.269.0)", async () => {
    readsBoth();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(own));
    renderWithClient(<EmailTemplates canManage={false} canCreate />);
    const mine = await screen.findByRole("region", { name: "Your own templates" });
    expect(mine.textContent).toContain("Only you see these");
    expect(within(mine).getByRole("region", { name: "Quick hello" })).toBeTruthy();
    const company = screen.getByRole("region", { name: "Company templates" });
    expect(within(company).getByRole("region", { name: "Submit to client" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Change / }).map((b) => b.getAttribute("aria-label"))).toEqual(["Change Quick hello"]);

    fireEvent.click(screen.getByRole("button", { name: "Add template" }));
    expect(screen.queryByRole("group", { name: "Who sees it" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Mine" } });
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Hi" } });
    const box = screen.getByRole("textbox", { name: "Message" });
    box.innerHTML = "<p>Hi</p>";
    fireEvent.input(box);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toMatchObject({ name: "Mine", shared: false });
  });

  it("are deleted here by who may change them, once they say so (1.269.0)", async () => {
    readsBoth();
    const del = vi.spyOn(api, "DELETE").mockResolvedValue({ data: undefined, response: new Response(null, { status: 204 }) });
    const ask = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    renderWithClient(<EmailTemplates canManage={false} canCreate />);
    const button = await screen.findByRole("button", { name: "Delete Quick hello" });
    expect(screen.queryByRole("button", { name: "Delete Submit to client" })).toBeNull();
    fireEvent.click(button);
    expect(del).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => { expect(del).toHaveBeenCalledWith("/v1/email-templates/{templateId}", { params: { path: { templateId: "etpl_2" } } }); });
    expect(ask.mock.calls[1]?.[0]).toBe('Delete the template "Quick hello"?');
    cleanup();
    renderWithClient(<EmailTemplates canManage />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete Submit to client" }));
    expect(ask.mock.calls[2]?.[0]).toContain("Everyone in the company loses it.");
  });

  it("added in Settings by those who change the company's are everyone's, unless they say only theirs (1.269.0)", async () => {
    readsBoth();
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(template));
    renderWithClient(<EmailTemplates canManage />);
    fireEvent.click(await screen.findByRole("button", { name: "Add template" }));
    const who = screen.getByRole("group", { name: "Who sees it" });
    expect(within(who).getByRole<HTMLInputElement>("radio", { name: "Everyone in the company" }).checked).toBe(true);
    expect(within(who).queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    fireEvent.click(screen.getByRole("button", { name: "Change Submit to client" }));
    fireEvent.click(screen.getByRole("radio", { name: "Only me" }));
    expect(screen.getByRole("status").textContent).toContain("Your colleagues will no longer have this template");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toMatchObject({ version: 2, shared: false });
  });

  it("show a candidate's values for the fields while the template is written, keeping the fields", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/email-templates" ? { items: [template], fields, placeholders: [] }
        : path === "/v1/candidates" ? { items: [{ id: "cand_1", fullName: "Siti Aisyah", currentTitle: "Accountant" }], nextCursor: null }
          : { items: [] },
    ))) as never);
    const post = vi.spyOn(api, "POST").mockImplementation(((_: string, init: { body: { subject: string; bodyHtml: string } }) => Promise.resolve(ok({
      subject: init.body.subject.replace("[Candidate name]", "Siti Aisyah"),
      bodyHtml: init.body.bodyHtml.replace("[Candidate name]", "Siti Aisyah").replace("[Expected salary]", "RM 12,000 / month"),
      missing: [], salary: true, clientEmail: null, fieldValues: {},
    }))) as never);
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(template));
    renderWithClient(<EmailTemplates canManage canPreview />);
    fireEvent.click(within(await screen.findByRole("region", { name: "Submit to client" })).getByRole("button", { name: "Change Submit to client" }));

    fireEvent.change(screen.getByLabelText("Candidate to preview with"), { target: { value: "Siti" } });
    fireEvent.click(await screen.findByRole("button", { name: "Siti Aisyah" }));
    const preview = screen.getByRole("region", { name: "Preview with a candidate" });
    await waitFor(() => { expect(preview.textContent).toContain("RM 12,000 / month"); });
    expect((sentBody(post) as { candidateId: string }).candidateId).toBe("cand_1");

    fireEvent.change(within(screen.getByRole("toolbar", { name: "Formatting" })).getByLabelText("Insert field"), { target: { value: "[Candidate name]" } });
    await waitFor(() => { expect(preview.querySelector(".email-body")?.textContent).toContain("Siti Aisyah"); }, { timeout: 2000 });
    expect(screen.getByRole("textbox", { name: "Message" }).textContent).toContain("[Candidate name]");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect((sentBody(put) as { bodyHtml: string }).bodyHtml).toContain("[Candidate name]");
  });
});
