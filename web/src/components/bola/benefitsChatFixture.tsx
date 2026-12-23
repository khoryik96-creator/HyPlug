// Bola's chat for the tests of a client's benefits given to it: HyPlug with
// five made-up companies, and what a recruiter does with the chat.
import { fireEvent, screen, within } from "@testing-library/react";
import { vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { failure, ok, renderWithClient, testFieldSettings, testMe } from "../../test-utils";
import { listOf } from "../today/todayFixtures";
import type { TodayItem } from "../today/todayModel";
import { Bola } from "./Bola";
import { COMPANIES, CS } from "./benefitsMessagesFixtures";
import { companySearch } from "./benefitsSearchFixture";

export const EDITOR: Permission[] = ["assistant:use", "companies:read", "companies:update", "dictations:create"];
export const READER: Permission[] = ["assistant:use", "companies:read"];
export const idOf = (name: string) => `comp_${String(COMPANIES.indexOf(name))}`;
export const pageOf = (name: string) => `#/companies/${idOf(name)}`;

/** HyPlug, with the five companies, its clock some ms ahead of this computer's; get and post are the searches and questions sent, reads the readings asked for; today: the rows on the recruiter's Today list. */
export function serve({ enabled = true, searchFails = false, clock = 0, today = [] as TodayItem[] } = {}) {
  const search = companySearch(COMPANIES, { [CS]: "Singapore" });
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string, o?: { params?: { path?: { companyId?: string }; query?: object } }) => {
    const id = o?.params?.path?.companyId ?? "";
    if (path === "/v1/assistant") return Promise.resolve(ok({ enabled, usedPercent: 10 }));
    if (path === "/v1/assistant/answers") return Promise.resolve(ok({ items: [] }));
    if (path === "/v1/today") return Promise.resolve(ok(listOf(today)));
    if (path === "/v1/me") return Promise.resolve(ok(testMe([])));
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path === "/v1/companies/{companyId}") return Promise.resolve(ok({ id, name: COMPANIES[Number(id.slice(5))] }));
    if (path === "/v1/companies/{companyId}/benefits/readings/{readingId}") {
      return Promise.resolve(ok({ id: "brd_1", companyId: id, status: "done", source: "text", fileName: null, error: null, items: 5, found: 3,
        createdAt: new Date().toISOString(), grades: [], notPlaced: [], benefits: [], preOffer: [] }));
    }
    if (searchFails) return Promise.resolve(failure("INTERNAL", "HyPlug could not search the companies."));
    return search(path, o);
  }) as never);
  let answers = 0;
  const post = vi.spyOn(api, "POST").mockImplementation((() => {
    answers += 1;
    return Promise.resolve(ok({ id: `ans_${String(answers)}`, status: "done", question: "asked", answer: "Noted.", people: [], actions: [], createdAt: new Date(Date.now() + clock).toISOString() }));
  }) as never);
  const reads = vi.fn<(url: string, init: { body: FormData }) => Promise<Response>>((url) => Promise.resolve(new Response(JSON.stringify(
    { id: "brd_1", companyId: url.split("/")[3], status: "reading", items: 5, found: 0, benefits: [], preOffer: [], grades: [], notPlaced: [] }), { status: 201 })));
  vi.stubGlobal("fetch", reads);
  return {
    get, reads,
    /** The questions Bola was asked. */
    asked: () => (post.mock.calls as unknown as [string, { body: { question: string } }][]).map((c) => c[1].body.question),
    /** The company searches made: the words sent. */
    searches: () => (get.mock.calls as unknown as [string, { params?: { query?: { name?: string; q?: string } } }][])
      .filter(([path]) => path === "/v1/companies" || path === "/v1/companies/named-like").map(([, o]) => o.params?.query?.name ?? o.params?.query?.q ?? ""),
  };
}

export async function openBola(permissions = EDITOR, page = "#/") {
  window.location.hash = page;
  renderWithClient(<Bola permissions={permissions} />);
  fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
  const chat = await screen.findByRole("dialog", { name: "Bola" });
  await within(chat).findByText(/Ready|No AI/);
  return chat;
}
export const box = (chat: HTMLElement) => within(chat).getByLabelText<HTMLTextAreaElement>("Ask Bola");
const send = (chat: HTMLElement) => { fireEvent.click(within(chat).getByRole("button", { name: "Send" })); };
export const paste = (chat: HTMLElement, text: string, words = "") => {
  fireEvent.paste(box(chat), { clipboardData: { getData: () => text, files: [] } });
  if (words) fireEvent.change(box(chat), { target: { value: words } });
  send(chat);
};
export const type = (chat: HTMLElement, words: string) => { fireEvent.change(box(chat), { target: { value: words } }); send(chat); };
export const fileOf = (name: string, text = "made-up") => new File([text], name);
export const drop = (on: HTMLElement, ...files: File[]) => { fireEvent.drop(on, { dataTransfer: { types: ["Files"], files, getData: () => "", dropEffect: "" } }); };
export const card = (chat: HTMLElement) => within(chat).findByRole("group", { name: /Put them into HyPlug\?/ });
export const button = (el: HTMLElement, name: string | RegExp) => within(el).findByRole("button", { name });
/** Long enough for a reading or a question to have been sent, had one been. */
export const pause = () => new Promise((r) => { setTimeout(r, 40); });
/** From here on HyPlug takes a while to answer. */
export const slow = (get: ReturnType<typeof serve>["get"]) => {
  const answer = get.getMockImplementation() as unknown as (...a: unknown[]) => unknown;
  get.mockImplementation((async (...args: unknown[]) => { await pause(); return answer(...args); }) as never);
};
