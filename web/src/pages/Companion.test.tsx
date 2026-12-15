import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { fakeCompanion, ok, renderWithClient } from "../test-utils";
import { STORE_NAME } from "../../companionStore";
import { Companion, COMPANION_LATEST, COMPANION_STORE_LIVE, COMPANION_STORE_NAME, COMPANION_STORE_URL } from "./Companion";

let stop: () => void = () => undefined;
afterEach(() => { stop(); cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("LinkedIn companion page", () => {
  it("shows owners and admins the actions they may turn off for the agency; no one else", async () => {
    const get = vi.spyOn(api, "GET").mockResolvedValue(ok({ actions: [{ action: "connect", off: false, offAt: null }], reads: [], pageLocationsVersion: 1, fixes: [] }));
    renderWithClient(<Companion canManage />);
    expect(await screen.findByRole("heading", { name: "Actions, for everyone in the agency" })).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/v1/companion/actions");
    cleanup();
    get.mockClear();
    renderWithClient(<Companion />);
    expect(screen.queryByRole("heading", { name: "Actions, for everyone in the agency" })).toBeNull();
    expect(get).not.toHaveBeenCalledWith("/v1/companion/actions");
    expect(screen.getByTestId("companion-sturdy").textContent).toContain("Put on a job");
  });

  it("until Google publishes it, offers the download first and says the store is reviewing it", () => {
    render(<Companion storeLive={false} />); // its page is not found before approval (docs/playbooks/chrome-web-store.md)
    expect(screen.queryByRole("link", { name: "Add to Chrome" })).toBeNull();
    expect(screen.getByRole("link", { name: /Download the companion/ }).className).toContain("primary");
    expect(screen.getByText(/Google is reviewing it/)).toBeTruthy();
    expect(screen.getByRole("region", { name: "Install" })).toBeTruthy();
  });

  it("once published, offers the companion from the Chrome Web Store first, under the name Chrome lists it by", () => {
    expect(COMPANION_STORE_LIVE, "published (unlisted) in December 2026").toBe(true);
    render(<Companion />);
    const add = screen.getByRole("link", { name: "Add to Chrome" });
    expect(add.getAttribute("href")).toBe(COMPANION_STORE_URL);
    expect(add.className).toContain("primary");
    expect(COMPANION_STORE_URL).toMatch(/^https:\/\/chromewebstore\.google\.com\/detail\/[a-p]{32}$/);
    // The same item the workflow publishes to (the playbook's CWS_ITEM_ID).
    const playbook = readFileSync("../docs/playbooks/chrome-web-store.md", "utf8"); // tests run in web/
    expect(playbook).toContain(`\`${COMPANION_STORE_URL.split("/").pop() ?? ""}\``);
    expect(add.getAttribute("target")).toBe("_blank");
    expect(COMPANION_STORE_NAME).toBe(STORE_NAME); // the store package's name (web/companionStore.ts)
    expect(screen.getAllByText(/pin/)[0]?.closest("li")?.textContent).toContain(`pin ${STORE_NAME}`);
  });

  it("offers the download, and says when this browser has no companion yet", async () => {
    render(<Companion storeLive={false} />);
    const link = screen.getByRole("link", { name: /Download the companion/ });
    expect(link.getAttribute("href")).toBe("/linkedin-companion.zip");
    expect(link.hasAttribute("download")).toBe(true);
    expect(await screen.findByText("Not connected in this browser yet.", {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText(/Load unpacked/)).toBeTruthy();
  });

  it("names the companion as the browser lists it, and both of its connect buttons", () => {
    const manifest = JSON.parse(readFileSync("../extension/linkedin-companion/manifest.json", "utf8") /* tests run in web/ */) as { name: string };
    render(<Companion storeLive={false} />);
    const pin = screen.getAllByText(/pin/).map((el) => el.closest("li")?.textContent ?? "");
    expect(pin.some((t) => t.includes(`pin ${manifest.name}`)), "the download, loaded by hand").toBe(true); // what chrome://extensions shows
    const connect = screen.getByText(/Sign in to LinkedIn/).closest("li");
    expect(connect?.textContent).toContain("Connect this HyPlug");
    expect(connect?.textContent).toContain("Connect this HiringPlug on an older companion");
  });

  it("says how to connect with a note from the side panel, with limits the recruiter sets, and that LinkedIn may restrict", () => {
    render(<Companion storeLive={false} />);
    const connect = screen.getByTestId("companion-connect").textContent;
    expect(connect).toContain("Connect + note (from 1.16.0)");
    expect(connect).toContain("Connect + fill note");
    expect(connect).toContain("any number you like");
    expect(connect).toContain("LinkedIn may still restrict an account");
  });

  it("says how to bring LinkedIn jobs into Job leads, picked or one ad per click", () => {
    render(<Companion storeLive={false} />);
    const jobs = screen.getByTestId("companion-jobs").textContent;
    expect(jobs).toContain("LinkedIn jobs (from 1.17.0)");
    expect(jobs).toContain("Find on LinkedIn");
    expect(jobs).toContain("save only the jobs you pick");
    expect(jobs).toContain("Save this job ad");
  });

  it("says how to Dock it beside the page, and that a companion from a folder takes 1.14.0 by hand once", () => {
    render(<Companion storeLive={false} />);
    const beside = screen.getByTestId("companion-beside").textContent;
    expect(beside).toContain("then Dock (Open beside the page before 1.16.1).");
    expect(beside).toContain("Undock");
    expect(beside).toContain("updated to 1.14.0 by hand once");
    expect(screen.getByText(/1\.14\.0 to Dock/)).toBeTruthy();
  });

  it("says how to add a LinkedIn profile from the side panel, as a candidate with Source LinkedIn", () => {
    render(<Companion storeLive={false} />);
    const add = screen.getByTestId("companion-add").textContent;
    expect(add).toContain("Add to HyPlug (from 1.15.0)");
    expect(add).toContain("Source LinkedIn");
    expect(add).toContain("not added again");
  });

  it("says it is connected, with its version, when it is up to date", async () => {
    stop = fakeCompanion(() => null, COMPANION_LATEST).stop;
    render(<Companion storeLive={false} />);
    expect(await screen.findByText(`Connected in this browser (version ${COMPANION_LATEST}).`)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Update the companion/ })).toBeNull();
  });

  it("never offers an update to a companion from the Chrome Web Store: Chrome keeps it up to date", async () => {
    stop = fakeCompanion(() => null, "1.10.0", true).stop;
    render(<Companion latest="9.0.0" storeLive={false} />);
    expect(await screen.findByText("Connected in this browser (version 1.10.0, from the Chrome Web Store, which keeps it up to date).")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Update the companion/ })).toBeNull();
    // Nothing to download, unzip or update by hand.
    expect(screen.queryByRole("link", { name: /Download the companion/ })).toBeNull();
    expect(screen.queryByText(/Load unpacked/)).toBeNull();
  });

  it("with the store's and a hand-loaded companion both installed, says to remove the hand-loaded one", async () => {
    document.documentElement.dataset.hyplugCompanions = "folder store"; // as both companions mark the page
    stop = fakeCompanion(() => null, "1.10.1", true).stop;
    render(<Companion storeLive={false} />);
    expect((await screen.findByText(/Two companions are installed/)).textContent).toContain("remove the one loaded from a folder");
    delete document.documentElement.dataset.hyplugCompanions;
  });

  it("asks a companion before self-updating for a new download, one last time", async () => {
    stop = fakeCompanion(() => null, "1.0.3").stop;
    render(<Companion storeLive={false} />);
    expect(await screen.findByText(/version 1.0.3 is old: download it again/)).toBeTruthy();
    expect(screen.getByText(/updates itself/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Update the companion/ })).toBeNull();
  });

  it("once published, opens the hand-loading steps the warning points at, for a companion too old to update itself", async () => {
    stop = fakeCompanion(() => null, "1.0.3").stop;
    const { container } = render(<Companion storeLive />);
    expect(await screen.findByText(/step 6 of loading it by hand/)).toBeTruthy();
    expect(container.querySelector<HTMLDetailsElement>("details.companion-by-hand")?.open).toBe(true);
  });

  it("offers one main action: a companion loaded by hand updates here, Add to Chrome beside it is secondary", async () => {
    stop = fakeCompanion(() => null, "1.4.0").stop;
    const { container } = render(<Companion latest="1.5.0" storeLive />);
    expect(await screen.findByRole("button", { name: /Update the companion/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Add to Chrome" }).className).not.toContain("primary");
    expect(container.querySelectorAll(".pill-btn.primary")).toHaveLength(1);
    expect(screen.getByText(/After adding it, remove the one loaded by hand/)).toBeTruthy();
    expect(container.querySelector<HTMLDetailsElement>("details.companion-by-hand")?.open).toBe(false);
  });

  it("opens the companion's own update page when a newer version is ready", async () => {
    expect(COMPANION_LATEST).toBe(__COMPANION_VERSION__); // the version built with this HyPlug
    const fake = fakeCompanion((action) => (action === "openUpdater" ? { result: true } : null), "1.4.0");
    stop = fake.stop;
    render(<Companion latest="1.5.0" storeLive={false} />);
    expect(await screen.findByText("Connected (version 1.4.0). Version 1.5.0 is ready: update it here.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Update the companion/ }));
    expect(await screen.findByText(/update page opened in a new tab/)).toBeTruthy();
    expect(fake.asked.map((a) => a.action)).toEqual(["openUpdater"]);
  });
});
