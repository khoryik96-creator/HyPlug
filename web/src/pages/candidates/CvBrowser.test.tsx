import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { sentBody } from "../../test-utils";
import { arif, dana, hitOf, mei, openCvs, person, serve } from "./cvsTestApi";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  window.location.hash = "";
  Reflect.deleteProperty(HTMLElement.prototype, "clientWidth"); // jsdom's own again
});

const whose = (name: string) => screen.findByRole("region", { name: `Resume of ${name}` });
const inList = (name: string) => within(screen.getByRole("list", { name: "Candidates" })).getByRole("button", { name: new RegExp(`^${name}`) });
const place = () => screen.getByRole("navigation", { name: "Go through the CVs" }).querySelector("[role=status]")?.textContent;
const type = (text: string) => { fireEvent.change(screen.getByLabelText("Search candidates"), { target: { value: text } }); };

describe("the CVs beside the list of candidates", () => {
  it("opens the first one's CV, with their pay, notice and status, and a link to their profile", async () => {
    serve();
    openCvs();
    const cv = await whose("Dana Lim");
    expect(await within(cv).findByText("the CV of cand_1")).toBeTruthy();
    expect(within(cv).getByText("Looking out")).toBeTruthy();
    expect(within(cv).getByText("Accountant at Maju Foods Bhd")).toBeTruthy();
    const about = within(cv).getByRole("complementary", { name: "About Dana Lim" });
    for (const said of ["Earns nowRM 6,200", "WantsRM 7,800", "+26% on current", "Can start1 month", "Lives inShah AlamLocal"]) expect(about.textContent).toContain(said);
    expect(within(cv).getByRole("link", { name: "Profile" }).getAttribute("href")).toBe("#/candidates/cand_1");
    expect(place()).toBe("1 of 3");
    expect(inList("Dana Lim").getAttribute("aria-current")).toBe("true");
    expect(inList("Dana Lim").textContent).toBe("Dana Lim1 monthAccountant, Maju Foods BhdRM 7.8k");
    expect(screen.queryByRole("table"), "no table beside it").toBeNull();
  });

  it("goes on with Next, Previous, the arrow keys and a press on a name, and ticks the CVs read", async () => {
    serve({ docs: { cand_3: [] } });
    openCvs();
    await screen.findByText("the CV of cand_1");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("the CV of cand_2")).toBeTruthy();
    expect(place()).toBe("2 of 3");
    expect(inList("Dana Lim").textContent).toContain("CV read");
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    expect(await screen.findByText(/No CV/)).toBeTruthy(); // Mei has none
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Next" }).disabled, "the last one").toBe(true);
    fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    await whose("Arif Rahman");
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    await whose("Dana Lim");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Previous" }).disabled).toBe(true);
    fireEvent.click(inList("Mei Tan"));
    await whose("Mei Tan");
    fireEvent.keyDown(inList("Mei Tan"), { key: "ArrowUp" });
    await whose("Arif Rahman");
  });

  it("leaves the arrow keys to what is typed, to selecting text and to what used them", async () => {
    serve();
    openCvs();
    await screen.findByText("the CV of cand_1");
    fireEvent.keyDown(screen.getByLabelText("Search candidates"), { key: "ArrowRight" });
    fireEvent.keyDown(screen.getByLabelText("Note"), { key: "ArrowRight" });
    fireEvent.keyDown(document.body, { key: "ArrowRight", shiftKey: true });
    const used = new KeyboardEvent("keydown", { key: "ArrowRight", cancelable: true });
    used.preventDefault();
    window.dispatchEvent(used);
    expect(place()).toBe("1 of 3");
  });

  it("looks for what is typed in the CVs too, marks it there and on their profile, and starts at the first found", async () => {
    const { searches } = serve({ found: () => ({ items: [hitOf(arif, { matchedIn: ["cv"], cvSnippet: "closed the books in [[SAP]] FICO" }), hitOf(dana, { matchedIn: ["profile"] })], terms: ["sap", "node js"] }) });
    openCvs();
    await screen.findByText("the CV of cand_1");
    fireEvent.click(inList("Mei Tan"));
    type("SAP node js");
    const cv = await whose("Arif Rahman");
    expect(searches().at(-1)).toEqual({ limit: 25, skillsMatch: "all", q: "SAP node js", qInCvs: true, includeSalary: true });
    expect(await within(cv).findByText('sap OR "node js"', { selector: "pre mark" })).toBeTruthy();
    expect(within(cv).getByRole("link", { name: "Profile" }).getAttribute("href")).toBe(`#/candidates/cand_2?hl=${encodeURIComponent('sap OR "node js"')}`);
    expect(inList("Arif Rahman").textContent).toContain("In their CV: …closed the books in SAP FICO");
    expect(inList("Dana Lim").textContent).toContain("in their profile");
    expect(place()).toBe("1 of 2");
    fireEvent.click(within(cv).getByRole("button", { name: "Stop marking" }));
    expect(await within(cv).findByText("the CV of cand_2")).toBeTruthy();
  });

  it("goes on into the next page of those found", async () => {
    const cara = person("cand_4", "Cara Tan");
    const { reads } = serve({ get: (path, { query }) => (path === "/v1/candidates" ? { items: query?.["cursor"] ? [cara] : [dana, arif, mei], nextCursor: query?.["cursor"] ? null : "more" } : undefined) });
    openCvs();
    await screen.findByText("the CV of cand_1");
    expect(place(), "more to come").toBe("1 of 3+");
    fireEvent.click(inList("Mei Tan"));
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    await whose("Cara Tan");
    expect(place()).toBe("4 of 4");
    expect(reads.mock.calls.filter((c) => c[0] === "/v1/candidates")).toHaveLength(2);
  });

  it("offers the next page again when loading it failed", async () => {
    let calls = 0;
    const { reads } = serve({ get: (path, { query }) => (path === "/v1/candidates" ? { items: query?.["cursor"] ? [person("cand_4", "Cara Tan")] : [dana, arif, mei], nextCursor: query?.["cursor"] ? null : "more" } : undefined) });
    const answers = reads.getMockImplementation();
    reads.mockImplementation(((path: string, init?: { params?: { query?: Record<string, unknown> } }) => {
      if (path === "/v1/candidates" && init?.params?.query?.["cursor"] && calls++ === 0) return Promise.reject(new TypeError("Failed to fetch"));
      return (answers as unknown as (path: string, init?: object) => unknown)(path, init);
    }) as never);
    openCvs();
    await screen.findByText("the CV of cand_1");
    fireEvent.click(inList("Mei Tan"));
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    await waitFor(() => { expect(calls).toBe(1); });
    const again = await screen.findByRole<HTMLButtonElement>("button", { name: "Load more" });
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    await whose("Cara Tan");
  });

  it("starts at the first one found by a new search, also when the next page of the one before was asked for", async () => {
    serve({ get: (path) => (path === "/v1/candidates" ? { items: [dana, arif, mei], nextCursor: "more" } : undefined), found: () => ({ items: [hitOf(arif), hitOf(mei), hitOf(dana)] }) });
    openCvs();
    await screen.findByText("the CV of cand_1");
    fireEvent.click(inList("Mei Tan"));
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    type("accountant");
    await whose("Arif Rahman");
    await waitFor(() => { expect(place()).toBe("1 of 3"); });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Next" }).disabled).toBe(false);
  });

  it("follows the one open in its own list, with another Candidates page kept behind it", async () => {
    serve();
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 366 });
    openCvs();
    await waitFor(() => { inList("Dana Lim"); });
    openCvs();
    const front = await waitFor(() => {
      const cvs = document.querySelectorAll<HTMLElement>(".cvs")[1];
      if (!cvs?.querySelector("li")) throw new Error("not there yet");
      return cvs;
    });
    const list = within(front).getByRole("list", { name: "Candidates" });
    const into = vi.spyOn(HTMLElement.prototype, "focus");
    fireEvent.click(within(list).getByRole("button", { name: /^Arif Rahman/ }));
    fireEvent.click(await within(front).findByRole("button", { name: "Back to results" }));
    const row = into.mock.contexts.at(-1) as HTMLElement | undefined;
    expect(row?.textContent).toContain("Arif Rahman");
    expect(front.contains(row ?? null), "in the page shown, not the one behind").toBe(true);
  });

  it("keeps pay from those who may not see it", async () => {
    serve();
    openCvs();
    await screen.findByText("the CV of cand_1");
    fireEvent.click(inList("Arif Rahman"));
    const about = within(await whose("Arif Rahman")).getByRole("complementary");
    expect(about.textContent).toContain("Earns nowRestricted");
    expect(about.textContent).not.toContain("RM");
    expect(inList("Arif Rahman").textContent).toBe("Arif Rahman1 monthAccountant, Maju Foods Bhd");
  });

  it("chooses people by their circle, and does things with them in the place of Previous and Next", async () => {
    serve();
    openCvs({ canFormat: true });
    await screen.findByText("the CV of cand_1");
    const pick = (name: string) => screen.getByRole("button", { name: `Choose ${name}` });
    fireEvent.click(pick("Arif Rahman"));
    expect(pick("Arif Rahman").getAttribute("aria-pressed")).toBe("true");
    const bar = screen.getByRole("group", { name: "What to do with those chosen" });
    expect(bar.textContent).toContain("1 chosen");
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    expect(await whose("Dana Lim"), "choosing opens nobody").toBeTruthy();
    fireEvent.click(within(bar).getByRole("button", { name: "Select all 3" }));
    expect(bar.textContent).toContain("3 chosen");
    for (const does of ["Email each", "Add to job", "To a folder", "Format CVs"]) expect(within(bar).getByRole("button", { name: does })).toBeTruthy();
    fireEvent.click(within(bar).getByRole("button", { name: "Choose nobody" }));
    expect(screen.getByRole("button", { name: "Next" })).toBeTruthy();
    fireEvent.click(pick("Mei Tan"));
    fireEvent.click(screen.getByRole("button", { name: "Email each" }));
    expect((await screen.findByRole("region", { name: "Email each separately" })).textContent).toContain("Mei Tan");
  });

  it("has no circles to press for who may do nothing with those chosen", async () => {
    serve();
    openCvs({ canEmail: false, canAddToJob: false, canFolders: false });
    await screen.findByText("the CV of cand_1");
    expect(screen.queryByRole("button", { name: /^Choose/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add to job" })).toBeNull();
  });

  it("puts the one read on an open job", async () => {
    const { writes } = serve();
    openCvs();
    const cv = await whose("Dana Lim");
    fireEvent.click(within(cv).getByRole("button", { name: "Add to job" }));
    fireEvent.click(await screen.findByRole("button", { name: /Finance Manager/ }));
    await waitFor(() => { expect(writes).toHaveBeenCalledWith("/v1/jobs/{jobId}/applications", { params: { path: { jobId: "job_1" } }, body: { candidateId: "cand_1" } }); });
    expect((await within(cv).findByText(/Added to/)).textContent).toBe("✓ Added to Finance Manager");
  });

  it("has their numbers and the pages of a call under Call, for who may change them", async () => {
    serve();
    openCvs();
    const cv = await whose("Dana Lim");
    fireEvent.click(within(cv).getByText("Call"));
    const hrefs = [...cv.querySelectorAll(".menu-list a")].map((a) => [a.textContent, a.getAttribute("href")]);
    expect(hrefs).toEqual([["Ring +60 12-345 6789", "tel:+60123456789"], ["Screening call", "#/candidates/cand_1/screening"], ["Update call", "#/candidates/cand_1/update-call"],
      ["Internal interview", "#/candidates/cand_1/internal-interview"], ["Reference check", "#/candidates/cand_1/reference-check"]]);
    cleanup();
    serve({ people: [arif] });
    openCvs({ permissions: ["candidates:read", "documents:read"] });
    expect(within(await whose("Arif Rahman")).queryByText("Call"), "no number and nothing to write down").toBeNull();
  });

  it("on a phone the list and the CV take turns", async () => {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 366 });
    serve();
    openCvs();
    await waitFor(() => { inList("Dana Lim"); });
    expect(screen.queryByRole("region", { name: /^Resume of/ }), "the list first").toBeNull();
    expect(inList("Dana Lim").textContent, "not read yet").not.toContain("CV read");
    fireEvent.click(inList("Arif Rahman"));
    const cv = await whose("Arif Rahman");
    expect(document.querySelector(".cvs")?.className).toBe("cvs turns reading");
    expect(within(cv).getByRole("button", { name: "Next" })).toBeTruthy();
    fireEvent.click(within(cv).getByRole("button", { name: "Back to results" }));
    expect(screen.queryByRole("region", { name: /^Resume of/ })).toBeNull();
    expect(document.activeElement, "back on the one read").toBe(inList("Arif Rahman"));
  });

  it("on a phone a CV opens with its top clear of the bars kept over the page", async () => {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 366 });
    const bar = document.body.appendChild(document.createElement("header"));
    bar.className = "topbar";
    Object.defineProperty(bar, "offsetHeight", { value: 95 });
    const into = vi.fn();
    Element.prototype.scrollIntoView = into;
    serve();
    openCvs();
    await waitFor(() => { inList("Dana Lim"); });
    const top = vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ top: 109 } as DOMRect);
    fireEvent.click(inList("Dana Lim"));
    expect(into, "all of it seen already").not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Back to results" }));
    top.mockReturnValue({ top: 10 } as DOMRect); // scrolled a little: under the bars, not above the window
    fireEvent.click(inList("Arif Rahman"));
    expect(into).toHaveBeenCalledTimes(1);
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    bar.remove();
  });

  it("keeps a note typed for someone while others are read, says so, and saves it on them", async () => {
    const { writes } = serve({ found: () => ({ items: [hitOf(mei)] }) });
    openCvs();
    await screen.findByText("the CV of cand_1");
    const box = () => screen.getByLabelText<HTMLTextAreaElement>("Note");
    fireEvent.change(box(), { target: { value: "Free on Tuesday" } });
    fireEvent.click(inList("Arif Rahman"));
    await whose("Arif Rahman");
    expect(inList("Dana Lim").textContent).toContain("note not saved");
    const shown = screen.getAllByLabelText<HTMLTextAreaElement>("Note").filter((b) => !b.closest("[hidden]"));
    expect(shown.map((b) => b.value), "Arif's own box is empty").toEqual([""]);
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    expect(await screen.findByRole("table")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "CVs" }));
    type("Mei");
    const lost = await screen.findByText(/^Not saved yet, for/);
    expect(lost.textContent, "no longer in the list: with their name").toBe("Not saved yet, for Dana Lim:");
    const kept = within(lost.parentElement as HTMLElement);
    expect(kept.getByLabelText<HTMLTextAreaElement>("Note").value).toBe("Free on Tuesday");
    fireEvent.click(kept.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(writes.mock.calls.some((c) => (c[0] as string) === "/v1/notes")).toBe(true); });
    expect(sentBody(writes, writes.mock.calls.findIndex((c) => (c[0] as string) === "/v1/notes"))).toMatchObject({ subjectId: "cand_1", body: "Free on Tuesday" });
  });

  it("says when nobody is found, and offers the search by meaning", async () => {
    serve({ found: () => ({ items: [] }), get: (path) => (path === "/v1/meaning/status" ? { available: true } : undefined) });
    openCvs();
    await screen.findByText("the CV of cand_1");
    type("payroll wizard");
    expect(await screen.findByText("No CV to show: nobody is in the list.")).toBeTruthy();
    expect(screen.getByText(/No candidates match/)).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Search “payroll wizard” by meaning" })).toBeTruthy();
    expect(place()).toBe("Nobody");
  });
});
