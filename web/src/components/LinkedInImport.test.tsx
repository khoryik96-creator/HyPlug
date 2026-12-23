// The import box's LinkedIn link: the companion saves LinkedIn's PDF of the
// profile, and it joins the files to import as a LinkedIn PDF; someone
// already in HyPlug with that profile is shown first.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import * as companion from "../companion";
import { ok, RECRUITER, renderWithClient, testFieldSettings, testMe } from "../test-utils";
import { CvImports } from "./CvImports";
import { GIVE_UP_MS } from "./linkedin/linkedinAsk";
import { pdfFile } from "./LinkedInImport";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const link = "https://my.linkedin.com/in/ana-lim-example?originalSubdomain=my";
const pdfBytes = "%PDF-1.4\n% an invented profile\n%%EOF\n";
const saved = { url: "https://www.linkedin.com/in/ana-lim-example", name: "Ana Lim", file_name: "LinkedIn - Ana Lim.pdf", pdf: btoa(pdfBytes) };

/** The API: who already has that profile (none unless given). */
function serve(already: { id: string; fullName: string }[] = []) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/settings/fields" ? testFieldSettings() : path === "/v1/me" ? testMe(RECRUITER) : { items: path === "/v1/candidates" ? already : [], nextCursor: null },
  ))) as never);
}
const companionIs = (version: string | null, ready: boolean | null = true) =>
  vi.spyOn(companion, "useCompanion").mockReturnValue({ ready, version });
const filesListed = () => within(screen.getByRole("list", { name: "Files to import" })).getAllByRole("listitem").map((li) => li.textContent);
const paste = (value: string) => { fireEvent.change(screen.getByRole("textbox", { name: "LinkedIn profile link" }), { target: { value } }); };
const getPdf = () => { fireEvent.click(screen.getByRole("button", { name: /Get PDF/ })); };

describe("importing a profile from its LinkedIn link", () => {
  it("saves LinkedIn's PDF of it and lists it to import as a LinkedIn PDF", async () => {
    const get = serve();
    companionIs("1.8.0");
    const call = vi.spyOn(companion, "companionCall").mockResolvedValue(saved);
    renderWithClient(<CvImports initialSource="jobstreet" />);
    paste(link);
    getPdf();
    expect(await screen.findByText(/LinkedIn - Ana Lim.pdf is ready to import below/)).toBeTruthy();
    // Imported as LinkedIn, said beside it; the source chosen stays for CVs dropped.
    expect(filesListed()).toEqual(["LinkedIn - Ana Lim.pdf · as LinkedIn×"]);
    expect(screen.getByRole("button", { name: "JobStreet" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "LinkedIn profile link" }).value).toBe("");
    // Looked for by the profile's own address, then saved by the companion.
    expect(get).toHaveBeenCalledWith("/v1/candidates", { params: { query: { linkedin: "https://www.linkedin.com/in/ana-lim-example", limit: 1 } } });
    expect(call).toHaveBeenCalledWith("profilePdf", expect.objectContaining({ url: "https://www.linkedin.com/in/ana-lim-example" }), GIVE_UP_MS.pdf);
  });

  it("shows who is already in HyPlug with that profile, and imports anyway when asked", async () => {
    serve([{ id: "cand_7", fullName: "Ana Lim" }]);
    companionIs("1.8.0");
    const call = vi.spyOn(companion, "companionCall").mockResolvedValue(saved);
    renderWithClient(<CvImports />);
    paste(link);
    getPdf();
    const there = await screen.findByRole("link", { name: "Ana Lim" });
    expect(there.getAttribute("href")).toBe("#/candidates/cand_7");
    expect(call).not.toHaveBeenCalled();
    expect(screen.queryByRole("list", { name: "Files to import" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Import anyway" }));
    expect(await screen.findByText(/is ready to import below/)).toBeTruthy();
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("CVs dropped already keep their source: each goes in its own import, the PDF as LinkedIn", async () => {
    serve();
    companionIs("1.8.0");
    vi.spyOn(companion, "companionCall").mockResolvedValue(saved);
    const imports: string[] = [];
    vi.spyOn(api, "POST").mockImplementation(((path: string, init?: { body?: { source?: string; files?: unknown[] } }) => {
      if (path === "/v1/document-matches") return Promise.resolve(ok({ items: (init?.body?.files ?? []).map(() => ({ sameContent: null, sameName: [] })) }));
      imports.push(init?.body?.source ?? "");
      return Promise.resolve(ok({ id: `cvi_${init?.body?.source ?? ""}` }));
    }) as never);
    const sent: string[] = [];
    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string, init: RequestInit) => {
      sent.push(`${url.split("/")[3] ?? ""} ${(init.body as FormData).get("file") instanceof File ? ((init.body as FormData).get("file") as File).name : ""}`);
      return Promise.resolve(new Response(JSON.stringify({ id: "cvf_1" }), { status: 201 }));
    }));
    const jobstreetCv = new File(["%PDF invented CV"], "Siti.pdf", { type: "application/pdf" });
    renderWithClient(<CvImports initialSource="jobstreet" initialFiles={[jobstreetCv]} />);
    paste(link);
    getPdf();
    await screen.findByText(/is ready to import below/);
    expect(screen.getByRole("button", { name: "JobStreet" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Import 2 files" }));
    await waitFor(() => { expect(sent).toHaveLength(2); });
    expect(imports).toEqual(["jobstreet", "linkedin"]);
    expect(sent).toEqual(["cvi_jobstreet Siti.pdf", "cvi_linkedin LinkedIn - Ana Lim.pdf"]);
  });

  it("sends the profile's link with its PDF (kept by the candidate, checked by HyPlug); Import anyway sends none", async () => {
    const links: (string | null)[] = [];
    const importOnce = async (already: { id: string; fullName: string }[]) => {
      serve(already);
      vi.spyOn(api, "POST").mockImplementation(((path: string, init?: { body?: { files?: unknown[] } }) => Promise.resolve(ok(path === "/v1/document-matches"
        ? { items: (init?.body?.files ?? []).map(() => ({ sameContent: null, sameName: [] })) } : { id: "cvi_linkedin" }))) as never);
      vi.stubGlobal("fetch", vi.fn().mockImplementation((_url: string, init: RequestInit) => {
        links.push((init.body as FormData).get("linkedinUrl") as string | null);
        return Promise.resolve(new Response(JSON.stringify({ id: "cvf_1" }), { status: 201 }));
      }));
      renderWithClient(<CvImports />);
      paste(link);
      getPdf();
      if (already.length) fireEvent.click(await screen.findByRole("button", { name: "Import anyway" }));
      await screen.findByText(/is ready to import below/);
      fireEvent.click(screen.getByRole("button", { name: "Import 1 file" }));
      await waitFor(() => { expect(links).toHaveLength(already.length ? 2 : 1); });
      cleanup();
      vi.restoreAllMocks();
    };
    companionIs("1.15.0");
    vi.spyOn(companion, "companionCall").mockResolvedValue(saved);
    await importOnce([]);
    companionIs("1.15.0");
    vi.spyOn(companion, "companionCall").mockResolvedValue(saved);
    await importOnce([{ id: "cand_7", fullName: "Ana Lim" }]);
    expect(links).toEqual(["https://www.linkedin.com/in/ana-lim-example", null]);
  });

  it("one import failing to open leaves only its own files to import again, none of those sent", async () => {
    serve();
    companionIs("1.8.0");
    vi.spyOn(companion, "companionCall").mockResolvedValue(saved);
    vi.spyOn(api, "POST").mockImplementation(((path: string, init?: { body?: { source?: string; files?: unknown[] } }) => {
      if (path === "/v1/document-matches") return Promise.resolve(ok({ items: (init?.body?.files ?? []).map(() => ({ sameContent: null, sameName: [] })) }));
      return init?.body?.source === "linkedin"
        ? Promise.reject(new Error("HyPlug is restarting."))
        : Promise.resolve(ok({ id: "cvi_jobstreet" }));
    }) as never);
    const sent = vi.fn().mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ id: "cvf_1" }), { status: 201 })));
    vi.stubGlobal("fetch", sent);
    const jobstreetCv = new File(["%PDF invented CV"], "Siti.pdf", { type: "application/pdf" });
    renderWithClient(<CvImports initialSource="jobstreet" initialFiles={[jobstreetCv]} />);
    paste(link);
    getPdf();
    await screen.findByText(/is ready to import below/);
    fireEvent.click(screen.getByRole("button", { name: "Import 2 files" }));
    expect(await screen.findByText("HyPlug is restarting.")).toBeTruthy();
    expect(sent).toHaveBeenCalledTimes(1);
    expect(filesListed()).toEqual(["LinkedIn - Ana Lim.pdf · as LinkedIn×"]); // Siti.pdf went: not sent twice
  });

  it("says kindly that LinkedIn could not give it, with what they can do about it, and lists nothing", async () => {
    serve();
    companionIs("1.8.0");
    vi.spyOn(companion, "companionCall").mockRejectedValue(new Error("LinkedIn showed no Save to PDF on this profile. Save it yourself (More › Save to PDF) and drop it here."));
    renderWithClient(<CvImports />);
    paste(link);
    getPdf();
    expect((await screen.findByText("LinkedIn did not give us their profile just now.")).closest(".by-hand")?.textContent)
      .toMatch(/their link is kept.*save it yourself on LinkedIn \(More › Save to PDF\) and drop it here/);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("list", { name: "Files to import" })).toBeNull();
  });

  it("Stop frees the field at once, and what the companion sends later is not added", async () => {
    serve();
    companionIs("1.8.0");
    let answer!: (r: typeof saved) => void;
    const pending = (action: string): Promise<unknown> => (action === "profilePdf"
      ? new Promise<typeof saved>((resolve) => { answer = resolve; }) : Promise.resolve({}));
    const call = vi.spyOn(companion, "companionCall").mockImplementation(pending);
    renderWithClient(<CvImports />);
    paste(link);
    getPdf();
    fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
    expect(call).toHaveBeenCalledWith("cancel", expect.objectContaining({ operation_id: expect.stringMatching(/^[0-9a-f]{32}$/) as unknown }), 5_000);
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: "LinkedIn profile link" });
    expect(field.disabled).toBe(false);
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    answer(saved); // the companion answers after all
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("list", { name: "Files to import" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("takes a link pasted without https://, as LinkedIn's share box gives it", () => {
    serve();
    companionIs("1.8.0");
    renderWithClient(<CvImports />);
    paste("linkedin.com/in/ana-lim-example");
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: "LinkedIn profile link" });
    expect(field.form?.checkValidity()).toBe(true); // the browser would otherwise refuse it ("Please enter a URL")
  });

  it("takes only a profile's link", () => {
    serve();
    companionIs("1.8.0");
    renderWithClient(<CvImports />);
    paste("https://www.linkedin.com/company/maju-bank/");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /Get PDF/ }).disabled).toBe(true);
    paste(link);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /Get PDF/ }).disabled).toBe(false);
  });

  it("asks for the companion when this browser has none, or an older one", () => {
    serve();
    companionIs(null, false);
    renderWithClient(<CvImports />);
    expect(screen.getByRole("link", { name: "set it up" }).getAttribute("href")).toBe("#/companion");
    expect(document.querySelector(".by-hand"), "no Add button of its own on the page: only once there is a link").toBeNull();
    paste(link);
    expect(screen.getByRole("link", { name: "Set up the companion" }).getAttribute("href")).toBe("#/companion");
    expect(screen.queryByRole("link", { name: "set it up" }), "said once").toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /Get PDF/ }).disabled).toBe(true);
    cleanup();
    companionIs("1.7.2");
    renderWithClient(<CvImports />);
    paste(link);
    expect(screen.getByRole("link", { name: "Update the companion" })).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /Get PDF/ }).disabled).toBe(true);
  });

  it("points to the side panel's Add to HyPlug once the companion has it, else to updating it", () => {
    serve();
    companionIs("1.14.0");
    renderWithClient(<CvImports />);
    expect(screen.getByText(/update the companion/)).toBeTruthy();
    cleanup();
    companionIs("1.15.0");
    renderWithClient(<CvImports />);
    expect(screen.getByText(/click Add to HyPlug in the companion's side panel/)).toBeTruthy();
  });
});

describe("the PDF the companion sends", () => {
  it("is the same bytes, as a PDF file named after the person", async () => {
    const file = pdfFile(saved);
    expect(file.name).toBe("LinkedIn - Ana Lim.pdf");
    expect(file.type).toBe("application/pdf");
    expect(new TextDecoder().decode(await file.arrayBuffer())).toBe(pdfBytes);
  });
});
