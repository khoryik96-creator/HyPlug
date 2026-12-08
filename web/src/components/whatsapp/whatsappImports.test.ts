import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import type { CompanionImportAsk } from "../../companion";
import { ok } from "../../test-utils";
import { takeJd } from "../jdHandover";
import { resetCvImports } from "../outlook/outlookCvImports";
import { answerImport, answerWhatsAppImports, fileFrom, nameOf, whatsappSource } from "./whatsappImports";

afterEach(() => { vi.restoreAllMocks(); resetCvImports(); window.location.hash = ""; });

const PDF = "%PDF-1.7 Siti's CV";
const ask = (what: "cv" | "job" = "cv", data = btoa(PDF)): CompanionImportAsk => ({
  step: "import", what, key: "false_60123456789@c.us_3EB0AB", file: { name: "Siti_Aminah_CV.pdf", type: "application/pdf", data },
  chat: { name: "Siti Aminah", number: "+60123456789" },
});
const fast = { total: 30, every: 10 };

/** HyPlug as the API answers: who is signed in, the source list, and an import read in turns (one status each time it is asked). */
function serve(permissions: string[], statuses: { status: string; candidateId?: string; candidateName?: string; error?: string }[]) {
  let turn = 0;
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/me") return Promise.resolve(ok({ user: { id: "usr_aina" }, permissions }));
    if (path === "/v1/settings/fields") {
      return Promise.resolve(ok({ lists: [{ name: "candidate_source", options: [{ key: "direct", label: "Direct" }, { key: "wa", label: "WhatsApp" }] }], mandatory: [] }));
    }
    const s = statuses[Math.min(turn++, statuses.length - 1)] ?? { status: "reading" };
    return Promise.resolve(ok({ id: "cvi_1", items: [{ id: "cvit_1", fileName: "Siti_Aminah_CV.pdf", status: s.status,
      candidateId: s.candidateId ?? null, candidateName: s.candidateName ?? null, error: s.error ?? null, updatedAt: "2026-12-03T10:00:00Z" }] }));
  }) as never);
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "cvi_1" }));
  const sent = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ id: "cvit_1", fileName: "Siti_Aminah_CV.pdf", status: "reading", candidateId: null, candidateName: null, error: null }), { status: 201 }));
  return { post, sent };
}

describe("a CV from a WhatsApp chat", () => {
  it("is imported as an Outlook CV is, with WhatsApp as its source, and answered once read with the candidate's link", async () => {
    const { post, sent } = serve(["intake:create"], [{ status: "reading" }, { status: "created", candidateId: "cand_1", candidateName: "Siti Aminah" }]);
    const answer = await answerImport(new QueryClient(), ask(), fast);
    expect(answer).toEqual({ status: "created", candidateId: "cand_1", candidateName: "Siti Aminah", url: `${window.location.origin}/#/candidates/cand_1` });
    expect(post).toHaveBeenCalledWith("/v1/cv-imports", { body: { source: "wa" } });
    const file = (sent.mock.calls[0]?.[1]?.body as FormData).get("file") as File;
    expect([file.name, await file.text()]).toEqual(["Siti_Aminah_CV.pdf", PDF]);
  });

  it("names the candidate already in HyPlug that the CV joined", async () => {
    serve(["intake:create"], [{ status: "duplicate", candidateId: "cand_9", candidateName: "Farid Hassan" }]);
    expect(await answerImport(new QueryClient(), ask(), fast)).toMatchObject({ status: "duplicate", candidateName: "Farid Hassan" });
  });

  it("says why it failed, and that a role without imports cannot", async () => {
    serve(["intake:create"], [{ status: "failed", error: "No text could be read from this file." }]);
    expect(await answerImport(new QueryClient(), ask(), fast)).toEqual({ error: "No text could be read from this file." });
    vi.restoreAllMocks();
    serve(["candidates:read"], []);
    expect(await answerImport(new QueryClient(), ask(), fast)).toEqual({ error: "Your role cannot import CVs in HyPlug." });
  });

  it("refuses what is not a file, and keeps no folder in its name", () => {
    expect(fileFrom(ask("cv", "%%%not base64"))).toBeNull();
    expect(fileFrom(ask("cv", ""))).toBeNull();
    expect(fileFrom({ ...ask(), file: { ...ask().file, name: "../../etc/passwd" } })?.name).not.toMatch(/[\\/]/);
  });

  it("names a file WhatsApp gave no file name (\"5 pages\") after its chat, not after its page count (1.148.1)", () => {
    const named = (name: string, type = "application/pdf") => nameOf({ ...ask(), file: { ...ask().file, name, type } });
    expect(named("5 pages")).toBe("CV from Siti Aminah on WhatsApp.pdf");
    expect(named("1 page", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")).toBe("CV from Siti Aminah on WhatsApp.docx");
    expect(named("Siti_Aminah_CV.pdf"), "a file's own name is kept").toBe("Siti_Aminah_CV.pdf");
    expect(named("Ahmad.Ali"), "a name with a dot is no file's").toBe("CV from Siti Aminah on WhatsApp.pdf");
    expect(named("", "image/jpeg"), "a picture keeps its type").toBe("CV from Siti Aminah on WhatsApp.jpg");
    expect(nameOf({ ...ask(), file: { ...ask().file, name: "" }, chat: { name: "", number: "" } })).toBe("CV from a WhatsApp chat on WhatsApp.pdf");
    expect(fileFrom({ ...ask(), file: { ...ask().file, name: "5 pages" } })?.name).toBe("CV from Siti Aminah on WhatsApp.pdf");
  });

  it("gets WhatsApp as its source when the company's list has it, else as from an email", () => {
    expect(whatsappSource([{ key: "direct", label: "Direct" }, { key: "whatsapp", label: "WA" }])).toBe("whatsapp");
    expect(whatsappSource([{ key: "direct", label: "Direct" }, { key: "other", label: "Other" }])).toBe("direct");
  });
});

describe("a job description from a WhatsApp chat", () => {
  it("opens Add job with the file, as Outlook's Create job does", async () => {
    serve(["jobs:create"], []);
    expect(await answerImport(new QueryClient(), ask("job"))).toEqual({ opened: true, url: `${window.location.origin}/#/jobs` });
    expect(window.location.hash).toBe("#/jobs");
    expect(takeJd()?.name).toBe("Siti_Aminah_CV.pdf");
  });

  it("is refused to a role that cannot add jobs", async () => {
    serve(["candidates:read"], []);
    expect(await answerImport(new QueryClient(), ask("job"))).toEqual({ error: "Your role cannot add jobs in HyPlug." });
    expect(takeJd()).toBeNull();
  });
});

describe("the companion's first question", () => {
  it("is answered ready by a signed-in page, so a signed-out tab is passed over at once", async () => {
    const stop = answerWhatsAppImports(new QueryClient());
    const answered = new Promise<unknown>((resolve) => {
      const listen = (e: MessageEvent) => {
        const d = e.data as { type?: string; id?: string; answer?: unknown };
        if (d.type === "answer" && d.id === "q1") { window.removeEventListener("message", listen); resolve(d.answer); }
      };
      window.addEventListener("message", listen);
    });
    window.dispatchEvent(new MessageEvent("message", { source: window, origin: window.location.origin,
      data: { source: "hiringplug-companion", type: "ask", id: "q1", ask: { step: "importReady" } } }));
    expect(await answered).toEqual({ ready: true });
    stop();
  });
});
