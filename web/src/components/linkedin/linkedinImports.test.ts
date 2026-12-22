import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import type { LinkedInImportAsk } from "../../companion";
import { failure, ok } from "../../test-utils";
import { resetCvImports } from "../outlook/outlookCvImports";
import { answerLinkedInImport, checkLinkedIn, linkedinSource } from "./linkedinImports";

afterEach(() => { vi.restoreAllMocks(); resetCvImports(); });

const PDF = "%PDF-1.4 an invented LinkedIn profile";
const profile = "https://www.linkedin.com/in/ana-lim-example";
const ask = (linkedinUrl = profile + "/"): LinkedInImportAsk => ({
  step: "import", what: "cv", from: "linkedin", linkedinUrl, file: { name: "LinkedIn - Ana Lim.pdf", type: "application/pdf", data: btoa(PDF) },
});
const fast = { total: 30, every: 10 };
const sources = [{ key: "jobstreet", label: "JobStreet" }, { key: "linkedin", label: "LinkedIn", hidden: true }, { key: "direct", label: "Direct" }];

/** HyPlug as the API answers: who is signed in, who has the profile, the sources, and the import read in turns. */
type Has = { inHyplug: boolean; candidateId: string | null; candidateName: string | null };
const nobody: Has = { inHyplug: false, candidateId: null, candidateName: null };

function serve(permissions: string[], { has = nobody, statuses = [{ status: "reading" }] as Record<string, string>[] } = {}) {
  let turn = 0;
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/me") return Promise.resolve(ok({ user: { id: "usr_aina" }, permissions }));
    if (path === "/v1/cv-imports/linkedin-check") return Promise.resolve(ok(has));
    if (path === "/v1/settings/fields") return Promise.resolve(ok({ lists: [{ name: "candidate_source", options: sources }], mandatory: [] }));
    const s = statuses[Math.min(turn++, statuses.length - 1)] ?? { status: "reading" };
    return Promise.resolve(ok({ id: "cvi_1", items: [{ id: "cvf_1", fileName: "LinkedIn - Ana Lim.pdf", status: s.status,
      candidateId: s.candidateId ?? null, candidateName: s.candidateName ?? null, error: s.error ?? null, updatedAt: "2026-12-08T10:00:00Z" }] }));
  }) as never);
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "cvi_1" }));
  const sent = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ id: "cvf_1", fileName: "LinkedIn - Ana Lim.pdf", status: "reading", candidateId: null, candidateName: null, error: null }), { status: 201 }));
  return { get, post, sent };
}

describe("Add to HyPlug on a LinkedIn profile", () => {
  it("imports LinkedIn's PDF with the profile's link and the Source LinkedIn, answered once read with the candidate", async () => {
    const { post, sent } = serve(["intake:create", "candidates:read"], { statuses: [{ status: "reading" }, { status: "created", candidateId: "cand_1", candidateName: "Ana Lim" }] });
    expect(await answerLinkedInImport(new QueryClient(), ask(), fast))
      .toEqual({ status: "created", candidateId: "cand_1", candidateName: "Ana Lim", url: `${window.location.origin}/#/candidates/cand_1` });
    expect(post).toHaveBeenCalledWith("/v1/cv-imports", { body: { source: "linkedin" } });
    const body = sent.mock.calls[0]?.[1]?.body as FormData;
    expect(body.get("linkedinUrl")).toBe(profile);
    expect([(body.get("file") as File).name, await (body.get("file") as File).text()]).toEqual(["LinkedIn - Ana Lim.pdf", PDF]);
  });

  it("says who is already in HyPlug with the profile, without importing it again", async () => {
    const { get, post } = serve(["intake:create", "candidates:read"], { has: { inHyplug: true, candidateId: "cand_7", candidateName: "Ana Lim" } });
    const already = { status: "duplicate", candidateId: "cand_7", candidateName: "Ana Lim", url: `${window.location.origin}/#/candidates/cand_7` };
    expect(await checkLinkedIn({ step: "importCheck", from: "linkedin", linkedinUrl: profile })).toEqual(already);
    expect(get).toHaveBeenCalledWith("/v1/cv-imports/linkedin-check", { params: { query: { linkedinUrl: profile } } });
    expect(await answerLinkedInImport(new QueryClient(), ask(), fast)).toEqual(already);
    expect(post).not.toHaveBeenCalled();
  });

  it("checks across the whole company before LinkedIn's PDF is saved: a colleague's candidate the user may not see, without who", async () => {
    const { post } = serve(["intake:create"], { has: { inHyplug: true, candidateId: null, candidateName: null } });
    const colleagues = { status: "duplicate", url: `${window.location.origin}/#/candidates`,
      why: "Already in HyPlug: a colleague's candidate has this LinkedIn profile (ask who owns them)." };
    expect(await checkLinkedIn({ step: "importCheck", from: "linkedin", linkedinUrl: profile })).toEqual(colleagues);
    expect(await answerLinkedInImport(new QueryClient(), ask(), fast)).toEqual(colleagues);
    expect(post).not.toHaveBeenCalled();
  });

  it("passes on the server's duplicate (a colleague's candidate this user may not see), with its reason", async () => {
    const why = "Already in HyPlug: a colleague's candidate has this LinkedIn profile (ask who owns them). Skipped.";
    serve(["intake:create"], { statuses: [{ status: "duplicate", error: why }] });
    expect(await answerLinkedInImport(new QueryClient(), ask(), fast))
      .toEqual({ status: "duplicate", candidateId: undefined, candidateName: undefined, url: `${window.location.origin}/#/candidates`, why });
  });

  it("is refused to a role that cannot import, before LinkedIn's PDF is saved", async () => {
    const { post } = serve(["candidates:read"]);
    expect(await checkLinkedIn({ step: "importCheck", from: "linkedin", linkedinUrl: profile })).toEqual({ error: "Your role can't import CVs. An admin can allow it in Settings › Roles & access (Import CVs)." });
    expect(await answerLinkedInImport(new QueryClient(), ask(), fast)).toEqual({ error: "Your role can't import CVs. An admin can allow it in Settings › Roles & access (Import CVs)." });
    expect(post).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    serve(["intake:create"]);
    expect(await checkLinkedIn({ step: "importCheck", from: "linkedin", linkedinUrl: profile })).toEqual({ ready: true });
  });

  it.each([
    ["is refused for the role (no settings:read)", () => Promise.resolve(failure("FORBIDDEN", "You do not have permission to do this.", { permission: "settings:read" }, 403))],
    ["fails", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("still imports the profile's PDF, as LinkedIn, when the read of the company's sources %s", async (_why, answer) => {
    const { get, post } = serve(["intake:create", "candidates:read"], { statuses: [{ status: "created", candidateId: "cand_1", candidateName: "Dana Lim" }] });
    const usual = get.getMockImplementation() as unknown as (path: string) => Promise<unknown>;
    get.mockImplementation(((path: string) => (path === "/v1/settings/fields" ? answer() : usual(path))) as never);
    expect(await answerLinkedInImport(new QueryClient(), ask(), fast)).toMatchObject({ status: "created", candidateName: "Dana Lim" });
    expect(post).toHaveBeenCalledWith("/v1/cv-imports", { body: { source: "linkedin" } });
  });

  it("refuses an address that is not a person's profile, and a file that is not one", async () => {
    serve(["intake:create"]);
    expect(await checkLinkedIn({ step: "importCheck", from: "linkedin", linkedinUrl: "https://www.linkedin.com/company/maju" })).toEqual({ error: "This is not a person's LinkedIn profile." });
    expect(await answerLinkedInImport(new QueryClient(), { ...ask(), file: { ...ask().file, data: "%%%" } }, fast)).toMatchObject({ error: expect.stringMatching(/could not be read/) as string });
  });

  it("gets the Source LinkedIn: its own key, hidden or not, or a source the company named so", () => {
    expect(linkedinSource(sources)).toBe("linkedin");
    expect(linkedinSource([{ key: "direct", label: "Direct" }, { key: "li", label: "Linked In" }])).toBe("li");
  });
});
