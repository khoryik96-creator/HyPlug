import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { CvEditor } from "./CvEditor";
import { CvPage } from "./CvPage";
import { fromNode, matchKey, readPage, toHtml } from "./pageText";
import { useEditCv } from "./useEditCv";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const cv = {
  candidate: { name: "SITI AISYAH", current_position: "Senior Accountant", current_company: "Contoh Berhad", notice_period: "1 month" },
  summary_bullets: ["Accountant with **audit** experience.", "Closes the books monthly."],
  work_experiences: [{ date_range: "2021 to Present", company: "Contoh Berhad", roles: [
    { title: "Senior Accountant", reason_for_leaving: "Growth", bullets: ["Led the year-end audit.", { heading: "Project: ERP", bullets: ["Moved ledgers to SAP."] }, "Trained two juniors."] },
  ] }],
  education: [{ date_range: "2014 to 2018", institution: "Universiti Malaya", degree: "Bachelor of Accounting" }],
  certifications: ["ACCA"], skills: [{ category: "Tools", items: ["SAP", "Excel"] }],
};
const content = (over: Partial<Schemas["StudioCvContent"]> = {}): Schemas["StudioCvContent"] => ({
  studioCvId: "scv_1", candidateId: "cand_1", version: 1, cv, bulletLevels: [{ text: "trained two juniors.", level: 1 }], blind: false,
  alignment: "left", documentId: "doc_1", fileName: "Hyppies CV - Siti Aisyah.docx", saving: false, error: null, ...over,
});

describe("the words on a CV Studio page", () => {
  it("shows **bold** as bold and never a CV's words as markup", () => {
    expect(toHtml("Led **3 audits** <b>a</b> year & more")).toBe("Led <b>3 audits</b> &lt;b&gt;a&lt;/b&gt; year &amp; more");
    const el = document.createElement("li");
    el.innerHTML = "Led <b>3 audits</b> <strong> a year</strong><br>and <span style=\"font-weight: bold\">more</span>";
    expect(fromNode(el), "two bold runs keep the space between them").toBe("Led **3 audits** **a year** and **more**");
    const edge = document.createElement("li");
    edge.innerHTML = "<b>cloud </b>operations and <span>audit </span>work";
    expect(fromNode(edge), "a space at a run's edge never joins two words").toBe("**cloud** operations and audit work");
  });

  it("reads the page back into CV Studio's structure, headings and indents kept", () => {
    const { container } = render(<CvPage cv={cv} levels={new Map([["trained two juniors.", 1]])} actions={{ addJob: vi.fn(), removeJob: vi.fn(), addSchool: vi.fn(), removeSchool: vi.fn() }} />);
    const root = container;
    const untouched = readPage(root, cv);
    expect(untouched.cv).toEqual(cv);
    expect(untouched.levels).toEqual([{ text: "trained two juniors.", level: 1 }]);

    screen.getByRole("textbox", { name: "Current position" }).textContent = "Finance Manager";
    const summary = within(screen.getByRole("textbox", { name: "About Him / Her" }));
    summary.getByText("Closes the books monthly.").innerHTML = "Closes the books in <b>3 days</b>.";
    const read = readPage(root, cv);
    expect((read.cv.candidate as Record<string, unknown>).current_position).toBe("Finance Manager");
    expect(read.cv.summary_bullets).toEqual(["Accountant with **audit** experience.", "Closes the books in **3 days**."]);
    const role = (read.cv.work_experiences as { roles: { bullets: unknown[] }[] }[] | undefined)?.[0]?.roles[0];
    expect(role?.bullets).toEqual(["Led the year-end audit.", { heading: "Project: ERP", bullets: ["Moved ledgers to SAP."] }, "Trained two juniors."]);
    expect((read.cv.skills as { items: unknown }[] | undefined)?.[0]?.items).toEqual(["SAP", "Excel"]);
  });
  it("offers a reason for leaving under every job title: typed in, it is kept; left blank, the CV has none", () => {
    const noReason = { ...cv, work_experiences: [{ date_range: "2021 to Present", company: "Contoh Berhad", roles: [{ title: "Senior Accountant", bullets: ["Led the year-end audit."] }] }] };
    const { container } = render(<CvPage cv={noReason} levels={new Map()} actions={{ addJob: vi.fn(), removeJob: vi.fn(), addSchool: vi.fn(), removeSchool: vi.fn() }} />);
    expect(readPage(container, noReason).cv).toEqual(noReason);
    screen.getByRole("textbox", { name: "Reason for leaving" }).textContent = "Relocating to Penang";
    const role = (readPage(container, noReason).cv.work_experiences as { roles: Record<string, unknown>[] }[])[0]?.roles[0];
    expect(role?.reason_for_leaving).toBe("Relocating to Penang");
  });

  it("matches a bullet to its indent as CV Studio does, list marker off", () => {
    expect(matchKey("  1. Closed   the BOOKS. ")).toBe("closed the books.");
    expect(matchKey("• Led audits")).toBe("led audits");
    expect(matchKey("**Led** audits")).toBe("**led** audits");
  });

  it("keeps a text of lines as lines, and what was not touched exactly as it was", () => {
    // CV Studio keeps some parts as one text of lines (a skills group's awards,
    // a school's description); the renderer prints one line each.
    const lined = { ...cv, candidate: { ...cv.candidate, current_company: "Contoh  Berhad " },
      education: [{ ...cv.education[0], description: "Dean's list\nDebate club" }],
      skills: [{ category: "Awards & Achievements", items: "Award 1\nAward 2\nAward 3" }] };
    const { container } = render(<CvPage cv={lined} levels={new Map()} actions={{ addJob: vi.fn(), removeJob: vi.fn(), addSchool: vi.fn(), removeSchool: vi.fn() }} />);
    expect(readPage(container, lined).cv, "an untouched page is read back as it was").toEqual(lined);
    within(screen.getByRole("textbox", { name: "Skills" })).getByText("Award 2").textContent = "Award two";
    const read = readPage(container, lined).cv;
    expect((read.skills as { items: unknown }[])[0]?.items).toBe("Award 1\nAward two\nAward 3");
    expect((read.education as { description: unknown }[])[0]?.description).toBe("Dean's list\nDebate club");
  });

  it("leaves out a job or school added and left blank", () => {
    const withBlank = { ...cv, work_experiences: [...cv.work_experiences, { date_range: "", company: "", roles: [{ title: "", bullets: [] }] }],
      education: [...cv.education, { date_range: "", institution: "", degree: "" }] };
    const { container } = render(<CvPage cv={withBlank} levels={new Map()} actions={{ addJob: vi.fn(), removeJob: vi.fn(), addSchool: vi.fn(), removeSchool: vi.fn() }} />);
    const read = readPage(container, withBlank).cv;
    expect(read.work_experiences).toHaveLength(1);
    expect(read.education).toHaveLength(1);
  });

  it("keeps words typed into a list emptied of its lines", () => {
    const { container } = render(<CvPage cv={cv} levels={new Map()} actions={{ addJob: vi.fn(), removeJob: vi.fn(), addSchool: vi.fn(), removeSchool: vi.fn() }} />);
    const certs = screen.getByRole("textbox", { name: "Certifications" });
    certs.innerHTML = "CPA Australia";
    expect(readPage(container, cv).cv.certifications).toEqual(["CPA Australia"]);
  });
});

describe("editing a formatted CV on its page", () => {
  it("saves what was typed and indented, laid out again, in place of this CV", async () => {
    let state = content();
    vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok(state))) as never);
    const put = vi.spyOn(api, "PUT").mockImplementation(((_p: string, init: { body: { cv: Record<string, unknown> } }) => {
      state = content({ saving: true, cv: init.body.cv });
      return Promise.resolve(ok(state));
    }) as never);
    const saved = vi.fn();
    renderWithClient(<CvEditor studioCvId="scv_1" onClose={vi.fn()} onSaved={saved} />);
    const dialog = await screen.findByRole("dialog", { name: "Edit Hyppies CV - Siti Aisyah.docx" });
    const line = within(dialog).getByText("Led the year-end audit.");
    line.textContent = "Led 3 year-end audits.";
    fireEvent.input(line);
    const range = document.createRange();
    range.selectNodeContents(line);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    fireEvent.click(within(dialog).getByRole("button", { name: "Indent the bullet" }));
    fireEvent.click(within(dialog).getByRole("button", { name: /Save/ }));

    await waitFor(() => { expect(put).toHaveBeenCalledTimes(1); });
    const body = (put.mock.calls[0]?.[1] as unknown as { body: { version: number; cv: typeof cv; bulletLevels: unknown[] } }).body;
    expect(body.version).toBe(1);
    expect(body.cv.work_experiences[0]?.roles[0]?.bullets[0]).toBe("Led 3 year-end audits.");
    expect(body.bulletLevels).toEqual([{ text: "led 3 year-end audits.", level: 1 }, { text: "trained two juniors.", level: 1 }]);
    expect(await screen.findByRole("status")).toHaveProperty("textContent", " Laying it out…");

    state = content({ version: 2, documentId: "doc_2", cv: body.cv });
    await waitFor(() => { expect(saved).toHaveBeenCalledWith("doc_2"); }, { timeout: 4000 });
  });

  it("shows numbered titles above their points, and Save sends them so (a CV formatted before 1.301.1)", async () => {
    const upside = { ...cv, work_experiences: [{ date_range: "2021 to Present", company: "Contoh Berhad", roles: [
      { title: "Senior Accountant", bullets: [{ heading: "Key achievements", bullets: ["ERP project", "Moved ledgers to SAP.", "Year end", "Closed in three days."] }] },
    ] }] };
    const bulletLevels = [{ text: "erp project", level: 1 }, { text: "year end", level: 1 }];
    vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok(content({ cv: upside, bulletLevels })))) as never);
    const put = vi.spyOn(api, "PUT").mockImplementation((() => Promise.resolve(ok(content({ saving: true })))) as never);
    renderWithClient(<CvEditor studioCvId="scv_1" onClose={vi.fn()} onSaved={vi.fn()} />);
    const dialog = await screen.findByRole("dialog", { name: "Edit Hyppies CV - Siti Aisyah.docx" });
    const depth = (words: string) => within(dialog).getByText(words).closest("li")?.dataset.level;
    expect(["ERP project", "Moved ledgers to SAP.", "Year end", "Closed in three days."].map(depth)).toEqual(["0", "1", "0", "1"]);
    fireEvent.click(within(dialog).getByRole("button", { name: /Save/ }));
    await waitFor(() => { expect(put).toHaveBeenCalledTimes(1); });
    const body = (put.mock.calls[0]?.[1] as unknown as { body: { bulletLevels: unknown[] } }).body;
    expect(body.bulletLevels).toEqual([{ text: "moved ledgers to sap.", level: 1 }, { text: "closed in three days.", level: 1 }]);
  });

  it("shows projects listed under a project label, and Save keeps them (a CV formatted before 1.81.1)", async () => {
    const nested = { ...cv, work_experiences: [{ date_range: "2021 to Present", company: "Contoh Berhad", roles: [
      { title: "Senior Accountant", bullets: ["Led the year-end audit.", { heading: "Project / Assignment", bullets: [
        { heading: "Ledger Migration", bullets: ["Moved twelve entities onto one ledger."] }, "Trained two juniors."] }] },
    ] }] };
    vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok(content({ cv: nested })))) as never);
    const put = vi.spyOn(api, "PUT").mockImplementation(((_p: string, init: { body: { cv: Record<string, unknown> } }) =>
      Promise.resolve(ok(content({ saving: true, cv: init.body.cv })))) as never);
    renderWithClient(<CvEditor studioCvId="scv_1" onClose={vi.fn()} onSaved={vi.fn()} />);
    const dialog = await screen.findByRole("dialog", { name: "Edit Hyppies CV - Siti Aisyah.docx" });
    expect(within(dialog).getByText("Moved twelve entities onto one ledger.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: /Save/ }));
    await waitFor(() => { expect(put).toHaveBeenCalledTimes(1); });
    const body = (put.mock.calls[0]?.[1] as unknown as { body: { cv: typeof nested } }).body;
    expect(body.cv.work_experiences[0]?.roles[0]?.bullets).toEqual([
      "Led the year-end audit.",
      { heading: "Project / Assignment", bullets: [] },
      { heading: "Ledger Migration", bullets: ["Moved twelve entities onto one ledger.", "Trained two juniors."] },
    ]);
  });

  it("lets you close while a save is laid out, and nothing more is typed meanwhile", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(content({ saving: true })));
    const closed = vi.fn();
    renderWithClient(<CvEditor studioCvId="scv_1" onClose={closed} onSaved={vi.fn()} />);
    await screen.findByText("Led the year-end audit.");
    expect(document.querySelector(".cv-editor-page")?.hasAttribute("inert"), "the page cannot be typed on").toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Close (it goes on being saved)" }));
    expect(closed).toHaveBeenCalled();
  });

  it("is typed on only once read afresh, never on what was kept from before", async () => {
    let state = content();
    vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok(state))) as never);
    const page = renderWithClient(<CvEditor key="first" studioCvId="scv_1" onClose={vi.fn()} onSaved={vi.fn()} />);
    await screen.findByText("Led the year-end audit.");
    page.rerender(<p>closed</p>);
    state = content({ version: 2, cv: { ...cv, summary_bullets: ["Saved by someone else meanwhile."] } });
    page.rerender(<CvEditor key="again" studioCvId="scv_1" onClose={vi.fn()} onSaved={vi.fn()} />);
    expect(await screen.findByText("Saved by someone else meanwhile.")).toBeTruthy();
    expect(screen.queryByText("Accountant with")).toBeNull();
  });

  it("keeps what was typed, with why, when a blind CV still names the candidate", async () => {
    let state = content({ blind: true });
    vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok(state))) as never);
    vi.spyOn(api, "PUT").mockImplementation(((_p: string, init: { body: { cv: Record<string, unknown> } }) => {
      state = content({ blind: true, saving: true, cv: init.body.cv });
      return Promise.resolve(ok(state));
    }) as never);
    const saved = vi.fn();
    renderWithClient(<CvEditor studioCvId="scv_1" onClose={vi.fn()} onSaved={saved} />);
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/checked for the candidate's name, email and phone/)).toBeTruthy();
    within(dialog).getByText("Closes the books monthly.").textContent = "Siti Aisyah led the audits.";
    fireEvent.click(within(dialog).getByRole("button", { name: /Save/ }));
    await screen.findByRole("status");
    state = content({ blind: true, cv: state.cv, error: "This blind CV would show the candidate's name: take it out and save again." });
    expect((await screen.findByRole("alert", {}, { timeout: 4000 })).textContent).toContain("Not saved: This blind CV would show the candidate's name");
    expect(within(dialog).getByText("Siti Aisyah led the audits.")).toBeTruthy();
    expect(saved).not.toHaveBeenCalled();
  });

  it("waits for a save made earlier that is still being laid out, then shows the new CV", async () => {
    let state = content({ saving: true });
    vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok(state))) as never);
    const saved = vi.fn();
    renderWithClient(<CvEditor studioCvId="scv_1" onClose={vi.fn()} onSaved={saved} />);
    expect((await screen.findByRole("status")).textContent).toContain("Laying it out");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /Save/ }).disabled, "no second save meanwhile").toBe(true);
    state = content({ version: 2, documentId: "doc_2" });
    await waitFor(() => { expect(saved).toHaveBeenCalledWith("doc_2"); }, { timeout: 4000 });
  });

  it("asks before leaving with changes not saved", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(content()));
    const closed = vi.fn();
    renderWithClient(<CvEditor studioCvId="scv_1" onClose={closed} onSaved={vi.fn()} />);
    const line = await screen.findByText("Led the year-end audit.");
    fireEvent.input(line);
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(ask).toHaveBeenCalled();
    expect(closed).not.toHaveBeenCalled();
  });
});

function Harness({ runs, doc }: { runs: Schemas["StudioCv"][]; doc: Schemas["Document"] }) {
  const edit = useEditCv({ candidateId: "cand_1", runs, canEdit: true, onSaved: vi.fn(), onFormatAgain: vi.fn() });
  return <>{edit.button(doc)}{edit.panels(doc.id)}</>;
}

describe("the ✎ on a formatted CV", () => {
  const doc = { id: "doc_1", fileName: "Hyppies CV - Siti Aisyah.docx" } as Schemas["Document"];
  const run = (editable: boolean) => ({ id: "scv_1", documentId: "doc_1", editable } as Schemas["StudioCv"]);

  it("opens the page to type on", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(content()));
    renderWithClient(<Harness runs={[run(true)]} doc={doc} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit this CV" }));
    expect(await screen.findByRole("dialog", { name: /Edit Hyppies CV/ })).toBeTruthy();
  });

  it("finds the run of a CV formatted long ago, by the CV", async () => {
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/candidates/{candidateId}/studio-cvs" ? { items: [run(true)] } : content()))) as never);
    renderWithClient(<Harness runs={[]} doc={doc} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit this CV" }));
    expect(await screen.findByRole("dialog", { name: /Edit Hyppies CV/ })).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/v1/candidates/{candidateId}/studio-cvs", { params: { path: { candidateId: "cand_1" }, query: { documentId: "doc_1" } } });
  });

  it("offers to format again a CV formatted before HyPlug kept what it says", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [] }));
    renderWithClient(<Harness runs={[run(false)]} doc={doc} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit this CV" }));
    await act(() => Promise.resolve());
    expect(screen.getByRole("status").textContent).toContain("cannot be edited on its page");
    expect(screen.getByRole("button", { name: "Format again" })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
