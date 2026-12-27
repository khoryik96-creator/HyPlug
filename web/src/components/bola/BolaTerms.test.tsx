// A client's terms of business given to Bola (1.270.0): pasted, typed or
// dropped, read by the AI, reviewed in the company's Terms of business form.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient, testFieldSettings } from "../../test-utils";
import { box, button, card, drop, EDITOR, fileOf, openBola, paste, pause, READER, type } from "./benefitsChatFixture";
import { clearTerms, termsOfferedAt } from "./bolaFill";
import { Bola } from "./Bola";
import { AGREEMENT, SHORT_TERMS } from "./termsFixtures";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));

const N = { id: "comp_nw1", name: "Northwind Trading Sdn Bhd" }, PAGE = `#/companies/${N.id}`, HIS = `Read into ${N.name}`;
const terms = (over: object = {}) => ({
  id: "trd_1", companyId: N.id, status: "done", source: "text", fileName: null, error: null, createdAt: new Date().toISOString(),
  tiers: [{ salaryFrom: null, salaryBelow: "60000", feePercent: "18", guaranteeDays: 90, paymentTermsDays: 30, remarks: null }, { salaryFrom: "60000", salaryBelow: null, feePercent: "20", guaranteeDays: 90, paymentTermsDays: 30, remarks: null }],
  salaryCurrency: "MYR", signedOn: "2026-01-12", notes: "One free replacement.", checkThese: ["25% is in the document but in no rate"], ...over,
});
function serve({ enabled = true, read = terms(), companies = [N] } = {}) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/assistant") return Promise.resolve(ok({ enabled, usedPercent: 10 }));
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path === "/v1/companies/{companyId}") return Promise.resolve(ok(N));
    if (path === "/v1/companies") return Promise.resolve(ok({ items: companies, total: companies.length }));
    if (path === "/v1/companies/{companyId}/terms/readings/{readingId}") return Promise.resolve(ok(read));
    if (path === "/v1/companies/{companyId}/benefits/readings/{readingId}") return Promise.resolve(ok({ ...terms(), items: 5, found: 0, grades: [], benefits: [], preOffer: [], notPlaced: [], checkThese: [] }));
    return Promise.resolve(ok({ items: [] }));
  }) as never);
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "ans_1", status: "done", question: "asked", answer: "Noted.", people: [], actions: [], createdAt: new Date().toISOString() }));
  const fetch = vi.fn<(url: string, init: { body: FormData }) => Promise<Response>>((url) =>
    Promise.resolve(new Response(JSON.stringify(url.endsWith("/readings") ? terms({ status: "reading", tiers: [] }) : {}), { status: 201 })));
  vi.stubGlobal("fetch", fetch);
  return { fetch, urls: () => fetch.mock.calls.map(([u]) => u), asked: () => (post.mock.calls as unknown as [string, { body: { question: string } }][]).map((c) => c[1].body.question) };
}

beforeEach(() => { localStorage.clear(); window.location.hash = ""; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); clearTerms(N.id); window.location.hash = ""; });

describe("a client's terms of business given to Bola", () => {
  it("pasted: asks, reads them only after yes, lists what it found and what to check, and hands them to the form", async () => {
    const { fetch, urls } = serve();
    const chat = await openBola(EDITOR, PAGE);
    fireEvent.paste(box(chat), { clipboardData: { getData: () => AGREEMENT, files: [] } });
    expect(within(chat).getByText("looks like terms of business: type the company, or just press Send")).toBeTruthy();
    fireEvent.click(within(chat).getByRole("button", { name: "Send" }));
    const ask = await card(chat);
    expect(ask.textContent).toContain("These look like a client's terms of business. Put them into HyPlug?");
    const yes = await button(ask, HIS);
    await pause();
    expect(fetch, "nothing read before yes").not.toHaveBeenCalled();
    fireEvent.click(yes);
    expect(await within(chat).findByText(`Found 2 rates for ${N.name}`)).toBeTruthy();
    expect(urls()).toEqual([`/v1/companies/${N.id}/terms/readings`]);
    expect(fetch.mock.calls[0]?.[1].body.get("text")).toBe(AGREEMENT);
    expect(within(chat).getByText("Below RM 60,000: 18%, 3 months guarantee, 30 days to pay")).toBeTruthy();
    expect(within(chat).getByText("One free replacement.")).toBeTruthy();
    expect(within(within(chat).getByRole("region", { name: "Check these" })).getByText("25% is in the document but in no rate")).toBeTruthy();
    expect(termsOfferedAt(N.id)).toBe(0);
    window.location.hash = "#/jobs";
    fireEvent.click(within(chat).getByRole("button", { name: "Review and save" }));
    expect(termsOfferedAt(N.id), "handed to the Terms form, saved there").toBeGreaterThan(0);
    expect(window.location.hash).toBe(PAGE);
  });

  it("typed in one message, for the company it names, and yes typed", async () => {
    const { fetch } = serve();
    const chat = await openBola(EDITOR);
    type(chat, "Northwind terms: 18% fee, 3 months guarantee, 30 days payment");
    expect(await button(await card(chat), HIS)).toHaveProperty("disabled", false);
    type(chat, "yes");
    await within(chat).findByText(`Found 2 rates for ${N.name}`);
    expect(fetch.mock.calls[0]?.[1].body.get("text")).toBe("Northwind terms: 18% fee, 3 months guarantee, 30 days payment");
  });

  it("dropped as a file: read, and kept with the client's terms documents when asked", async () => {
    const { fetch, urls } = serve();
    const chat = await openBola(EDITOR, PAGE);
    drop(chat, fileOf("Northwind TOB signed.pdf"));
    fireEvent.click(await button(await card(chat), HIS));
    fireEvent.click(await within(chat).findByRole("button", { name: "Also keep the file" }));
    expect(await within(chat).findByText(`Kept with ${N.name}'s terms documents.`)).toBeTruthy();
    expect(urls()).toEqual([`/v1/companies/${N.id}/terms/readings`, `/v1/companies/${N.id}/documents`]);
    expect(fetch.mock.calls[1]?.[1].body.get("section")).toBe("terms");
  });

  it("a file whose name does not tell: what it is is chosen, or said, before anything is read", async () => {
    const { urls } = serve();
    const chat = await openBola(EDITOR, PAGE);
    drop(chat, fileOf("scan0001.pdf"));
    const ask = await card(chat);
    expect(await button(ask, "Choose what they are first")).toHaveProperty("disabled", true);
    type(chat, "yes");
    expect(await within(ask).findByText("Say what they are first: benefits, or terms of business.")).toBeTruthy();
    type(chat, "terms of business");
    await waitFor(() => { expect(within(ask).getByRole("radio", { name: "Terms of business" }).getAttribute("aria-checked")).toBe("true"); });
    expect(within(ask).queryByText(/Say what they are first/)).toBeNull();
    fireEvent.click(await button(ask, HIS));
    await waitFor(() => { expect(urls()).toEqual([`/v1/companies/${N.id}/terms/readings`]); });
  });

  it("taken for the wrong one of the two: said on the card, and read as the other", async () => {
    const { urls } = serve();
    const chat = await openBola(EDITOR, PAGE);
    paste(chat, SHORT_TERMS);
    const ask = await card(chat);
    fireEvent.click(await button(ask, "No, these are its benefits"));
    expect(ask.textContent).toContain("These look like a client's benefits.");
    fireEvent.click(await button(ask, HIS));
    await waitFor(() => { expect(urls()).toEqual([`/v1/companies/${N.id}/benefits/readings`]); });
  });

  it("\"yes, the terms\" reads them at once, as what was said", async () => {
    const { urls } = serve();
    const chat = await openBola(EDITOR, PAGE);
    drop(chat, fileOf("scan0001.pdf"));
    await button(await card(chat), "Choose what they are first");
    type(chat, "yes, the terms");
    await waitFor(() => { expect(urls()).toEqual([`/v1/companies/${N.id}/terms/readings`]); });
    paste(chat, SHORT_TERMS);
    await button(await card(chat), HIS);
    type(chat, "ok benefits");
    await waitFor(() => { expect(urls()).toHaveLength(2); });
    expect(urls()[1]).toBe(`/v1/companies/${N.id}/benefits/readings`);
  });

  it("the company said for a file whose name does not tell stays, once what it is is chosen", async () => {
    const other = { id: "comp_ct1", name: "Contoh Logistik Berhad" };
    const { urls } = serve({ companies: [N, other] });
    const chat = await openBola(EDITOR, PAGE);
    drop(chat, fileOf("scan0001.pdf"));
    const ask = await card(chat);
    await button(ask, "Choose what they are first");
    type(chat, "yes for Contoh Logistik");
    expect(await within(ask).findByText("Say what they are first: benefits, or terms of business.")).toBeTruthy();
    fireEvent.click(within(ask).getByRole("radio", { name: "Terms of business" }));
    fireEvent.click(await button(ask, `Read into ${other.name}`));
    await waitFor(() => { expect(urls(), "never into the client of the page").toEqual([`/v1/companies/${other.id}/terms/readings`]); });
  });

  it.each(["GHL Payment Services", "Credit Guarantee Corporation Malaysia", "Invoice Cloud Sdn Bhd"])("a client called %s is found by its own name", async (name) => {
    const own = { id: "comp_own", name };
    const { urls } = serve({ companies: [own] });
    vi.mocked(api.GET).mockImplementation(((path: string, init?: { params: { query?: { q?: string; name?: string } } }) => {
      const q = (init?.params.query?.q ?? init?.params.query?.name ?? "").toLowerCase();
      if (path === "/v1/companies" || path === "/v1/companies/named-like") return Promise.resolve(ok({ items: q && name.toLowerCase().includes(q) ? [own] : [], total: 1 }));
      return Promise.resolve(ok(path === "/v1/assistant" ? { enabled: true, usedPercent: 1 } : { items: [] }));
    }) as never);
    const chat = await openBola(EDITOR, "#/jobs");
    for (const file of [`${name} benefits.pdf`, `${name} terms of business.pdf`]) drop(chat, fileOf(file));
    await waitFor(() => { expect(within(chat).getAllByRole("button", { name: `Read into ${name}` })).toHaveLength(2); });
    paste(chat, SHORT_TERMS);
    await waitFor(() => { expect(within(chat).getAllByRole("group", { name: /Put them into HyPlug\?/ })).toHaveLength(3); });
    await pause();
    type(chat, `yes for ${name}`);
    await waitFor(() => { expect(urls()).toEqual([`/v1/companies/${own.id}/terms/readings`]); });
  });

  it("a paper that looks like something else can still be its terms", async () => {
    const { urls } = serve();
    const chat = await openBola(EDITOR, PAGE);
    drop(chat, fileOf("Offer to Northwind.pdf"));
    fireEvent.click(await within(chat).findByRole("button", { name: "It is its terms of business" }));
    fireEvent.click(await button(await card(chat), HIS));
    await waitFor(() => { expect(urls()).toEqual([`/v1/companies/${N.id}/terms/readings`]); });
  });

  it("a question about terms stays a question", async () => {
    const { fetch, asked } = serve();
    const chat = await openBola(EDITOR, PAGE);
    paste(chat, SHORT_TERMS, "is this fee normal?");
    await waitFor(() => { expect(asked()).toEqual([`is this fee normal?\n\n${SHORT_TERMS}`]); });
    expect(within(chat).queryByRole("group", { name: /Put them into HyPlug/ })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("nothing found, a failed reading, no AI and a role that may not: each says so", async () => {
    const says = async (over: Parameters<typeof serve>[0], permissions: Permission[], text: RegExp) => {
      const { fetch } = serve(over);
      const chat = await openBola(permissions, PAGE);
      drop(chat, fileOf("Northwind TOB.pdf"));
      if (permissions === EDITOR && over?.enabled !== false) fireEvent.click(await button(await card(chat), HIS));
      expect(await within(chat).findByText(text)).toBeTruthy();
      expect(within(chat).queryByRole("button", { name: "Review and save" })).toBeNull();
      cleanup();
      return fetch;
    };
    await says({ read: terms({ tiers: [], signedOn: null, notes: null, checkThese: [] }) }, EDITOR, /Found no terms of business for Northwind/);
    await says({ read: terms({ status: "failed", error: "the file has no text in it" }) }, EDITOR, /Bola could not read these terms of business/);
    expect(await says({ enabled: false }, EDITOR, /The AI is off, so Bola cannot read terms of business/)).not.toHaveBeenCalled();
    expect(await says({}, READER, /Your role can't change a client's terms of business, so nothing was read/)).not.toHaveBeenCalled();
  });

  it("on a phone, Review and save folds the chat, which covers the form there", async () => {
    serve();
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("max-width: 520px"), addEventListener: () => undefined, removeEventListener: () => undefined }));
    const chat = await openBola(EDITOR, PAGE);
    drop(chat, fileOf("Northwind TOB.pdf"));
    fireEvent.click(await button(await card(chat), HIS));
    fireEvent.click(await within(chat).findByRole("button", { name: "Review and save" }));
    expect(await within(chat).findByRole("button", { name: "Open the chat" })).toBeTruthy();
  });

  it("dropped on the ball: opens the chat with the card", async () => {
    serve();
    window.location.hash = PAGE;
    renderWithClient(<Bola permissions={EDITOR} />);
    drop(screen.getByRole("button", { name: "Bola" }), fileOf("Terms of business.docx"));
    expect((await card(await screen.findByRole("dialog", { name: "Bola" }))).textContent).toContain("terms of business");
  });
});
