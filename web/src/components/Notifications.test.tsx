import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { failure, ok, renderWithClient, sentBody } from "../test-utils";
import { NotificationBell, NotificationSettings } from "./Notifications";
import { resetCvImports } from "./outlook/outlookCvImports";

afterEach(() => { cleanup(); vi.restoreAllMocks(); resetCvImports(); window.localStorage.removeItem("hiringplug.outlook.cvImports"); });

const noContent = () => ({ data: undefined, error: undefined, response: new Response(null, { status: 204 }) }) as never;

function list(over: Partial<Schemas["NotificationList"]> = {}): Schemas["NotificationList"] {
  return {
    unseen: 1, morningEmail: false, mutedKinds: [], asOf: "2026-11-22T02:00:00Z",
    items: [
      { id: "applicant:app_1", kind: "applicant", title: "Siti Aminah applied", detail: "Accountant, Contoh Berhad", href: "#/candidates/cand_1", at: "2026-11-22T01:00:00Z", new: true },
      { id: "task:tsk_1", kind: "task", title: "Call Wei back", detail: "Overdue, due Fri 20 Nov", href: "#/", at: "2026-11-20T00:00:00Z", new: false },
    ],
    ...over,
  };
}

describe("NotificationBell", () => {
  it("shows how many are new, lists them, and marks them seen when opened", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(list()));
    const post = vi.spyOn(api, "POST").mockResolvedValue(noContent());
    renderWithClient(<NotificationBell />);
    const bell = await screen.findByLabelText("Notifications: 1 new");
    expect(within(bell).getByText("1")).toBeTruthy();

    fireEvent.click(bell);
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(post.mock.calls[0]?.[0]).toBe("/v1/notifications/seen");
    expect(sentBody(post)).toEqual({ upTo: "2026-11-22T02:00:00Z" }); // the list shown, not later
    const menu = screen.getByRole("dialog", { name: "Notifications" });
    const applicant = within(menu).getByText("Siti Aminah applied").closest("li");
    expect(applicant?.className).toContain("new"); // still marked while open
    expect(within(menu).getByText("Call Wei back").closest("a")?.getAttribute("href")).toBe("#/");
    await screen.findByTitle("Notifications"); // the count is gone
  });

  it("lists the CVs imported from Outlook first, counts them until opened, and lights red when one failed", async () => {
    vi.spyOn(api, "GET").mockImplementation((path) => Promise.resolve(path === "/v1/notifications" ? ok(list()) : ok({ items: [] })));
    vi.spyOn(api, "POST").mockResolvedValue(noContent());
    window.localStorage.setItem("hiringplug.outlook.cvImports", JSON.stringify([{ userId: "usr_me", messageId: "omg_1", attachmentId: "att1",
      fileName: "Nadia.PDF", status: "failed", error: "Not a CV.", at: "2026-11-22T01:00:00Z", seen: false }]));
    renderWithClient(<NotificationBell cvImportsFor="usr_me" />);
    const bell = await screen.findByLabelText("Notifications: 2 new, 1 CV failed to import");
    expect(bell.className).toContain("cv-failed");
    expect(within(bell).getByText("2")).toBeTruthy(); // the notification and the CV

    fireEvent.click(bell);
    const menu = screen.getByRole("dialog", { name: "Notifications" });
    const imports = within(menu).getByRole("region", { name: "CV imports" });
    expect(within(imports).getByText("Nadia.PDF").closest("li")?.className).toBe("cv-failed");
    expect(imports.compareDocumentPosition(within(menu).getByText("Siti Aminah applied")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // first
    expect(within(imports).getByRole("link", { name: "All imports" }).getAttribute("href")).toBe("#/import");

    fireEvent.click(bell); // closed: the CV looked at, no longer counted
    await waitFor(() => { expect(bell.getAttribute("aria-label")).not.toContain("CV"); });
    expect(bell.className).not.toContain("cv-failed");
  });

  it("says each import as who, what happened, then where it came from (1.148.1: not \"5 pages\", \"Added to 5 pages\")", async () => {
    vi.spyOn(api, "GET").mockImplementation((path) => Promise.resolve(path === "/v1/notifications" ? ok(list()) : ok({ items: [{ id: "imp_1",
      items: [{ id: "itm_1", status: "added", candidateId: "cand_9", candidateName: "Hong Zhao Rui", fileName: "1 page", error: null },
        { id: "itm_2", status: "unread", candidateId: "cand_8", candidateName: "CV from Siti Aminah on WhatsApp", fileName: "x", error: null }] }] })));
    vi.spyOn(api, "POST").mockResolvedValue(noContent());
    window.localStorage.setItem("hiringplug.outlook.cvImports", JSON.stringify([
      { userId: "usr_me", messageId: "omg_2", attachmentId: "att2", fileName: "Nadia.PDF", status: "reading", at: "2026-11-22T01:00:00Z", seen: false },
      { userId: "usr_me", messageId: "whatsapp:+60123456789", attachmentId: "k1", fileName: "1 page", status: "added", candidateId: "cand_9",
        importId: "imp_1", itemId: "itm_1", at: "2026-11-22T02:00:00Z", seen: false },
      { userId: "usr_me", messageId: "whatsapp:+60111111111", attachmentId: "k2", fileName: "CV from Siti Aminah on WhatsApp.pdf", status: "unread",
        candidateId: "cand_8", importId: "imp_1", itemId: "itm_2", at: "2026-11-22T03:00:00Z", seen: false },
      { userId: "usr_me", messageId: "linkedin:https://www.linkedin.com/in/sean-tan-example", attachmentId: "Profile.pdf", fileName: "Profile.pdf", status: "reading", at: "2026-11-22T04:00:00Z", seen: false },
    ]));
    renderWithClient(<NotificationBell cvImportsFor="usr_me" />);
    fireEvent.click(await screen.findByLabelText(/^Notifications: /));
    const imports = screen.getByRole("region", { name: "CV imports" });
    const [linkedin, unnamed, whatsapp, outlook] = within(imports).getAllByRole("listitem");
    expect(linkedin?.textContent, "the companion's LinkedIn side panel, not Outlook").toBe("Profile.pdfReading the CV…From LinkedIn");
    await waitFor(() => { expect(within(whatsapp as HTMLElement).getByRole("link").textContent).toBe("Hong Zhao Rui"); });
    expect(whatsapp?.textContent).toBe("Hong Zhao RuiCV added to the candidate already in HyPlugFrom WhatsApp");
    expect(within(whatsapp as HTMLElement).getByRole("link").getAttribute("href")).toBe("#/candidates/cand_9");
    expect(outlook?.textContent, "the file until there is a candidate").toBe("Nadia.PDFReading the CV…From Outlook");
    expect(unnamed?.textContent, "a file named as the candidate is not said twice").toBe("CV from Siti Aminah on WhatsAppNew candidate: their name could not be read from the CV, fill it inFrom WhatsApp");
  });

  it("stays orange while a CV imports, though one failed before; waits for the notifications; closes on a CV's link", async () => {
    let answer: (v: unknown) => void = () => undefined;
    vi.spyOn(api, "GET").mockImplementation((path) => (path === "/v1/notifications"
      ? new Promise((resolve) => { answer = resolve; }) as never : Promise.resolve(ok({ items: [] }))));
    vi.spyOn(api, "POST").mockResolvedValue(noContent());
    window.localStorage.setItem("hiringplug.outlook.cvImports", JSON.stringify([
      { userId: "usr_me", messageId: "omg_1", attachmentId: "att1", fileName: "Old.PDF", status: "failed", error: "Not a CV.", at: "2026-11-22T01:00:00Z", seen: false },
      { userId: "usr_me", messageId: "omg_2", attachmentId: "att2", fileName: "New.PDF", status: "uploading", at: new Date().toISOString(), seen: false },
    ]));
    renderWithClient(<NotificationBell cvImportsFor="usr_me" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(document.querySelector(".bell"), "not before the notifications are here (they would never be marked seen)").toBeNull();
    answer(ok(list()));
    const bell = await screen.findByLabelText(/^Notifications: 2 new, 1 CV importing, 1 CV failed to import$/);
    expect(bell.className).toContain("cv-importing"); // under way: orange, as the CV-imports icon showed it
    expect(bell.className).not.toContain("cv-failed");

    fireEvent.click(bell);
    const details = bell.closest("details") as HTMLDetailsElement;
    expect(details.open).toBe(true);
    fireEvent.click(within(screen.getByRole("region", { name: "CV imports" })).getByRole("link", { name: "All imports" }));
    expect(details.open, "closed on following a link, as the notifications' links do").toBe(false);
  });

  it("shows only CV imports to someone who gets no notifications, and nothing without any", async () => {
    const get = vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [] }));
    renderWithClient(<NotificationBell notifications={false} cvImportsFor="usr_me" />);
    expect(document.querySelector(".bell"), "nothing to show: no bell").toBeNull();
    cleanup();
    window.localStorage.setItem("hiringplug.outlook.cvImports", JSON.stringify([{ userId: "usr_me", messageId: "omg_1", attachmentId: "att1",
      fileName: "Nadia.PDF", status: "created", candidateId: "cand_1", at: "2026-11-22T01:00:00Z", seen: false }]));
    resetCvImports(); // read what was saved, as on a new page
    window.localStorage.setItem("hiringplug.outlook.cvImports", JSON.stringify([{ userId: "usr_me", messageId: "omg_1", attachmentId: "att1",
      fileName: "Nadia.PDF", status: "created", candidateId: "cand_1", at: "2026-11-22T01:00:00Z", seen: false }]));
    renderWithClient(<NotificationBell notifications={false} cvImportsFor="usr_me" />);
    const bell = await screen.findByLabelText("Notifications: 1 new, 1 CV imported");
    fireEvent.click(bell);
    const menu = screen.getByRole("dialog", { name: "Notifications" });
    expect(within(menu).getByText("From Outlook · Nadia.PDF")).toBeTruthy();
    expect(within(menu).queryByRole("link", { name: "Choose what you get" })).toBeNull();
    expect((get.mock.calls as unknown as [string][]).some(([path]) => path === "/v1/notifications")).toBe(false);
  });

  it("lights green the moment a CV is formatted, naming the candidate", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(list({ items: [
      { id: "cv_formatted:scv_1", kind: "cv_formatted", title: "Blind CV formatted: Siti Aminah", detail: "Ready under CVs on their page", href: "#/candidates/cand_1", at: "2026-11-22T01:30:00Z", new: true },
    ] })));
    vi.spyOn(api, "POST").mockResolvedValue(noContent());
    renderWithClient(<NotificationBell />);
    const bell = await screen.findByLabelText("Notifications: 1 new, a CV is formatted");
    expect(bell.className).toContain("cv-ready");
    fireEvent.click(bell);
    const menu = await screen.findByRole("dialog", { name: "Notifications" });
    expect(within(menu).getByText("CV ready")).toBeTruthy();
    expect(within(menu).getByText("Blind CV formatted: Siti Aminah").closest("a")?.getAttribute("href")).toBe("#/candidates/cand_1");
  });

  it("says when a profile is made from a CV uploaded any way, and when a job is made from a job description", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(list({ unseen: 2, items: [
      { id: "profile_created:cvf_1", kind: "profile_created", title: "Profile created: Siti Aminah", detail: "From Siti CV.pdf", href: "#/candidates/cand_1", at: "2026-11-22T01:40:00Z", new: true },
      { id: "job_created:job_1", kind: "job_created", title: "Job created: Finance Manager", detail: "From Finance Manager JD.docx", href: "#/jobs/job_1", at: "2026-11-22T01:35:00Z", new: true },
    ] })));
    vi.spyOn(api, "POST").mockResolvedValue(noContent());
    renderWithClient(<NotificationBell />);
    const bell = await screen.findByLabelText("Notifications: 2 new");
    expect(bell.className).toContain("cv-ready"); // a new profile lights it green, as an imported CV did
    fireEvent.click(bell);
    const menu = await screen.findByRole("dialog", { name: "Notifications" });
    expect(within(menu).getByText("Profile created: Siti Aminah").closest("a")?.getAttribute("href")).toBe("#/candidates/cand_1");
    expect(within(menu).getByText("Profile")).toBeTruthy();
    expect(within(menu).getByText("Job created: Finance Manager").closest("a")?.getAttribute("href")).toBe("#/jobs/job_1");
    expect(within(menu).getByText("Job")).toBeTruthy();
  });

  it("does not say twice a profile made from an Outlook attachment, already among the CV imports", async () => {
    vi.spyOn(api, "GET").mockImplementation((path) => Promise.resolve(path === "/v1/notifications" ? ok(list({ unseen: 1, items: [
      { id: "profile_created:cvf_1", kind: "profile_created", title: "Profile created: Nadia Rahman", detail: "From Nadia.PDF", href: "#/candidates/cand_9", at: "2026-11-22T01:40:00Z", new: true },
    ] })) : ok({ items: [] })));
    vi.spyOn(api, "POST").mockResolvedValue(noContent());
    window.localStorage.setItem("hiringplug.outlook.cvImports", JSON.stringify([{ userId: "usr_me", messageId: "omg_1", attachmentId: "att1",
      fileName: "Nadia.PDF", status: "created", candidateId: "cand_9", at: "2026-11-22T01:00:00Z", seen: false }]));
    renderWithClient(<NotificationBell cvImportsFor="usr_me" />);
    const bell = await screen.findByLabelText("Notifications: 1 new, 1 CV imported"); // counted once
    fireEvent.click(bell);
    const menu = screen.getByRole("dialog", { name: "Notifications" });
    expect(within(menu).queryByText("Profile created: Nadia Rahman")).toBeNull();
    expect(within(menu).getByRole("region", { name: "CV imports" }).textContent).toContain("Nadia.PDF");
  });

  it("lists the company's AI limit, linking to its AI use", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(list({ items: [
      { id: "ai_limit:2026-11:100", kind: "ai_limit", title: "AI limit reached: AI features are paused until 1 Dec", detail: "See what used it in Settings › AI usage", href: "#/settings/ai-usage", at: "2026-11-22T01:30:00Z", new: true },
    ] })));
    vi.spyOn(api, "POST").mockResolvedValue(noContent());
    renderWithClient(<NotificationBell />);
    fireEvent.click(await screen.findByLabelText("Notifications: 1 new"));
    const menu = await screen.findByRole("dialog", { name: "Notifications" });
    expect(within(menu).getByText("AI limit")).toBeTruthy();
    const item = within(menu).getByText("AI limit reached: AI features are paused until 1 Dec").closest("li");
    expect(item?.className).toContain("kind-ai_limit");
    expect(item?.querySelector("a")?.getAttribute("href")).toBe("#/settings/ai-usage");
  });

  it("lists security notices, opening the audit log's sign-ins", async () => {
    const href = "#/settings/audit-log?what=sign-ins&from=2026-12-07&to=2026-12-07";
    vi.spyOn(api, "GET").mockResolvedValue(ok(list({ items: [
      { id: "security:sign_ins:usr_1:2026-12-07", kind: "security", title: "6 failed sign-ins as Aisha Rahman", detail: "A wrong password or two-step code, the last from 203.0.113.7", href, at: "2026-12-07T01:30:00Z", new: true },
    ] })));
    vi.spyOn(api, "POST").mockResolvedValue(noContent());
    renderWithClient(<NotificationBell />);
    fireEvent.click(await screen.findByLabelText("Notifications: 1 new"));
    const menu = await screen.findByRole("dialog", { name: "Notifications" });
    expect(within(menu).getByText("Security")).toBeTruthy();
    const item = within(menu).getByText("6 failed sign-ins as Aisha Rahman").closest("li");
    expect(item?.className).toContain("kind-security");
    expect(item?.querySelector("a")?.getAttribute("href")).toBe(href);
  });

  it("says who tagged you in a note, opening that note", async () => {
    const href = "#/companies/comp_1?tab=activity&note=note_1";
    vi.spyOn(api, "GET").mockResolvedValue(ok(list({ items: [
      { id: "mention:note_1", kind: "mention", title: "Ben Tan mentioned you in a note on Contoh Berhad", detail: "@Aida Rahman please call their HR", href, at: "2026-11-22T01:30:00Z", new: true },
    ] })));
    vi.spyOn(api, "POST").mockResolvedValue(noContent());
    renderWithClient(<NotificationBell />);
    fireEvent.click(await screen.findByLabelText("Notifications: 1 new"));
    const item = within(await screen.findByRole("dialog", { name: "Notifications" })).getByText("Ben Tan mentioned you in a note on Contoh Berhad").closest("li");
    expect(item?.className).toContain("kind-mention");
    expect(within(item as HTMLElement).getByText("Tagged")).toBeTruthy();
    expect(item?.querySelector("a")?.getAttribute("href")).toBe(href);
  });

  it("says who tagged you on a client meeting, beside their tag in its note", async () => {
    const href = "#/contacts/con_1?tab=activity&note=note_1", at = "2026-11-22T01:30:00Z";
    vi.spyOn(api, "GET").mockResolvedValue(ok(list({ unseen: 2, items: [
      { id: "mention:note_1:joined", kind: "mention", title: "Ben Tan tagged you on a client meeting with Wei Ling", detail: "Agenda: the brief", href, at, new: true },
      { id: "mention:note_1", kind: "mention", title: "Ben Tan mentioned you in a note on Wei Ling", detail: "Agenda: the brief", href, at, new: true },
    ] })));
    vi.spyOn(api, "POST").mockResolvedValue(noContent());
    renderWithClient(<NotificationBell />);
    fireEvent.click(await screen.findByLabelText("Notifications: 2 new"));
    const menu = within(await screen.findByRole("dialog", { name: "Notifications" }));
    expect(menu.getByText("Ben Tan tagged you on a client meeting with Wei Ling").closest("a")?.getAttribute("href")).toBe(href);
    expect(menu.getAllByText("Tagged")).toHaveLength(2);
  });

  it("is marked while open, and closes by itself after 30 seconds", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(list({ unseen: 0, items: [] })));
    renderWithClient(<NotificationBell />);
    const bell = await screen.findByTitle("Notifications");
    vi.useFakeTimers();
    try {
      fireEvent.click(bell);
      await vi.advanceTimersByTimeAsync(10);
      expect(bell.getAttribute("aria-expanded")).toBe("true");
      await vi.advanceTimersByTimeAsync(29_000);
      expect(bell.closest("details")?.open).toBe(true);
      await vi.advanceTimersByTimeAsync(1_100);
      expect(bell.closest("details")?.open).toBe(false);
      expect(bell.getAttribute("aria-expanded")).toBe("false");
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not mark seen when nothing is new, and says when there is nothing", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(list({ unseen: 0, items: [] })));
    const post = vi.spyOn(api, "POST");
    renderWithClient(<NotificationBell />);
    fireEvent.click(await screen.findByTitle("Notifications"));
    expect(screen.getByText("Nothing needs you right now.")).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it("caps the count it shows", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(list({ unseen: 12 })));
    renderWithClient(<NotificationBell />);
    expect(within(await screen.findByLabelText("Notifications: 12 new")).getByText("9+")).toBeTruthy();
  });
});

describe("NotificationSettings", () => {
  it("offers a switch for each kind the user can get, and saves turning one off", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(list()));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ morningEmail: false, mutedKinds: ["task"] }));
    renderWithClient(<NotificationSettings permissions={["pipeline:read", "automations.tasks:read", "interviews:read"]} />);
    const tasks = await screen.findByRole("switch", { name: "Your tasks and note reminders (/date) due today or overdue" });
    expect(screen.queryByRole("switch", { name: "Offers waiting for your approval" })).toBeNull(); // cannot approve offers
    expect(tasks).toHaveProperty("checked", true);

    fireEvent.click(tasks);
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(put.mock.calls[0]?.[0]).toBe("/v1/notifications/settings");
    expect(sentBody(put)).toEqual({ morningEmail: false, mutedKinds: ["task"] });
    expect(await screen.findByText("Saved.")).toBeTruthy();
  });

  it("offers the AI limit only to those who may see the company's AI use", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(list()));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ morningEmail: false, mutedKinds: ["ai_limit"] }));
    renderWithClient(<NotificationSettings permissions={["pipeline:read", "aiusage:read"]} />);
    const limit = await screen.findByRole("switch", { name: "The company's AI use near or at this month's limit" });
    fireEvent.click(limit);
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toEqual({ morningEmail: false, mutedKinds: ["ai_limit"] });
    cleanup();

    renderWithClient(<NotificationSettings permissions={["pipeline:read"]} />);
    await screen.findByRole("switch", { name: "New applicants on jobs you own" });
    expect(screen.queryByRole("switch", { name: "The company's AI use near or at this month's limit" })).toBeNull();
  });

  it("offers the monthly stale-records line to those who may read contacts or companies", async () => {
    const name = "Contacts and companies nobody touched for a year (in the morning email on the 1st)";
    vi.spyOn(api, "GET").mockResolvedValue(ok(list()));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ morningEmail: false, mutedKinds: ["stale_records"] }));
    renderWithClient(<NotificationSettings permissions={["companies:read"]} />);
    fireEvent.click(await screen.findByRole("switch", { name }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toEqual({ morningEmail: false, mutedKinds: ["stale_records"] });
    cleanup();

    renderWithClient(<NotificationSettings permissions={["pipeline:read"]} />);
    await screen.findByRole("switch", { name: "New applicants on jobs you own" });
    expect(screen.queryByRole("switch", { name })).toBeNull();
  });

  it("offers notes that tag you to those who may read notes", async () => {
    const name = "Notes that tag you with @, and client meetings and internal interviews you are tagged on";
    vi.spyOn(api, "GET").mockResolvedValue(ok(list()));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ morningEmail: false, mutedKinds: ["mention"] }));
    renderWithClient(<NotificationSettings permissions={["notes:read"]} />);
    fireEvent.click(await screen.findByRole("switch", { name }));
    await waitFor(() => { expect(sentBody(put)).toEqual({ morningEmail: false, mutedKinds: ["mention"] }); });
    cleanup();
    renderWithClient(<NotificationSettings permissions={["pipeline:read"]} />);
    await screen.findByRole("switch", { name: "New applicants on jobs you own" });
    expect(screen.queryByRole("switch", { name })).toBeNull();
  });

  it("turns the morning email on, keeping the kinds turned off", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(list({ mutedKinds: ["applicant"] })));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ morningEmail: true, mutedKinds: ["applicant"] }));
    renderWithClient(<NotificationSettings permissions={["pipeline:read"]} />);
    expect(await screen.findByRole<HTMLInputElement>("switch", { name: "New applicants on jobs you own" })).toHaveProperty("checked", false);
    fireEvent.click(screen.getByRole("switch", { name: /Email me this list at 8:00/ }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toEqual({ morningEmail: true, mutedKinds: ["applicant"] });
  });

  it("says when the settings cannot be loaded, instead of vanishing", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(failure("INTERNAL", "Something went wrong.", undefined, 500));
    renderWithClient(<NotificationSettings permissions={["pipeline:read"]} />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
  });
});
