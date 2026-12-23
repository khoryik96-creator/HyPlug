// A client's benefits pasted into Bola's chat or dropped on it as a file (1.249.0): read by the AI, reviewed in the Benefits form.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient, testFieldSettings } from "../../test-utils";
import { Bola } from "./Bola";
import { READING_PATIENCE_MS } from "./BolaBenefits";
import { clearFill } from "./bolaFill";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));

const EDITOR: Permission[] = ["assistant:use", "companies:read", "companies:update"];
const NORTHWIND = { id: "comp_nw1", name: "Northwind Trading Sdn Bhd" };
const PASTED = "Annual leave: 18 days\nMedical: RM 2,000 a year, family included\nDental covered\nCompany laptop and free parking";
const reading = (over: object = {}) => ({
  id: "brd_1", companyId: NORTHWIND.id, status: "done", source: "text", fileName: null, error: null, items: 5, found: 3,
  createdAt: new Date().toISOString(), grades: [], notPlaced: ["Company laptop", "Free parking"],
  benefits: [{ key: "annual_leave", value: "18 days" }, { key: "dental_optical", value: "Covered" }],
  preOffer: [{ key: "reference_check", applies: true }], ...over,
});

function serve({ enabled = true, companies = [NORTHWIND], read = reading() }: { enabled?: boolean; companies?: object[]; read?: object } = {}) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/assistant") return Promise.resolve(ok({ enabled, usedPercent: 10 }));
    if (path === "/v1/assistant/answers") return Promise.resolve(ok({ items: [] }));
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path === "/v1/companies/named-like") return Promise.resolve(ok({ items: [] }));
    if (path === "/v1/companies/{companyId}") return Promise.resolve(ok(NORTHWIND));
    if (path === "/v1/companies") return Promise.resolve(ok({ items: companies, total: companies.length }));
    if (path === "/v1/companies/{companyId}/benefits/readings/{readingId}") return Promise.resolve(ok(read));
    return Promise.reject(new Error(`unexpected GET ${path}`));
  }) as never);
}
/** The server's answer to POST …/benefits/readings (and to keeping the file), with what was sent. */
function posting() {
  const fetch = vi.fn<(url: string, init: { body: FormData }) => Promise<Response>>((url) =>
    Promise.resolve(new Response(JSON.stringify(url.endsWith("/readings") ? reading({ status: "reading", found: 0 }) : {}), { status: 201 })));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

async function openChat() {
  fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
  const chat = await screen.findByRole("dialog", { name: "Bola" });
  await within(chat).findByText(/Ready/);
  return chat;
}
const paste = (box: HTMLElement, text: string) => fireEvent.paste(box, { clipboardData: { getData: () => text } });
/** 1.256.0: Bola asks first, whatever the words; yes is the card's one button. */
const yes = async (chat: HTMLElement) => { fireEvent.click(await within(chat).findByRole("button", { name: "Read into Northwind Trading Sdn Bhd" })); };

beforeEach(() => { localStorage.removeItem("hyplug.bola.spot"); localStorage.removeItem("hyplug.bola.side"); window.location.hash = ""; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); clearFill(NORTHWIND.id); window.location.hash = ""; });

describe("a client's benefits given to Bola", () => {
  it("holds pasted benefits beside the box, reads them for the company open, and offers Review and save", async () => {
    serve();
    const fetch = posting();
    window.location.hash = `#/companies/${NORTHWIND.id}`;
    renderWithClient(<Bola permissions={EDITOR} />);
    const chat = await openChat();
    const box = within(chat).getByLabelText("Ask Bola");
    paste(box, PASTED);
    expect((box as HTMLTextAreaElement).value, "not typed into the box").toBe("");
    expect(within(chat).getByText(`Pasted: ${String(PASTED.length)} characters`)).toBeTruthy();
    fireEvent.change(box, { target: { value: "fill these benefits" } });
    fireEvent.click(within(chat).getByRole("button", { name: "Send" }));
    await yes(chat);

    await waitFor(() => { expect(fetch).toHaveBeenCalledTimes(1); });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(`/v1/companies/${NORTHWIND.id}/benefits/readings`);
    expect(init?.body.get("text")).toBe(PASTED);
    expect(await within(chat).findByText("Found 3 of 5 items for Northwind Trading Sdn Bhd")).toBeTruthy();
    expect(within(chat).getByText("Annual leave · Dental & optical · Reference check")).toBeTruthy();
    expect(within(chat).getByText("Company laptop")).toBeTruthy();
    expect(within(chat).queryByRole("button", { name: "Also keep the file" }), "nothing was dropped").toBeNull();
    window.location.hash = "#/jobs";
    fireEvent.click(within(chat).getByRole("button", { name: "Review and save" }));
    expect(window.location.hash).toBe(`#/companies/${NORTHWIND.id}`);
  });

  it("lists what Bola's own check of its reading found beside Not placed, so nothing is lost quietly (1.254.2)", async () => {
    const check = "RM 2,000 in \u201cMedical: RM 2,000 a year, family included\u201d";
    serve({ read: reading({ checkThese: [check] }) });
    posting();
    window.location.hash = `#/companies/${NORTHWIND.id}`;
    renderWithClient(<Bola permissions={EDITOR} />);
    const chat = await openChat();
    const box = within(chat).getByLabelText("Ask Bola");
    paste(box, PASTED);
    fireEvent.change(box, { target: { value: "fill these benefits" } });
    fireEvent.click(within(chat).getByRole("button", { name: "Send" }));
    await yes(chat);
    const checks = await within(chat).findByRole("region", { name: "Check these" });
    expect(within(checks).getByText(check)).toBeTruthy();
    expect(checks.textContent).toContain("compare them with the form before you save");
    expect(within(within(chat).getByRole("region", { name: "Not placed" })).getByText("Free parking")).toBeTruthy();
  });

  it("asks one plain question when the paste comes without words", async () => {
    serve();
    const fetch = posting();
    window.location.hash = `#/companies/${NORTHWIND.id}`;
    renderWithClient(<Bola permissions={EDITOR} />);
    const chat = await openChat();
    paste(within(chat).getByLabelText("Ask Bola"), PASTED);
    fireEvent.click(within(chat).getByRole("button", { name: "Send" }));
    expect(await within(chat).findByRole("group", { name: "These look like a client's benefits. Put them into HyPlug?" })).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    await yes(chat);
    await waitFor(() => { expect(fetch).toHaveBeenCalledTimes(1); });
  });

  it("sends a job description with its benefits and a question to Bola as the question it is", async () => {
    serve({ companies: [] });
    const fetch = posting();
    const asked = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "ans_1" }));
    window.location.hash = "#/jobs/jo_1";
    renderWithClient(<Bola permissions={EDITOR} />);
    const chat = await openChat();
    const box = within(chat).getByLabelText("Ask Bola");
    paste(box, `Data analyst, Kuala Lumpur\nWhat you will do: build reports\n${PASTED}`);
    fireEvent.change(box, { target: { value: "find candidates for this job" } });
    fireEvent.click(within(chat).getByRole("button", { name: "Send" }));
    await waitFor(() => { expect(asked).toHaveBeenCalled(); });
    const body = (asked.mock.calls[0] as unknown as [string, { body: { question: string } }])[1].body;
    expect(body.question.startsWith("find candidates for this job\n\nData analyst")).toBe(true);
    expect(fetch, "nothing read as benefits").not.toHaveBeenCalled();
    expect(within(chat).queryByText(/No client named/)).toBeNull();
  });

  it("asks Bola about the paste when the recruiter says No, just chat, on a client's page or away from one", async () => {
    serve({ companies: [] });
    const fetch = posting();
    const asked = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "ans_1" }));
    window.location.hash = `#/companies/${NORTHWIND.id}`;
    renderWithClient(<Bola permissions={EDITOR} />);
    const chat = await openChat();
    const box = within(chat).getByLabelText("Ask Bola");
    paste(box, PASTED);
    fireEvent.click(within(chat).getByRole("button", { name: "Send" }));
    fireEvent.click(await within(chat).findByRole("button", { name: "No, just chat" }));
    await waitFor(() => { expect(asked).toHaveBeenCalledTimes(1); });
    expect((asked.mock.calls[0] as unknown as [string, { body: { question: string } }])[1].body.question).toBe(PASTED);
    expect(within(chat).queryByRole("group", { name: /Put them into HyPlug/ })).toBeNull();

    window.location.hash = "#/candidates";
    paste(box, PASTED);
    fireEvent.click(within(chat).getByRole("button", { name: "Send" }));
    expect(await within(chat).findByLabelText("Which company?"), "no company to pick for them").toBeTruthy();
    fireEvent.click(within(chat).getByRole("button", { name: "No, just chat" }));
    await waitFor(() => { expect(asked).toHaveBeenCalledTimes(2); });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reads for a client named in the words, away from its page", async () => {
    serve();
    const fetch = posting();
    window.location.hash = "#/candidates";
    renderWithClient(<Bola permissions={EDITOR} />);
    const chat = await openChat();
    const box = within(chat).getByLabelText("Ask Bola");
    paste(box, PASTED);
    fireEvent.change(box, { target: { value: "fill Northwind's benefits with this" } });
    fireEvent.click(within(chat).getByRole("button", { name: "Send" }));
    await yes(chat);
    await waitFor(() => { expect(fetch).toHaveBeenCalledTimes(1); });
    const asked = vi.mocked(api.GET).mock.calls as unknown as [string, unknown][];
    expect(asked.find(([path]) => path === "/v1/companies")?.[1]).toEqual({ params: { query: { q: "northwind", limit: 8 } } });
  });

  it("reads a file dropped on a company's page once told to, and offers to keep it", async () => {
    serve({ read: reading({ source: "file", fileName: "benefits.pdf" }) });
    const fetch = posting();
    window.location.hash = `#/companies/${NORTHWIND.id}`;
    renderWithClient(<Bola permissions={EDITOR} />);
    const ball = screen.getByRole("button", { name: "Bola" });
    const file = new File(["%PDF-1.4 made-up"], "benefits.pdf", { type: "application/pdf" });
    const files = { types: ["Files"], files: [file], getData: () => "", dropEffect: "" };
    expect(fireEvent.dragOver(ball, { dataTransfer: files }), "taken").toBe(false);
    fireEvent.drop(ball, { dataTransfer: files });
    const chat = await screen.findByRole("dialog", { name: "Bola" });
    await yes(chat);
    await waitFor(() => { expect(fetch).toHaveBeenCalledTimes(1); });
    expect(fetch.mock.calls[0]?.[1].body.get("file")).toBeInstanceOf(File);
    expect(within(chat).getByText("Dropped: benefits.pdf")).toBeTruthy();
    fireEvent.click(await within(chat).findByRole("button", { name: "Also keep the file" }));
    await waitFor(() => { expect(fetch).toHaveBeenCalledTimes(2); });
    expect(fetch.mock.calls[1]?.[0]).toBe(`/v1/companies/${NORTHWIND.id}/documents`);
    expect(fetch.mock.calls[1]?.[1].body.get("section")).toBe("benefits");
    expect(await within(chat).findByText("Kept with Northwind Trading Sdn Bhd's benefits documents.")).toBeTruthy();
  });

  it("reads a dropped file once: closing Bola and opening it again, even on another company, reads nothing again", async () => {
    serve({ read: reading({ source: "file", fileName: "benefits.pdf" }) });
    const fetch = posting();
    window.location.hash = `#/companies/${NORTHWIND.id}`;
    renderWithClient(<Bola permissions={EDITOR} />);
    const file = new File(["%PDF-1.4 made-up"], "benefits.pdf", { type: "application/pdf" });
    fireEvent.drop(screen.getByRole("button", { name: "Bola" }), { dataTransfer: { types: ["Files"], files: [file], getData: () => "", dropEffect: "" } });
    let chat = await screen.findByRole("dialog", { name: "Bola" });
    await yes(chat);
    await waitFor(() => { expect(fetch).toHaveBeenCalledTimes(1); });
    fireEvent.click(within(chat).getByRole("button", { name: "Back to a ball" }));
    window.location.hash = "#/companies/comp_other";
    chat = await openChat();
    await new Promise((r) => setTimeout(r, 50));
    expect(fetch, "not read again").toHaveBeenCalledTimes(1);
    expect(within(chat).queryByText("Dropped: benefits.pdf")).toBeNull();
  });

  // 1.253.15: the company's AI key refused: said plainly, with a link to where it is fixed.
  it("says a refused AI key stopped the reading, linking Settings > AI provider", async () => {
    serve({ read: reading({ status: "failed", found: 0, error: "your company's AI key was refused (an owner or admin can fix it in Settings > AI provider)" }) });
    posting();
    window.location.hash = `#/companies/${NORTHWIND.id}`;
    renderWithClient(<Bola permissions={EDITOR} />);
    const chat = await openChat();
    const box = within(chat).getByLabelText("Ask Bola");
    paste(box, PASTED);
    fireEvent.change(box, { target: { value: "fill these benefits" } });
    fireEvent.click(within(chat).getByRole("button", { name: "Send" }));
    await yes(chat);
    const said = await within(chat).findByText(/Bola could not read these benefits/);
    expect(said.textContent).toBe("Bola could not read these benefits: your company's AI key was refused (an owner or admin can fix it in Settings > AI provider)");
    expect(within(said).getByRole("link", { name: "Settings > AI provider" }).getAttribute("href")).toBe("#/ai-provider");
  });

  it("stops asking about a reading that never finishes, and says so", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      serve({ read: reading({ status: "reading", found: 0 }) });
      posting();
      window.location.hash = `#/companies/${NORTHWIND.id}`;
      renderWithClient(<Bola permissions={EDITOR} />);
      const chat = await openChat();
      const box = within(chat).getByLabelText("Ask Bola");
      paste(box, PASTED);
      fireEvent.change(box, { target: { value: "fill these benefits" } });
      fireEvent.click(within(chat).getByRole("button", { name: "Send" }));
      await yes(chat);
      const polls = () => vi.mocked(api.GET).mock.calls.filter((c) => (c[0] as string).endsWith("/readings/{readingId}")).length;
      await waitFor(() => { expect(polls()).toBeGreaterThan(0); });
      await act(async () => { await vi.advanceTimersByTimeAsync(READING_PATIENCE_MS + 1000); });
      expect(await within(chat).findByText(/has stopped waiting/)).toBeTruthy();
      const asked = polls();
      await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
      expect(polls(), "no more asking").toBe(asked);
    } finally { vi.useRealTimers(); }
  });

  it("reads nothing without permission to edit companies, and says why", async () => {
    serve();
    const fetch = posting();
    window.location.hash = `#/companies/${NORTHWIND.id}`;
    renderWithClient(<Bola permissions={["assistant:use", "companies:read"]} />);
    const chat = await openChat();
    const box = within(chat).getByLabelText("Ask Bola");
    paste(box, PASTED);
    fireEvent.change(box, { target: { value: "fill these benefits" } });
    fireEvent.click(within(chat).getByRole("button", { name: "Send" }));
    expect(await within(chat).findByText("Your role can't change a client's benefits, so nothing was read.")).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("says plainly when the AI is off, and sends nothing", async () => {
    serve({ enabled: false });
    const fetch = posting();
    window.location.hash = `#/companies/${NORTHWIND.id}`;
    renderWithClient(<Bola permissions={EDITOR} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    const chat = await screen.findByRole("dialog", { name: "Bola" });
    await within(chat).findByText(/No AI/);
    const box = within(chat).getByLabelText("Ask Bola");
    paste(box, PASTED);
    fireEvent.change(box, { target: { value: "fill these benefits" } });
    fireEvent.click(within(chat).getByRole("button", { name: "Send" }));
    expect(await within(chat).findByText(/The AI is off, so Bola cannot read benefits/)).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("says why a paste that is not benefits cannot be asked with the AI off, and keeps it", async () => {
    serve({ enabled: false });
    const fetch = posting();
    window.location.hash = `#/companies/${NORTHWIND.id}`;
    renderWithClient(<Bola permissions={EDITOR} />);
    fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
    const chat = await screen.findByRole("dialog", { name: "Bola" });
    await within(chat).findByText(/No AI/);
    const box = within(chat).getByLabelText("Ask Bola");
    paste(box, "Minutes of the Monday meeting\nWe talked about the new office\nAnd the team lunch next week, nothing else");
    fireEvent.change(box, { target: { value: "summarise this" } });
    fireEvent.click(within(chat).getByRole("button", { name: "Send" }));
    expect(await within(chat).findByText(/The AI is off, so Bola cannot answer about the pasted text/)).toBeTruthy();
    expect(within(chat).getByText(/Pasted: \d+ characters/)).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });
});
