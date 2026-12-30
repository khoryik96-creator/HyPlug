import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../../api/client";
import { leaveFilePicker, ok, pressEscape, RECRUITER, renderWithClient, sentBody, testMe } from "../../test-utils";
import { NotificationBell } from "../Notifications";

beforeAll(() => {
  if (typeof HTMLDialogElement.prototype.showModal !== "function") {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.open = true; } });
  }
  if (typeof HTMLDialogElement.prototype.close !== "function") {
    Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.open = false; } });
  }
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const approved: Schemas["Notification"] = {
  id: "client_answer:cslc_1", kind: "client_answer", title: "Client approved Farid Hassan", detail: "Finance Manager, Maju Foods Bhd",
  href: "#/jobs/job_1", at: "2026-11-22T01:00:00Z", new: true,
  tell: { candidateId: "cand_1", candidateName: "Farid Hassan", applicationId: "app_1", jobId: "job_1",
    subject: "Good news about the Finance Manager role", message: "Hi Farid,\n\nGood news: Maju Foods Bhd would like to meet you." },
};
const question: Schemas["Notification"] = { ...approved, id: "client_answer:cslc_2", title: "Client has a question about Wei Tan", tell: undefined };

function serve(permissions: Permission[]) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/notifications" ? { unseen: 1, morningEmail: false, mutedKinds: [], asOf: "2026-11-22T02:00:00Z", items: [approved, question] }
      : path === "/v1/me" ? testMe(permissions)
        : path === "/v1/candidates/{candidateId}" ? { id: "cand_1", email: "farid@mail.test" }
          : path === "/v1/candidates/{candidateId}/applications" ? { items: [{ id: "app_1", jobId: "job_1", jobTitle: "Finance Manager", companyName: "Maju Foods Bhd" }] }
          : { items: [], fields: [] },
  ))) as never);
  const nothing = { data: undefined, error: undefined, response: new Response(null, { status: 204 }) };
  const draft = { text: "", fields: [], numbers: [{ label: "Mobile", number: "+60 12 345 6789", chatNumber: "60123456789" }], missing: [] };
  return vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(path === "/v1/whatsapp-drafts" ? ok(draft) : nothing)) as never);
}

async function openBell() {
  renderWithClient(<NotificationBell />);
  fireEvent.click(await screen.findByLabelText("Notifications: 1 new"));
  const menu = screen.getByRole("dialog", { name: "Notifications" });
  const item = within(menu).getByText("Client approved Farid Hassan").closest("li");
  if (!item) throw new Error("no item");
  return { menu, item: item as HTMLElement };
}

it("offers to tell the candidate of a client's answer, in their email composer with the message filled in", async () => {
  serve([...RECRUITER, "emails:send", "notes:create"]);
  const { menu, item } = await openBell();
  expect(await within(item).findByText("Tell Farid:")).toBeTruthy(); // once who may send is known
  expect(within(item).getByRole("button", { name: "Tell Farid Hassan on WhatsApp" })).toBeTruthy();
  const asked = within(menu).getByText("Client has a question about Wei Tan").closest("li") as HTMLElement;
  expect(within(asked).queryByText(/Tell/), "nothing to tell after a question").toBeNull();

  fireEvent.click(within(item).getByRole("button", { name: "Tell Farid Hassan by email" }));
  const dialog = await screen.findByRole("dialog", { name: "Email Farid Hassan" });
  const form = await within(dialog).findByRole("form", { name: "Write email" });
  expect(within(form).getByRole<HTMLInputElement>("textbox", { name: "Subject" }).value).toBe("Good news about the Finance Manager role");
  expect(within(form).getByText(/Good news: Maju Foods Bhd would like to meet you\./)).toBeTruthy();
  expect(menu.closest("details")?.open, "the bell closed").toBe(false);

  leaveFilePicker(dialog);
  await new Promise((resolve) => { setTimeout(resolve, 30); });
  expect(dialog.isConnected, "Cancel in the file picker leaves it open").toBe(true);
  pressEscape(dialog);
  await waitFor(() => { expect(dialog.isConnected, "Escape closes it").toBe(false); });
});

it("opens WhatsApp with the same message, for the job the client answered about", async () => {
  const post = serve([...RECRUITER, "emails:send", "notes:create", "pipeline:read"]);
  const { item } = await openBell();
  fireEvent.click(await within(item).findByRole("button", { name: "Tell Farid Hassan on WhatsApp" }));
  const dialog = await screen.findByRole("dialog", { name: "WhatsApp Farid Hassan" });
  expect(within(dialog).getByRole<HTMLTextAreaElement>("textbox", { name: "Message" }).value)
    .toBe("Hi Farid,\n\nGood news: Maju Foods Bhd would like to meet you.");
  const drafted = post.mock.calls.findIndex((call) => (call as unknown[])[0] === "/v1/whatsapp-drafts");
  expect(sentBody(post, drafted), "fields filled for that job").toMatchObject({ candidateId: "cand_1", applicationId: "app_1" });
  await waitFor(() => { expect(within(dialog).getByRole<HTMLSelectElement>("combobox", { name: "Job" }).value).toBe("app_1"); });
});

it("offers nothing to someone who may not send", async () => {
  serve([...RECRUITER].filter((p) => p !== "emails:send"));
  const { item } = await openBell();
  await screen.findByText("Client approved Farid Hassan");
  expect(within(item).queryByText(/Tell/)).toBeNull();
});
