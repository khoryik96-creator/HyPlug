import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ok } from "../../test-utils";
import { arif, CAN, dana, hitOf, mei, noteOn, openCvs, serve } from "./cvsTestApi";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

const whose = (name: string) => screen.findByRole("region", { name: `Resume of ${name}` });
const inList = (name: string) => within(screen.getByRole("list", { name: "Candidates" })).getByRole("button", { name: new RegExp(`^${name}`) });
const place = () => screen.getByRole("navigation", { name: "Go through the CVs" }).querySelector("[role=status]")?.textContent;

describe("what is typed beside a CV and not saved", () => {
  const may = [...CAN, "notes:update", "notes.any:update"] as const;
  const change = async (text: string) => {
    await screen.findByText("the CV of cand_1");
    fireEvent.click(screen.getByRole("tab", { name: /^Notes/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Older note/ }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const area = document.querySelector<HTMLTextAreaElement>(".note-edit textarea");
    if (!area) throw new Error("no note to change");
    fireEvent.change(area, { target: { value: text } });
  };
  const changed = () => document.querySelector<HTMLTextAreaElement>(".note-edit textarea")?.value;

  it("asks before the next person, another note or another one in the list takes it away", async () => {
    serve({ notes: [noteOn("cand_1", "Older note"), noteOn("cand_1", "Second note")], permissions: [...may] });
    openCvs({ permissions: [...may] });
    await change("Older note, and free on Tuesday");
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.keyDown(document.body, { key: "ArrowLeft" }); // nobody before the first: not asked
    expect(ask).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    fireEvent.click(inList("Mei Tan"));
    fireEvent.click(screen.getByRole("button", { name: /Second note/ }));
    expect(ask).toHaveBeenCalledTimes(4);
    expect(ask).toHaveBeenCalledWith("Close without saving what you changed?");
    expect(place()).toBe("1 of 3");
    expect(changed()).toBe("Older note, and free on Tuesday");
    fireEvent.click(inList("Dana Lim"));
    expect(ask, "the one open already").toHaveBeenCalledTimes(4);
    ask.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await whose("Arif Rahman");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await whose("Mei Tan");
    expect(ask, "nothing left to lose").toHaveBeenCalledTimes(5);
  });

  it("keeps them open through a new search, the Table and Details, until it is saved", async () => {
    serve({ notes: [noteOn("cand_1", "Older note")], permissions: [...may], found: () => ({ items: [hitOf(mei), hitOf(arif)] }) });
    openCvs({ permissions: [...may] });
    await change("Older note, and free on Tuesday");
    fireEvent.change(screen.getByLabelText("Search candidates"), { target: { value: "Mei" } });
    await waitFor(() => { expect(place()).toBe("2 found"); });
    await whose("Dana Lim");
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    expect(await screen.findByRole("table")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "CVs" }));
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(changed()).toBe("Older note, and free on Tuesday");
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...noteOn("cand_1", "Older note, and free on Tuesday"), version: 2 }));
    fireEvent.click(within(document.querySelector<HTMLElement>(".note-edit") ?? document.body).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    await waitFor(() => { expect(changed()).toBeUndefined(); });
    expect(await whose("Dana Lim"), "still read").toBeTruthy();
    const ask = vi.spyOn(window, "confirm");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await whose("Mei Tan");
    expect(ask).not.toHaveBeenCalled();
  });

  it("asks before the summary typed for a formatted CV is closed by their own CV", async () => {
    serve({ people: [dana] });
    openCvs();
    await screen.findByText("the CV of cand_1");
    fireEvent.click(screen.getByRole("button", { name: "Formatted" }));
    fireEvent.click(screen.getByRole("button", { name: "Format their CV" }));
    fireEvent.click(await screen.findByRole("radio", { name: /template/i }));
    const form = await screen.findByRole("form", { name: "Make formatted CV" });
    const area = form.querySelector("textarea");
    if (!area) throw new Error("no summary to type");
    fireEvent.change(area, { target: { value: "Ten years in finance" } });
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "Their CV" }));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(form.isConnected).toBe(true);
  });

  it("keeps the email being written to those chosen when the other look is chosen, and brings it into view", async () => {
    serve();
    openCvs();
    const into = vi.fn();
    Element.prototype.scrollIntoView = into;
    fireEvent.click(await screen.findByRole("button", { name: "Choose Dana Lim" }));
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ top: -900 } as DOMRect); // far down a phone's list
    fireEvent.click(screen.getByRole("button", { name: "Email each" }));
    expect(into).toHaveBeenCalledTimes(1);
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    const subject = () => within(screen.getByRole("region", { name: "Email each separately" })).getByLabelText<HTMLInputElement>(/^Subject/);
    fireEvent.change(subject(), { target: { value: "A finance role in Shah Alam" } });
    for (const look of ["Table", "CVs"]) {
      fireEvent.click(screen.getByRole("button", { name: look }));
      expect(subject().value, look).toBe("A finance role in Shah Alam");
    }
  });
});
