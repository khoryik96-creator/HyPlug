// The companion's asks this page answers for the whole app: the quick "can
// you take a file?", a WhatsApp chat's file, and a LinkedIn profile from the
// side panel (its check first, then its PDF); anything else is left alone.
import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok } from "../test-utils";
import { answerCompanionFiles } from "./companionImports";
import { resetCvImports } from "./outlook/outlookCvImports";

afterEach(() => { vi.restoreAllMocks(); resetCvImports(); });

let asked = 0;
/** The companion asking through its bridge; the page's answer (none in 200 ms: undefined). */
function ask(question: unknown): Promise<unknown> {
  const id = `q${String(++asked)}`;
  return new Promise((resolve) => {
    const timer = setTimeout(() => { window.removeEventListener("message", listen); resolve(undefined); }, 200);
    const listen = (e: MessageEvent) => {
      const d = e.data as { type?: string; id?: string; answer?: unknown };
      if (d.type === "answer" && d.id === id) { clearTimeout(timer); window.removeEventListener("message", listen); resolve(d.answer); }
    };
    window.addEventListener("message", listen);
    window.dispatchEvent(new MessageEvent("message", { source: window, origin: window.location.origin,
      data: { source: "hiringplug-companion", type: "ask", id, ask: question } }));
  });
}

const file = { name: "LinkedIn - Ana Lim.pdf", type: "application/pdf", data: btoa("%PDF-1.4 an invented profile") };

describe("the companion's asks", () => {
  it("are answered ready by a signed-in page, so a signed-out tab is passed over at once", async () => {
    const stop = answerCompanionFiles(new QueryClient());
    expect(await ask({ step: "importReady" })).toEqual({ ready: true });
    stop();
    expect(await ask({ step: "importReady" })).toBeUndefined();
  });

  it("route a LinkedIn profile's check to HyPlug's own answer, and leave malformed asks unanswered", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me"
      ? { user: { id: "usr_aina" }, permissions: ["candidates:read"] } : { items: [], nextCursor: null }))) as never);
    const stop = answerCompanionFiles(new QueryClient());
    expect(await ask({ step: "importCheck", from: "linkedin", linkedinUrl: "https://www.linkedin.com/in/ana-lim-example" }))
      .toEqual({ error: "Your role can't import CVs. An admin can allow it in Settings › Roles & access (Import CVs)." });
    // A LinkedIn import needs its profile; a job is never a LinkedIn import; a WhatsApp file needs its chat.
    expect(await ask({ step: "import", what: "cv", from: "linkedin", file })).toBeUndefined();
    expect(await ask({ step: "import", what: "job", from: "linkedin", linkedinUrl: "https://www.linkedin.com/in/ana-lim-example", file })).toBeUndefined();
    expect(await ask({ step: "import", what: "cv", key: "k", file })).toBeUndefined();
    expect(await ask({ step: "importCheck", from: "whatsapp", linkedinUrl: "x" })).toBeUndefined();
    stop();
  });

  it("route a LinkedIn profile's PDF to the LinkedIn import", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me"
      ? { user: { id: "usr_aina" }, permissions: [] } : {}))) as never);
    const stop = answerCompanionFiles(new QueryClient());
    expect(await ask({ step: "import", what: "cv", from: "linkedin", linkedinUrl: "https://www.linkedin.com/in/ana-lim-example", file }))
      .toEqual({ error: "Your role can't import CVs. An admin can allow it in Settings › Roles & access (Import CVs)." });
    expect(await ask({ step: "import", what: "cv", from: "linkedin", linkedinUrl: "https://www.linkedin.com/company/maju", file }))
      .toEqual({ error: "This is not a person's LinkedIn profile." });
    stop();
  });
});
