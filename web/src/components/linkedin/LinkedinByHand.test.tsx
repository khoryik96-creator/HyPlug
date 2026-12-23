// The one message for "LinkedIn could not do it": what it says for each case,
// and where its button takes the person.
import { readFileSync } from "node:fs";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { LinkedinWhat, LinkedinWhy } from "./byHandWords";
import { LINKEDIN_PAGE_BOX, LinkedinByHand } from "./LinkedinByHand";

afterEach(cleanup);

const show = (why: LinkedinWhy | null, error: unknown = null, what: LinkedinWhat = "find") => {
  cleanup();
  const on = { onHand: vi.fn(), onRetry: vi.fn(), onStop: vi.fn() };
  render(<LinkedinByHand what={what} why={why} error={error} {...on} />);
  return { ...on, says: document.querySelector(".by-hand p")?.textContent ?? "" };
};
const JARGON = /operation|did not answer|companion did|error|timeout|undefined/i;

describe("what is said when LinkedIn could not do it", () => {
  it("in plain words, never the companion's own, with by hand first and Try again second", () => {
    const { says, onRetry } = show("failed", new Error("The LinkedIn companion did not answer. Check the LinkedIn tab, then try again."));
    expect(says).toBe("LinkedIn could not look this company up just now. You can fill it in by hand: nothing you typed is lost.");
    expect(screen.queryByRole("alert"), "calm: not an error in red").toBeNull();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Fill it in by hand", "Try again"]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    for (const what of ["find", "company", "contact", "candidate"] as const) {
      for (const why of ["slow", "failed", "none", "missing", "old"] as const) expect(show(why, new Error("LinkedIn did not finish loading. Check again."), what).says).not.toMatch(JARGON);
    }
  });

  it("gives a reason only when they can do something about it, in one short sentence", () => {
    expect(show("failed", new Error("LinkedIn needs you to sign in or complete a check. Nothing was read.")).says).toContain("first sign in to it (or pass its check) in another tab.");
    expect(show("failed", new Error("The companion is busy with another check. Wait for it, or stop it.")).says).toContain("busy with another check: try again once it is done.");
    expect(show("failed", new Error("The companion was reloaded. Refresh this page.")).says).toContain("refresh this page");
    expect(show("failed", new Error("LinkedIn did not finish loading. Check again.")).says).toMatch(/nothing you typed is lost\.$/);
  });

  it("says to sign in only when LinkedIn asks for it, and to check it when that may be why", () => {
    // The companion's own words, as its files have them now.
    const files = ["worker.js", "readtab.js", "companyreads.js", "reader.js", "company.js", "pdf.js"].map((f) => readFileSync(`../extension/linkedin-companion/${f}`, "utf8")).join("\n"); // tests run in web/
    const said = (starts: string) => {
      const all = [...new Set([...files.matchAll(/'(LinkedIn [^'\n]+|The LinkedIn tab [^'\n]+)'/g)].map((m) => m[1] ?? "").filter((m) => m.startsWith(starts)))];
      expect(all.length, starts).toBeGreaterThan(0);
      return all.map((m) => show("failed", new Error(m), "company").says);
    };
    for (const says of [...said("LinkedIn needs you to sign in or complete a check."), ...said("LinkedIn needs a verification check.")]) expect(says).toContain("To try LinkedIn again, first sign in to it (or pass its check)");
    for (const says of [...said("LinkedIn is showing a sign-in, access or usage restriction."), ...said("LinkedIn is showing an access or usage restriction.")]) {
      expect(says, "signed in, their limit reached").toContain("may be limiting you for now");
      expect(says).not.toContain("first sign in");
    }
    for (const says of [...said("LinkedIn needs you to sign in, or the profile or company could not be confirmed."), ...said("The LinkedIn tab was changed or closed.")]) {
      expect(says, "signed out, LinkedIn moves the tab to its sign-in page").toMatch(/ Check that you are signed in to LinkedIn, then try again\.$/);
    }
  });

  it("no company by that name: said as that, not as a failure, and nothing to try again the same way", () => {
    const { says } = show("failed", new Error("LinkedIn showed no company page for this name. Paste its LinkedIn page instead."));
    expect(says).toBe("LinkedIn found no company by this name. Try another spelling, or fill it in by hand: nothing you typed is lost.");
    expect(show("none").says).toBe(says);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("no companion, or too old a one: by hand first, setting it up second", () => {
    for (const [why, link, error] of [["missing", "Set up the companion", null], ["old", "Update the companion", null],
      ["failed", "Update the companion", new Error("The companion does not know this action. Update it.")]] as const) {
      show(why, error);
      const ways = [...document.querySelectorAll(".by-hand-ways > *")].map((el) => el.textContent);
      expect(ways, why).toEqual(["Fill it in by hand", link]);
      expect(screen.getByRole("link", { name: link }).getAttribute("href")).toBe("#/companion");
    }
  });

  it("slow: they can go on meanwhile, or stop it; and nothing at all when there is nothing to say", () => {
    const { says, onStop } = show("slow");
    expect(says).toBe("LinkedIn is slow just now. You can go on typing meanwhile: nothing you type is replaced.");
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onStop).toHaveBeenCalledTimes(1);
    show(null);
    expect(document.querySelector(".by-hand")).toBeNull();
  });
});

describe("Fill it in by hand", () => {
  const form = (name: string, site: string, shut = true) => render(
    <form>
      <input type="search" aria-label="Find" />
      <LinkedinByHand what="find" why="failed" onHand={() => undefined} />
      <input aria-label="Name" defaultValue={name} />
      <select aria-label="Type" defaultValue="client"><option value="client">Client</option></select>
      <input aria-label="Website" defaultValue={site} />
      <details open={!shut}><summary>More details</summary><input aria-label="City" /></details>
      <button type="submit">Add company</button>
    </form>,
  );
  const press = () => { fireEvent.click(screen.getByRole("button", { name: "Fill it in by hand" })); return document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent; };

  it("skips the box for the LinkedIn page after a search found none; every other box filled, the form's button", () => {
    const show = (disabled: boolean) => {
      cleanup();
      render(<form>
        <LinkedinByHand what="find" why="none" onHand={() => undefined} />
        <input aria-label="LinkedIn page" {...LINKEDIN_PAGE_BOX} />
        <input type="search" aria-label="Search industries" />
        <button type="submit" disabled={disabled}>Add and link</button>
      </form>);
    };
    show(false);
    expect(press()).toBe("Add and link");
    show(true);
    expect(press(), "an industry is still to be chosen").toBe("Search industries");
  });
  it("puts the cursor in the form's first empty box, never the search box", () => {
    form("", "");
    expect(press()).toBe("Name");
    cleanup();
    form("Northwind Trading", "");
    expect(press()).toBe("Website");
    expect(document.querySelector("details")?.open, "More details only when needed").toBe(false);
  });

  it("opens More details when every box in sight is filled", () => {
    form("Northwind Trading", "northwind.example.com");
    expect(press()).toBe("City");
    expect(document.querySelector("details")?.open).toBe(true);
  });
});
