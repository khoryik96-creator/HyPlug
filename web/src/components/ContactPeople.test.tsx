// Search LinkedIn for the contact (1.295.0): the people LinkedIn finds at the
// company chosen are listed in the form, to pick the right one, as a company's
// search lists the companies found.
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Contact } from "../api/client";
import { allOfLinkedin, box, change, closeForm, companion, DANA, DANA_TWO, FARAH, form, found, names, person, rows, search, serve, serveLate } from "./contactPeopleTestKit";

afterEach(closeForm);

describe("Search LinkedIn for the contact: the people found, in the form", () => {
  it("lists those at the company, the name typed first, and the one picked fills in the form", async () => {
    serve();
    const fake = companion({});
    const post = vi.spyOn(api, "POST"), opened = vi.spyOn(window, "open");
    form();
    change("First name", "Dana");
    change("Last name", "Lim");
    expect(await screen.findByText(/The people LinkedIn finds at Northwind Trading Sdn Bhd are listed here/)).toBeTruthy();
    fireEvent.keyDown(box("Search LinkedIn for the contact"), { key: "Enter" });

    const list = await found();
    // Farah is found for what stands on her profile, not for her name: last.
    expect(rows(list)).toEqual(["Dana LimHR Manager at Northwind Trading · Kuala Lumpur", "Dana Lim Mei LingTalent Lead · Penang", "Farah AzizWorked with Dana · Kuala Lumpur"]);
    expect(screen.getByText("Found on LinkedIn for “Dana Lim” at Northwind Trading: pick the right one.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Not this company?" })).toBeNull(); // its page is the one in HyPlug
    expect(allOfLinkedin().getAttribute("href")).toBe("https://www.linkedin.com/search/results/people/?keywords=Dana+Lim+Northwind+Trading");
    // LinkedIn was asked once, by the number HyPlug keeps for the company; nothing was opened or saved.
    expect(fake.asked.map((a) => a.action)).toEqual(["peoplePage"]);
    expect(fake.asked[0]?.args).toMatchObject({ company_id: "1234567", company_name: "Northwind Trading", query: "Dana Lim", page: 1 });
    expect(opened).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();

    fireEvent.click(list.getByRole("button", { name: /HR Manager at/ }));
    expect(box("LinkedIn profile").value).toBe(DANA.url);
    await waitFor(() => { expect(box("Job title").value).toBe("HR Manager"); }, { timeout: 3000 }); // read from their profile
    expect(names()).toEqual(["Dana", "Lim"]);
    // The one picked alone, so the boxes are in sight again.
    expect((await found()).getAllByRole("button", { pressed: true }).map((b) => b.textContent)).toEqual([rows(await found())[0]]);
    expect(screen.queryByText(/pick the right one|Not there\?/)).toBeNull();
  });

  it("another one picked replaces what the first one filled in; what was typed stays", async () => {
    serve();
    companion({});
    form();
    change("Email", "dana.lim@example.com");
    await search("dana");
    const pick = async (whom: RegExp) => {
      const more = screen.queryByRole("button", { name: "Show 2 more" }); // the others, folded once one is picked
      if (more) fireEvent.click(more);
      fireEvent.click((await found()).getByRole("button", { name: whom }));
    };
    await pick(/Mei Ling/);
    expect(names()).toEqual(["Dana Lim Mei", "Ling"]); // at once, before the profile is read
    await waitFor(() => { expect(box("Job title").value).toBe("Head of Talent"); }, { timeout: 3000 });
    expect(rows(await found())).toHaveLength(1);
    await pick(/HR Manager at/);
    expect(names()).toEqual(["Dana", "Lim"]);
    expect(box("Job title").value).toBe(""); // not the other one's
    expect(screen.queryByText(/LinkedIn: /)).toBeNull(); // nor what LinkedIn says of them, while this one is read
    await waitFor(() => { expect(box("Job title").value).toBe("HR Manager"); }, { timeout: 3000 });
    change("Job title", "HR Business Partner");
    await pick(/Mei Ling/);
    await waitFor(() => { expect(screen.getByText(/Head of Talent/)).toBeTruthy(); }, { timeout: 3000 });
    expect(box("Job title").value).toBe("HR Business Partner");
    expect(box("Email").value).toBe("dana.lim@example.com");
  });

  it("a name typed to search by goes with the person it was for, once another is picked", async () => {
    serve();
    companion({});
    form();
    change("First name", "Dana");
    await screen.findByText(/are listed here/);
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    fireEvent.click((await found()).getByRole("button", { name: /Mei Ling/ }));
    expect(names()).toEqual(["Dana", "Lim Mei Ling"]);
    await waitFor(() => { expect(box("Job title").value).toBe("Head of Talent"); }, { timeout: 3000 });
    expect(names()).toEqual(["Dana", "Lim Mei Ling"]);
    fireEvent.click(screen.getByRole("button", { name: "Show 2 more" }));
    fireEvent.click((await found()).getByRole("button", { name: /Farah/ }));
    expect(names()).toEqual(["Farah", "Aziz"]);
  });

  it("Enter that ends a Chinese word typed by its sound searches nothing", async () => {
    serve();
    const fake = companion({}), opened = vi.spyOn(window, "open").mockReturnValue(null);
    form();
    await screen.findByText(/are listed here/);
    change("Search LinkedIn for the contact", "lin");
    fireEvent.keyDown(box("Search LinkedIn for the contact"), { key: "Enter", isComposing: true });
    await new Promise((r) => { setTimeout(r, 30); });
    expect(fake.asked).toEqual([]);
    expect(opened).not.toHaveBeenCalled();
    fireEvent.keyDown(box("Search LinkedIn for the contact"), { key: "Enter" });
    expect(rows(await found())).toHaveLength(3);
  });

  it.each<[string, () => void]>([
    ["the form closed", () => { cleanup(); }],
    ["another name typed", () => { change("Search LinkedIn for the contact", "Farah"); }],
    ["their profile pasted", () => { change("LinkedIn profile", FARAH.url); }],
  ])("given up while HyPlug itself still looks up the company (%s), LinkedIn is opened for nobody", async (_, giveUp) => {
    const come = serveLate();
    const fake = companion({ profile: () => null });
    form();
    await search("Dana");
    giveUp();
    come();
    await new Promise((r) => { setTimeout(r, 50); });
    expect(fake.asked.filter((a) => a.action === "peoplePage")).toEqual([]);
  });

  it("another name searched for meanwhile: only that one is looked for", async () => {
    const come = serveLate();
    const fake = companion({});
    form();
    await search("Dana");
    await search("Farah");
    come();
    expect(rows(await found())[0]).toContain("Farah Aziz");
    expect(fake.asked.map((a) => [a.action, a.args.query])).toEqual([["peoplePage", "Farah"]]);
  });

  it("five at first, the rest on a click", async () => {
    serve();
    companion({ peoplePage: () => ({ result: { people: ["a", "b", "c", "d", "e", "f", "g"].map((x) => person(`dana-${x}`, `Dana ${x.toUpperCase()}`)), has_next: true } }) });
    form();
    await search("dana");
    expect(rows(await found())).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: "Show 2 more" }));
    expect(rows(await found())).toHaveLength(7);
    expect(screen.queryByRole("button", { name: /more$/ })).toBeNull();
  });

  it("says when LinkedIn finds nobody there, with its own search beside it, and another name is looked for anew", async () => {
    serve();
    companion({ peoplePage: () => ({ result: { people: [], has_next: false } }) });
    form();
    await search("Dana Lim");
    expect(await screen.findByText("HyPlug found nobody by this name at this company on LinkedIn.", undefined, { timeout: 3000 })).toBeTruthy();
    expect(allOfLinkedin()).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fill it in by hand" }));
    expect(document.activeElement).toBe(box("First name"));
    expect(screen.queryByText(/found nobody/)).toBeNull();
    change("Search LinkedIn for the contact", "Dana");
    await waitFor(() => { expect(screen.queryByRole("link", { name: "Search all of LinkedIn" })).toBeNull(); });
  });

  it("says LinkedIn is slow, and a profile pasted meanwhile ends the search", async () => {
    serve();
    const fake = companion({ peoplePage: () => null });
    form();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await search("Dana Lim");
    await waitFor(() => { expect(fake.asked.map((a) => a.action)).toEqual(["peoplePage"]); });
    expect(screen.getByRole("button", { name: "Searching…" }).hasAttribute("disabled")).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(10_500); });
    expect(screen.getByText("LinkedIn is slow just now.")).toBeTruthy();
    change("LinkedIn profile", FARAH.url);
    await waitFor(() => { expect(screen.getByRole("button", { name: "Search" })).toBeTruthy(); });
    expect(screen.queryByText("LinkedIn is slow just now.")).toBeNull();
    await waitFor(() => { expect(fake.asked.map((a) => a.action)).toEqual(["peoplePage", "cancel", "profile"]); }, { timeout: 3000 });
  });

  it("editing a contact without a profile: picking one puts it in the LinkedIn box, and nothing else changes", async () => {
    serve();
    const fake = companion({});
    form({ id: "cont_1", version: 3, companyId: "comp_1", companyName: "Northwind Trading Sdn Bhd", firstName: "Dana", lastName: "Lim", title: null, linkedinUrl: null,
      email: null, phone: null, mobile: null, role: null, notes: null, status: "active" } as Contact);
    expect(await screen.findByText(/pick the right one, then Save\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    fireEvent.click((await found()).getByRole("button", { name: /Mei Ling/ }));
    expect(box("LinkedIn").value).toBe(DANA_TWO.url);
    expect(names()).toEqual(["Dana", "Lim"]);
    expect(fake.asked.map((a) => a.action)).toEqual(["peoplePage"]);
  });

  it("without a company, the companion, or a new enough one, opens LinkedIn's own search in a new tab as before", async () => {
    serve();
    companion({}, "1.23.3");
    form();
    change("First name", "Dana");
    expect((await screen.findByRole("link", { name: "Update the LinkedIn companion" })).getAttribute("href")).toBe("#/companion");
    expect(screen.getByRole("link", { name: "Search" }).getAttribute("target")).toBe("_blank");
    cleanup();

    companion({});
    form(null, null);
    change("First name", "Dana");
    expect(await screen.findByText(/Choose their company to see the people LinkedIn finds right here/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Search" }).getAttribute("href")).toBe("https://www.linkedin.com/search/results/people/?keywords=Dana");
  });
});
