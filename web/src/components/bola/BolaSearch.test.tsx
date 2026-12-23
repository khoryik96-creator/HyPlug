import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { Bola } from "./Bola";

vi.mock("../dictation/Dictate", () => ({ DictateButton: () => null }));

const at = "2026-12-18T03:30:00Z";
const FOLDER = "fld_01jbz6w0m0k8q9x2r3s4t5v6w7", Q1 = "fld_01jbz6w0m0k8q9x2r3s4t5v6w8";
const boolean = '"data engineer" AND snowflake';
type Act = Record<string, unknown>;
const answer = (id: string, actions: Act[], people: unknown[] = []) => ({ id, subjectType: "chat", subjectId: "me", kind: "question", question: "find data engineers with Snowflake",
  status: "done", answer: "I searched HyPlug for data engineers with Snowflake.", error: null, people, actions, createdAt: at });
const search = (more: Act = {}): Act => ({ kind: "search", label: "", candidateId: "", text: "Data engineers – Snowflake", search: { boolean }, ...more });
const NAMES = ["Dana Lim", "Arif Rahman", "Mei Tan", "Farah Aziz", "Bea Lim", "Aina Yusof", "Cara Tan", "Siti Noor", "Raj Kumar", "Lee Wei", "Tan Hui", "Nur Iman"];
const hit = (name: string, i: number) => ({
  candidate: { id: `cand_${String(i)}`, fullName: name, currentTitle: "Data Engineer", currentCompany: "Synthetic Data Co", tags: [] },
  matchedIn: ["cv"], cvSnippet: "… built pipelines on [[Snowflake]] and dbt for a retail bank …",
});
const folder = (id: string, name: string, mine = true) => ({ id, kind: "candidate", name, ownerId: "usr_1", mine, sharedWith: [], itemCount: 3, version: 1, createdAt: at, updatedAt: at });

let items: unknown[] = [];
let enabled = true;
let folders: unknown[] = [];
let hits: unknown[] = [];
let members: string[] = [];

beforeEach(() => {
  items = []; enabled = true; folders = []; members = [];
  hits = NAMES.map(hit);
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/assistant") return Promise.resolve(ok({ enabled, usedPercent: 10 }));
    if (path === "/v1/assistant/answers") return Promise.resolve(ok({ items: [...items] }));
    if (path === "/v1/folders") return Promise.resolve(ok({ items: folders }));
    return Promise.reject(new Error(`unexpected GET ${path}`));
  }) as never);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** POSTs answered as the API would: the search, a new folder, memberships, items and done. */
function posts() {
  return vi.spyOn(api, "POST").mockImplementation(((path: string, init?: { body?: { name?: string; itemIds?: string[]; said?: string; folderId?: string } }) => {
    if (path === "/v1/candidates/search") return Promise.resolve(ok({ items: hits, nextCursor: null, terms: ["snowflake"] }));
    if (path === "/v1/folders") return Promise.resolve(ok(folder(FOLDER, init?.body?.name ?? "")));
    if (path === "/v1/folders/memberships") return Promise.resolve(ok({ items: members.length ? [{ folderId: Q1, itemIds: members }, { folderId: FOLDER, itemIds: members }] : [] }));
    if (path === "/v1/folders/{folderId}/items") return Promise.resolve(ok(folder(FOLDER, "x")));
    if (path === "/v1/assistant/answers/{answerId}/actions/{index}/done") {
      return Promise.resolve(ok(answer("asa_1", [search({ done: init?.body?.said, folderId: init?.body?.folderId })])));
    }
    return Promise.reject(new Error(`unexpected POST ${path}`));
  }) as never);
}

async function openChat(permissions: Permission[]) {
  renderWithClient(<Bola permissions={permissions} />);
  fireEvent.doubleClick(screen.getByRole("button", { name: "Bola" }));
  return screen.findByRole("dialog", { name: "Bola" });
}

const RECRUITER: Permission[] = ["assistant:use", "candidates:read", "folders:use"];
const ARIF = [{ label: "Candidate 1", candidateId: "cand_arif", name: "Arif Rahman" }];
const folderOffer = async (chat: HTMLElement) => (await within(chat).findByText(/^Add/, { selector: ".bola-action-what" })).closest("li") as HTMLElement;
const callsTo = (post: ReturnType<typeof posts>, path: string) => post.mock.calls.filter((c) => c[0] === path).map((c) => (c[1] as { body?: unknown }).body);

describe("Bola searches and shortlists into a folder", () => {
  it("runs Bola's search as the recruiter and shows the newest 10 of one for no role, with why, Open in search, and no file", async () => {
    items = [answer("asa_1", [search()])];
    const post = posts();
    const chat = await openChat(RECRUITER);
    expect(await within(chat).findByText("Found 12; newest 10:")).toBeTruthy();
    expect(callsTo(post, "/v1/candidates/search")).toEqual([{ limit: 51, skillsMatch: "all", findRole: true, boolean }]);
    const found = within(chat).getByLabelText("Who Bola found");
    expect(within(found).getAllByRole("listitem")).toHaveLength(10);
    expect(within(found).getByRole("link", { name: "Dana Lim" }).getAttribute("href")).toBe("#/candidates/cand_0");
    expect(within(found).queryByText("Nur Iman")).toBeNull();
    expect(within(found).getAllByText("· Data Engineer at Synthetic Data Co")).toHaveLength(10);
    expect(within(found).getAllByText("CV mentions Snowflake")).toHaveLength(10);
    expect(within(found).getByRole("link", { name: "Open in search" }).getAttribute("href"))
      .toBe(`#/candidates?boolean=${encodeURIComponent(boolean).replace(/%20/g, "+")}`);
    expect(within(chat).queryByRole("button", { name: /export|download/i })).toBeNull();
    expect(callsTo(post, "/v1/folders")).toEqual([]);
  });

  it("saves the first 10 to a new folder only on Save, then says so with the folder to open", async () => {
    items = [answer("asa_1", [search()])];
    const post = posts();
    const chat = await openChat(RECRUITER);
    fireEvent.click(await within(chat).findByRole("button", { name: "Save to folder" }));
    const form = within(chat).getByRole("form", { name: "Save to folder" });
    expect(within(form).getByLabelText<HTMLInputElement>("New folder's name").value).toBe("Data engineers – Snowflake");
    expect(within(form).getByLabelText<HTMLSelectElement>("How many").value).toBe("10");
    expect(within(form).getAllByRole("option").map((o) => o.textContent)).toEqual(["Newest 10", "All 12"]);
    expect(callsTo(post, "/v1/folders")).toEqual([]);
    fireEvent.click(within(form).getByRole("button", { name: "Save 10" }));
    expect(await within(chat).findByText(/Saved 10 to Data engineers – Snowflake/)).toBeTruthy();
    expect(callsTo(post, "/v1/folders")).toEqual([{ kind: "candidate", name: "Data engineers – Snowflake" }]);
    expect(callsTo(post, "/v1/folders/{folderId}/items")).toEqual([{ itemIds: NAMES.slice(0, 10).map((_, i) => `cand_${String(i)}`) }]);
    await waitFor(() => { expect(callsTo(post, "/v1/assistant/answers/{answerId}/actions/{index}/done")).toEqual([{ said: "Saved 10 to Data engineers – Snowflake", folderId: FOLDER }]); });
    expect(within(chat).getByRole("link", { name: "Open folder" }).getAttribute("href")).toBe(`#/candidates?folder=${FOLDER}`);
  });

  it("puts them in the folder the recruiter named, all found up to 50, skipping and counting those in it already", async () => {
    hits = Array.from({ length: 60 }, (_, i) => hit(`Person ${String(i)}`, i));
    folders = [folder(FOLDER, "Data team"), folder(Q1, "Q1 Finance", false)];
    members = ["cand_0", "cand_1", "cand_2"];
    items = [answer("asa_1", [search({ text: "Finance controllers", folder: "q1 finance" })])];
    const post = posts();
    const chat = await openChat(RECRUITER);
    expect(await within(chat).findByText("Found more than 50; newest 10:")).toBeTruthy();
    fireEvent.click(within(chat).getByRole("button", { name: "Save to folder" }));
    const form = within(chat).getByRole("form", { name: "Save to folder" });
    const mine = await within(form).findByLabelText("Your folder");
    expect((mine as HTMLSelectElement).value).toBe(Q1);
    expect(within(form).getByRole("option", { name: "Q1 Finance (shared with you)" })).toBeTruthy();
    expect(within(form).getAllByRole("option").filter((o) => o.closest("label")).map((o) => o.textContent)).toEqual(["Newest 10", "Newest 20", "Newest 50"]);
    fireEvent.change(within(form).getByLabelText("How many"), { target: { value: "50" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save 50" }));
    expect(await within(chat).findByText(/Saved 47 to Q1 Finance \(3 already there\)/)).toBeTruthy();
    expect(callsTo(post, "/v1/folders")).toEqual([]);
    expect(callsTo(post, "/v1/folders/{folderId}/items")).toEqual([{ itemIds: Array.from({ length: 47 }, (_, i) => `cand_${String(i + 3)}`) }]);
    expect(post.mock.calls.filter((c) => c[0] === "/v1/folders/{folderId}/items").map((c) => (c[1] as { params?: unknown }).params))
      .toEqual([{ path: { folderId: Q1 } }]);
  });

  it("explains instead of offering when the role cannot use folders", async () => {
    items = [answer("asa_1", [search()])];
    posts();
    const chat = await openChat(["assistant:use", "candidates:read"]);
    expect(await within(chat).findByText("Your role cannot use folders, so these cannot be saved to one.")).toBeTruthy();
    expect(within(chat).queryByRole("button", { name: "Save to folder" })).toBeNull();
  });

  it("adds Arif Rahman to that folder: the one this chat saved to last", async () => {
    folders = [folder(Q1, "Q1 Finance"), folder(FOLDER, "Data engineers – Snowflake")];
    const people = [{ label: "Candidate 1", candidateId: "cand_arif", name: "Arif Rahman" }];
    items = [
      answer("asa_2", [{ kind: "folder", label: "Candidate 1", candidateId: "cand_arif", text: "" }], people),
      answer("asa_1", [search({ done: "Saved 10 to Data engineers – Snowflake", folderId: FOLDER })]),
    ];
    const post = posts();
    const chat = await openChat(RECRUITER);
    const offer = (await within(chat).findByText(/^Add/, { selector: ".bola-action-what" })).closest("li") as HTMLElement;
    await within(offer).findByText("Data engineers – Snowflake", { selector: "strong" });
    expect(within(offer).getByRole("link", { name: "Arif Rahman" })).toBeTruthy();
    fireEvent.click(within(offer).getByRole("button", { name: "Add to folder" }));
    expect(await within(offer).findByText(/Added to Data engineers – Snowflake/)).toBeTruthy();
    expect(callsTo(post, "/v1/folders/{folderId}/items")).toEqual([{ itemIds: ["cand_arif"] }]);
    await waitFor(() => { expect(callsTo(post, "/v1/assistant/answers/{answerId}/actions/{index}/done")).toEqual([{ said: "Added to Data engineers – Snowflake", folderId: FOLDER }]); });
  });

  it("a folder named that they have not: the one this chat saved to last, and says so", async () => {
    folders = [folder(Q1, "Q1 Finance"), folder(FOLDER, "Data engineers – Snowflake")];
    const people = [{ label: "Candidate 1", candidateId: "cand_arif", name: "Arif Rahman" }];
    items = [
      answer("asa_2", [{ kind: "folder", label: "Candidate 1", candidateId: "cand_arif", text: "", folder: "Q2 Tech" }], people),
      answer("asa_1", [search({ done: "Saved 10 to Data engineers – Snowflake", folderId: FOLDER })]),
    ];
    posts();
    const chat = await openChat(RECRUITER);
    const offer = await folderOffer(chat);
    expect(await within(offer).findByText("You have no folder called “Q2 Tech”: this is the one this chat saved to last.")).toBeTruthy();
    expect(within(offer).getByText("Data engineers – Snowflake", { selector: "strong" })).toBeTruthy();
  });

  it("knows the folder named with a hyphen for the en dash its name has", async () => {
    folders = [folder(Q1, "Q1 Finance"), folder(FOLDER, "Data engineers – Snowflake")];
    items = [answer("asa_2", [{ kind: "folder", label: "Candidate 1", candidateId: "cand_arif", text: "", folder: "Data engineers - Snowflake" }], ARIF)];
    const post = posts();
    const chat = await openChat(RECRUITER);
    const offer = await folderOffer(chat);
    await within(offer).findByText("Data engineers – Snowflake", { selector: "strong" });
    fireEvent.click(within(offer).getByRole("button", { name: "Add to folder" }));
    await waitFor(() => { expect(callsTo(post, "/v1/assistant/answers/{answerId}/actions/{index}/done")).toEqual([{ said: "Added to Data engineers – Snowflake", folderId: FOLDER }]); });
  });

  it("with no folder meant, picks none for them: Add to folder waits for their choice", async () => {
    folders = [folder(Q1, "Q1 Finance"), folder(FOLDER, "Data engineers – Snowflake")];
    items = [answer("asa_2", [{ kind: "folder", label: "Candidate 1", candidateId: "cand_arif", text: "", folder: "Q2 Tech" }], ARIF)];
    const post = posts();
    const chat = await openChat(RECRUITER);
    const offer = await folderOffer(chat);
    expect(await within(offer).findByText("You have no folder called “Q2 Tech”: choose one.")).toBeTruthy();
    expect(within(offer).getByLabelText<HTMLSelectElement>("Your folder").value).toBe("");
    expect(within(offer).getByRole<HTMLButtonElement>("button", { name: "Add to folder" }).disabled).toBe(true);
    fireEvent.change(within(offer).getByLabelText("Your folder"), { target: { value: Q1 } });
    fireEvent.click(within(offer).getByRole("button", { name: "Add to folder" }));
    await waitFor(() => { expect(callsTo(post, "/v1/assistant/answers/{answerId}/actions/{index}/done")).toEqual([{ said: "Added to Q1 Finance", folderId: Q1 }]); });
  });

  it("that folder on an older offer is the one saved before it, never one saved later", async () => {
    folders = [folder(Q1, "Q1 Finance"), folder(FOLDER, "Data engineers – Snowflake")];
    items = [
      answer("asa_3", [search({ done: "Saved 10 to Data engineers – Snowflake", folderId: FOLDER })]),
      answer("asa_2", [{ kind: "folder", label: "Candidate 1", candidateId: "cand_arif", text: "" }], ARIF),
      answer("asa_1", [search({ done: "Saved 5 to Q1 Finance", folderId: Q1 })]),
    ];
    posts();
    const chat = await openChat(RECRUITER);
    const offer = await folderOffer(chat);
    expect(await within(offer).findByText("Q1 Finance", { selector: "strong" })).toBeTruthy();
  });

  it("takes their own folder before a colleague's of the same name, and says when one is shared", async () => {
    const SHARED = "fld_01jbz6w0m0k8q9x2r3s4t5v6w9";
    folders = [folder(SHARED, "Q1 Finance", false), folder(Q1, "Q1 Finance")];
    items = [answer("asa_2", [{ kind: "folder", label: "Candidate 1", candidateId: "cand_arif", text: "", folder: "Q1 Finance" }], ARIF)];
    const post = posts();
    const chat = await openChat(RECRUITER);
    const offer = await folderOffer(chat);
    await within(offer).findByText("Q1 Finance", { selector: "strong" });
    expect(within(offer).getByRole("option", { name: "Q1 Finance (shared with you)" })).toBeTruthy();
    expect(within(offer).queryByText(/\(shared with you\)/, { selector: ".bola-action-what" })).toBeNull();
    fireEvent.click(within(offer).getByRole("button", { name: "Add to folder" }));
    await waitFor(() => { expect(callsTo(post, "/v1/assistant/answers/{answerId}/actions/{index}/done")).toEqual([{ said: "Added to Q1 Finance", folderId: Q1 }]); });
  });

  it("without the AI, runs a plain search of the words typed", async () => {
    enabled = false;
    const post = posts();
    const chat = await openChat(RECRUITER);
    const box = within(chat).getByLabelText("Ask Bola");
    fireEvent.change(box, { target: { value: "search data engineers with snowflake" } });
    fireEvent.submit(box.closest("form") as HTMLFormElement);
    expect(await within(chat).findByText("Found 12; newest 10:")).toBeTruthy();
    expect(callsTo(post, "/v1/candidates/search")).toEqual([{ limit: 51, skillsMatch: "all", findRole: true, boolean: "data engineer* snowflake" }]);
    expect(callsTo(post, "/v1/assistant/answers")).toEqual([]);
    expect(within(chat).getByRole("button", { name: "Save to folder" })).toBeTruthy();
  });

  it("without the AI, the same words asked again are searched again", async () => {
    enabled = false;
    const post = posts();
    const chat = await openChat(RECRUITER);
    const box = within(chat).getByLabelText<HTMLTextAreaElement>("Ask Bola");
    for (const times of [1, 2]) {
      fireEvent.change(box, { target: { value: "search data engineer snowflake" } });
      fireEvent.submit(box.closest("form") as HTMLFormElement);
      await waitFor(() => { expect(callsTo(post, "/v1/candidates/search")).toHaveLength(times); });
    }
  });
});
