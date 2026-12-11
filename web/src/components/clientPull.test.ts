import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import * as companion from "../companion";
import { pullClients } from "./clientPull";
import * as search from "./linkedin/linkedinJobSearch";

afterEach(() => { vi.restoreAllMocks(); });

describe("pulling followed companies' LinkedIn jobs", () => {
  it("keeps a company whose jobs were read as pulled when only keeping the time fails (review of 1.170.1)", async () => {
    vi.spyOn(companion, "companionCall").mockResolvedValue({ company_id: "1234567" });
    vi.spyOn(search, "walkJobSearch").mockResolvedValue(undefined);
    vi.spyOn(api, "POST").mockRejectedValue(new Error("The server could not be reached."));
    const walk = { operation: "op", pages: 2, stopped: false, found: () => 0, onJobs: vi.fn(), onProgress: vi.fn() };
    const out = await pullClients({
      companies: [{ id: "comp_1", name: "Maju Foods Bhd", linkedinUrl: "https://www.linkedin.com/company/maju-foods/" }],
      follows: new Map(), pages: 2, walk, onJobs: vi.fn(), onStep: vi.fn(),
    });
    expect(out).toEqual({ done: ["Maju Foods Bhd"], failed: [], stopped: false, unrecorded: ["Maju Foods Bhd"] });
  });
});
