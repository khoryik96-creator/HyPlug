import { describe, expect, it } from "vitest";

import type { Schemas } from "../api/client";
import { latestJob } from "./cvSuggestions";

type Profile = Schemas["ParsedProfile"];
type Job = Profile["experience"][number];

const job = (title: string, startDate: string | null, endDate: string | null, current = false): Job =>
  ({ title: { value: title, quote: title }, company: null, dates: null, startDate, endDate, current });
const profile = (experience: Job[], selectedEmployerIndex?: number): Profile =>
  ({ experience, selectedEmployerIndex }) as unknown as Profile;

describe("the job a candidate has now", () => {
  it("is the latest by its dates on an oldest-first CV, never the oldest", () => {
    const p = profile([job("Clerk", "2012", "2015"), job("Executive", "2016-01", "2020-12"), job("Bookkeeper", "2021-01", "2025-06")]);
    expect(latestJob(p)?.title?.value).toBe("Bookkeeper");
  });

  it("is the employer picked, else the one marked current, else the first listed", () => {
    const jobs = [job("Clerk", "2012", "2015"), job("Manager", "2019", null, true)];
    expect(latestJob(profile(jobs, 0))?.title?.value).toBe("Clerk");
    expect(latestJob(profile(jobs))?.title?.value).toBe("Manager");
    expect(latestJob(profile([job("Tutor", null, null), job("Lecturer", null, null)]))?.title?.value).toBe("Tutor");
    expect(latestJob(profile([]))).toBeUndefined();
  });
});
