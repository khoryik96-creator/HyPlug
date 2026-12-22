import { readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";

import { api, ApiError } from "./api/client";
import { clearToken, setToken } from "./auth";
import { companionFailure, isProblem, pageRoute, reportCompanionFailure, reportProblem, resetProblemReports, watchForProblems } from "./problems";
import { ok, sentBody } from "./test-utils";

let post: MockInstance<typeof api.POST>;

beforeEach(() => {
  resetProblemReports();
  setToken("header.payload.signature");
  window.location.hash = "#/candidates/cand_01jbz6w0m0k8q9x2r3s4t5v6w7?hl=SAP";
  post = vi.spyOn(api, "POST").mockResolvedValue(ok({ recorded: true }));
});

afterEach(() => {
  clearToken();
  window.location.hash = "";
  vi.restoreAllMocks();
});

describe("problems people hit", () => {
  it("sends an error with the page, never its record or query", () => {
    reportProblem("page_error", new TypeError("Cannot read properties of null (reading 'name')"));
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0]?.[0]).toBe("/v1/problems");
    expect(sentBody(post)).toMatchObject({
      kind: "page_error", message: "TypeError: Cannot read properties of null (reading 'name')",
      route: "#/candidates/:id", version: __APP_VERSION__,
    });
  });

  it("sends where in the code, from the frame that failed, whatever the browser", () => {
    const chrome = new TypeError("Cannot read properties of null (reading 'stageId')");
    chrome.stack = "TypeError: Cannot read properties of null (reading 'stageId')\n    at moveCard (https://hyplug.example/assets/JobDetail-x.js:88:1450)\n    at onDrop (https://hyplug.example/assets/JobDetail-x.js:90:12)";
    reportProblem("page_error", chrome);
    expect(sentBody(post, 0)).toMatchObject({ where: "at moveCard (https://hyplug.example/assets/JobDetail-x.js:88:1450)\nat onDrop (https://hyplug.example/assets/JobDetail-x.js:90:12)" });
    // Firefox and Safari start with the frame that failed, not the message.
    const firefox = new TypeError("can't access property \"stageId\", card is null");
    firefox.stack = "moveCard@https://hyplug.example/assets/JobDetail-x.js:88:1450\nonDrop@https://hyplug.example/assets/JobDetail-x.js:90:12\n";
    reportProblem("page_error", firefox);
    expect(sentBody(post, 1)).toMatchObject({ where: "moveCard@https://hyplug.example/assets/JobDetail-x.js:88:1450\nonDrop@https://hyplug.example/assets/JobDetail-x.js:90:12" });
  });

  it("sends the same problem once a minute, and at most 20 from a page load", () => {
    for (let i = 0; i < 5; i++) reportProblem("page_error", new Error("Maximum update depth exceeded"));
    expect(post).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 30; i++) reportProblem("page_error", new Error(`Problem ${String(i)}`));
    expect(post).toHaveBeenCalledTimes(20);
  });

  it("sends nothing when nobody is signed in", () => {
    clearToken();
    reportProblem("page_error", new Error("x"));
    expect(post).not.toHaveBeenCalled();
  });

  it("leaves out answers from the server, dropped connections, updates and stops", () => {
    expect(isProblem(new ApiError({ error: { code: "INTERNAL", message: "Something went wrong", requestId: "req_1" } }))).toBe(false);
    expect(isProblem(new TypeError("Failed to fetch"))).toBe(false);
    expect(isProblem(new TypeError("Failed to fetch dynamically imported module: https://hyplug.example/assets/Jobs-1a2b.js"))).toBe(false);
    expect(isProblem(new DOMException("The user aborted a request.", "AbortError"))).toBe(false);
    expect(isProblem(new Error("ResizeObserver loop completed with undelivered notifications."))).toBe(false);
    expect(isProblem("Script error.")).toBe(false);
    expect(isProblem(undefined)).toBe(false);
    expect(isProblem(new RangeError("Invalid time value"))).toBe(true);
  });

  it("sends errors and promises nothing handled on the page", () => {
    const stop = watchForProblems(window);
    window.dispatchEvent(new ErrorEvent("error", { error: new Error("Boom on the page"), message: "Boom on the page" }));
    const rejection = new Event("unhandledrejection") as PromiseRejectionEvent;
    Object.defineProperty(rejection, "reason", { value: new Error("Nobody caught this") });
    window.dispatchEvent(rejection);
    expect(sentBody(post, 0)).toMatchObject({ kind: "page_error", message: "Boom on the page" });
    expect(sentBody(post, 1)).toMatchObject({ kind: "promise_rejection", message: "Nobody caught this" });
    stop();
    window.dispatchEvent(new ErrorEvent("error", { message: "After stopping" }));
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("sends a failed companion read as its action and version only", () => {
    reportCompanionFailure("readProfile", "The LinkedIn profile could not be read.", "1.20.1");
    expect(sentBody(post)).toEqual({
      kind: "companion", companion: { action: "readProfile", version: "1.20.1", failure: "not_read" },
      route: "#/candidates/:id", version: __APP_VERSION__,
    });
    reportCompanionFailure("readProfile", "LinkedIn needs you to sign in or pass a check.", "1.20.1");
    reportCompanionFailure("readProfile", "The companion is busy with another read. Wait for it, or stop it.", "1.20.1");
    reportCompanionFailure("cancel", "The LinkedIn companion did not answer. Check the LinkedIn tab, then try again.", "1.20.1"); // the read it stops is told already
    expect(post).toHaveBeenCalledTimes(1);
    expect(companionFailure("LinkedIn did not finish loading. Check again.")).toBe("not_loaded");
    // The companion's own words for a page LinkedIn changed (Find HR, Job leads).
    const worker = readFileSync("../extension/linkedin-companion/worker.js", "utf8"); // tests run in web/
    const changed = /"(The page loaded, but LinkedIn has changed [^"]+)"/.exec(worker)?.[1] ?? "";
    expect(companionFailure(changed)).toBe("not_read");
    expect(companionFailure("The companion stopped. Try again.")).toBe("stopped");
    expect(companionFailure("The LinkedIn companion did not answer. Check the LinkedIn tab, then try again.")).toBe("no_answer");
  });

  it("names the page without records", () => {
    expect(pageRoute("#/jobs/jo_01jbz6w0m0k8q9x2r3s4t5v6w7/pipeline?x=1")).toBe("#/jobs/:id/pipeline");
    expect(pageRoute("")).toBe("#/");
    expect(pageRoute("#/settings/lists")).toBe("#/settings/lists");
  });
});
