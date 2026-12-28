// The names that may be said on a call, from the record it is about.
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { failure, ok, testCandidate, testMe } from "../../test-utils";
import { callNames, MAX_LETTERS, MAX_NAMES, namesOf } from "./callNames";

const US = ["Farah Aziz", "Agensi Pekerjaan Bintang Sdn Bhd"];
const ALL: Permission[] = ["candidates:read", "contacts:read", "companies:read", "jobs:read", "pipeline:read"];
const application = (candidateName: string, companyName: string, stage: string, over: Record<string, unknown> = {}) =>
  ({ candidateName, companyName, stage, jobStatus: "open", stageChangedAt: "2026-12-01T00:00:00Z", ...over });

/** The app's cache with the person signed in, and a server that answers these paths (a job's own by its id), any other with a refusal. */
function app(permissions: Permission[], answers: Record<string, unknown> = {}) {
  const client = new QueryClient();
  const me = testMe(permissions);
  client.setQueryData(["me"], { ...me, user: { ...me.user, name: US[0] }, tenant: { ...me.tenant, name: US[1] } });
  const asked: string[] = [];
  vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { path?: Record<string, string>; query?: Record<string, unknown> } }) => {
    const { path: ids = {}, query = {} } = init?.params ?? {};
    const at = [path, ids.jobId ?? query.status].filter(Boolean).join(" ");
    asked.push(at);
    return Promise.resolve(at in answers ? ok(answers[at]) : failure("FORBIDDEN", "Your role may not see this.", undefined, 403));
  }) as never);
  return { client, asked };
}

beforeEach(() => { vi.useFakeTimers({ now: new Date("2026-12-28T04:00:00Z") }); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("the names of a call", () => {
  it("are tidied, each once, a long one cut at a word, the first ones when there are too many", () => {
    expect(namesOf(["  Dana \t Lim ", null, "", undefined, "Dana Lim", "Contoh Logistik"])).toEqual(["Dana Lim", "Contoh Logistik"]);
    const long = `${"Universiti Contoh ".repeat(5)}Kampus`; // the server takes no longer one
    expect(namesOf([long])).toEqual(["Universiti Contoh Universiti Contoh Universiti Contoh Universiti Contoh"]);
    expect(namesOf(["a".repeat(MAX_LETTERS), "b".repeat(MAX_LETTERS + 1)]), "one long word is no name").toEqual(["a".repeat(MAX_LETTERS)]);
    const many = Array.from({ length: MAX_NAMES + 5 }, (_, i) => `Dana ${String(i)}`);
    expect(namesOf(many)).toEqual(many.slice(0, MAX_NAMES));
  });

  it("with a candidate: theirs, who calls, where they worked, the clients of their jobs, where they studied and live", async () => {
    const work = (company: string | null) => ({ title: null, company, startDate: null, endDate: null, current: false, description: null });
    const candidate = testCandidate({ id: "cand_1", fullName: "Nurul Ain binti Hassan", currentCompany: "Contoh Logistik Sdn Bhd", location: "Petaling Jaya",
      experience: [work("Contoh Logistik Sdn Bhd"), work(null), work("Maju Foods Bhd")],
      education: [{ qualification: "Degree", institution: "Universiti Contoh", endYear: 2016 }] });
    const { client, asked } = app(ALL, { "/v1/candidates/{candidateId}/applications": { items: [
      application("Nurul Ain", "Pelangi Retail", "rejected"), application("Nurul Ain", "Northwind Trading Sdn Bhd", "screening"),
      application("Nurul Ain", "Bluewater Logistics", "interview"),
    ] } });
    client.setQueryData(["candidate", "cand_1"], candidate);
    const names = ["Nurul Ain binti Hassan", ...US, "Contoh Logistik Sdn Bhd", "Maju Foods Bhd",
      "Bluewater Logistics", "Northwind Trading Sdn Bhd", "Pelangi Retail", "Universiti Contoh", "Petaling Jaya"];
    expect(await callNames(client, { type: "candidate", id: "cand_1" })).toEqual(names);
    client.setQueryData(["candidate", "cand_1"], { ...candidate, currentCompany: "Cahaya Pharma" }); // changed during the call
    expect(await callNames(client, { type: "candidate", id: "cand_1" })).toContain("Cahaya Pharma");
    expect(asked, "asked for once a call, and never the profile: a look at it counts as one at the salary").toEqual(["/v1/candidates/{candidateId}/applications"]);
  });

  it("with a client: theirs, who calls, the candidates on its latest jobs, the furthest along first, and its people", async () => {
    const jobs = [1, 2, 3, 4, 5, 6].map((n) => ({ id: `jo_${String(n)}`, createdAt: `2026-12-0${String(n)}T00:00:00Z` }));
    const answers = {
      "/v1/contacts/{contactId}": { fullName: "Marcus Goh", companyId: "com_1", companyName: "Northwind Trading Sdn Bhd" },
      "/v1/companies/{companyId}": { id: "com_1", name: "Northwind Trading Sdn Bhd" },
      "/v1/contacts": { items: [{ fullName: "Priya Kumar" }, { fullName: "Marcus Goh" }] },
      "/v1/jobs open": { items: jobs.slice(0, 5) }, "/v1/jobs on_hold": { items: jobs.slice(5) },
      "/v1/jobs/{jobId}/applications jo_6": { items: [application("Dana Lim", "Northwind", "applied"), application("Ravi Kumar", "Northwind", "withdrawn")] },
      "/v1/jobs/{jobId}/applications jo_5": { items: [application("Siti Aisyah", "Northwind", "offer")] },
      "/v1/jobs/{jobId}/applications jo_4": { items: [] }, "/v1/jobs/{jobId}/applications jo_3": { items: [] }, "/v1/jobs/{jobId}/applications jo_2": { items: [] },
    };
    const { client, asked } = app(ALL, answers);
    const said = ["Northwind Trading Sdn Bhd", ...US, "Siti Aisyah", "Dana Lim"];
    expect(await callNames(client, { type: "contact", id: "con_1" })).toEqual(["Marcus Goh", ...said, "Priya Kumar"]);
    expect(asked, "its five latest jobs").not.toContain("/v1/jobs/{jobId}/applications jo_1");
    const before = asked.length;
    expect(await callNames(client, { type: "company", id: "com_1" })).toEqual([...said, "Priya Kumar", "Marcus Goh"]);
    expect(asked.slice(before), "the rest as read before").toEqual(["/v1/companies/{companyId}"]);
  });

  it("in a note on a job: its client, who calls, the candidates on it, those going on first", async () => {
    const { client } = app(ALL, {
      "/v1/jobs/{jobId}/applications jo_1": { items: [application("Ravi Kumar", "Northwind", "rejected"), application("Dana Lim", "Northwind", "interview")] },
      "/v1/contacts": { items: [{ fullName: "Marcus Goh" }] },
    });
    client.setQueryData(["job", "jo_1"], { id: "jo_1", companyId: "com_1", companyName: "Northwind Trading Sdn Bhd" });
    expect(await callNames(client, { type: "job", id: "jo_1" })).toEqual(["Northwind Trading Sdn Bhd", ...US, "Dana Lim", "Ravi Kumar", "Marcus Goh"]);
  });

  it("are those the person may see, and what cannot be read is left out", async () => {
    const some = app(["candidates:read"]);
    expect(await callNames(some.client, { type: "candidate", id: "cand_1", name: "Dana Lim" }), "beside a list, its name").toEqual(["Dana Lim", ...US]);
    expect(await callNames(some.client, { type: "contact", id: "con_1", name: "Marcus Goh" })).toEqual(["Marcus Goh", ...US]);
    expect(await callNames(some.client, { type: "company", id: "com_1" })).toEqual(US);
    expect(await callNames(some.client, { type: "job", id: "jo_1" })).toEqual(US);
    expect(some.asked, "never asked for what they may not see").toEqual([]);
    const broken = app(ALL);
    expect(await callNames(broken.client, { type: "contact", id: "con_1", name: "Marcus Goh" })).toEqual(["Marcus Goh", ...US]);
    expect(await callNames(new QueryClient(), { type: "candidate", id: "cand_1" }), "not even who they are").toEqual([]);
  });
});
