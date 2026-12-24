import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { candidatesKey } from "../../api/keys";
import { failure, ok, renderWithClient } from "../../test-utils";
import { BringAll } from "./BringAll";
import { aboutTime, bringPlanKey, bringRunKey, lookAgain, room } from "./bringEveryone";
import { ARIF, button, DANA, ended, pass, paused, plan, presses, REFUSED, run, section, serve, type Server } from "./bringEveryoneFixtures";
import { dialogsWork } from "./waitingFixtures";

beforeEach(() => { dialogsWork(); vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const show = async (over: Partial<Server> = {}, canStart = true) => {
  const served = serve({ run: run(), ...over });
  const { client } = renderWithClient(<BringAll canStart={canStart} />);
  await pass(10);
  return { ...served, client };
};
const ENDED = () => failure("JOBADDER_BRING_ALL_ENDED", "It is over already.", {}, 409);

describe("Bring in everyone: how far it is", () => {
  it("says x of y, made, joined, not brought in, the time left, the CVs and whose they are, and keeps up", async () => {
    const { server } = await show();
    const text = () => section()?.textContent ?? "";
    expect(text()).toContain("2,353 of 5,995 people done (39%)");
    expect(within(screen.getByRole("list", { name: "So far" })).getAllByRole("listitem").map((l) => l.textContent))
      .toEqual(["2,205 new candidates", "141 joined to a candidate already here", "7 not brought in"]);
    expect(text()).toContain("About 25 minutes left.");
    expect(text()).toContain("4 of their 509 CVs read so far. Until a CV is read, its person is found by name and details, not by the words in it.");
    expect(text()).toMatch(/Started by you on Wed, 23 Dec 2026, \d\d:42\. You own the new candidates\. You can close this page or keep working: it goes on by itself, also after HyPlug is updated\./);
    expect(screen.getByRole("status").textContent).toBe("Bringing everyone in: 30% done."); // read aloud at each tenth only
    server.run = run({ made: 3205, left: 2642, updatedAt: new Date().toISOString() });
    await pass(3100);
    expect(text()).toContain("3,353 of 5,995 people done (55%)");
  });

  it("says what it waits for, and when nothing moves for minutes", async () => {
    const { server } = await show({ run: run({ waitingFor: "scanner" }) });
    expect(section()?.textContent).toContain("Waiting for the virus scanner to answer.");
    server.run = run({ waitingFor: "batch" });
    await pass(3100);
    expect(section()?.textContent).toContain("a colleague is bringing some people in, and theirs go first");
    server.run = run({ waitingFor: "import", updatedAt: new Date(Date.now() - 12 * 60_000).toISOString() });
    await pass(3100);
    expect(section()?.textContent).toContain("Waiting for a JobAdder import to put everyone's notes and CVs in. It goes on by itself after that.");
    expect(section()?.textContent).not.toContain("No one came in for");
    server.run = run({ updatedAt: new Date(Date.now() - 12 * 60_000).toISOString() });
    await pass(3100);
    expect(section()?.textContent).toContain("No one came in for 10 minutes: other work goes first, or HyPlug's background work has stopped.");
    expect(screen.getByRole("link", { name: "Settings › System" }).getAttribute("href")).toBe("#/system");
  });

  it("says when HyPlug cannot be reached, and catches up by itself", async () => {
    const { server, get } = await show();
    get.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await pass(3100);
    expect(section()?.textContent).toContain("HyPlug cannot be reached just now, so these numbers may be old. Nothing is lost: it goes on by itself.");
    server.run = ended();
    await pass(3100);
    expect(section()?.textContent).not.toContain("cannot be reached");
    expect(screen.getByText("Done: 5,988 of 5,995 people came into HyPlug.", { selector: "b" })).toBeTruthy();
  });

  it("reads the lists again once it ends", async () => {
    const { server, client } = await show();
    client.setQueryData(candidatesKey, { items: [] });
    const again = vi.spyOn(client, "invalidateQueries");
    server.run = ended();
    server.plan = plan({ people: 7 });
    await pass(3100);
    expect(again.mock.calls.map((c) => c[0]?.queryKey)).toContainEqual(candidatesKey);
    expect(client.getQueryData(bringPlanKey)).toMatchObject({ people: 7 });
    expect(client.getQueryData(bringRunKey)).toMatchObject({ status: "done" });
    expect(button("Bring in everyone (7)")).toBeTruthy();
  });
});

describe("Bring in everyone: Pause, Go on and Stop", () => {
  it("pauses once on a double click, and does not go on again by it", async () => {
    const { server } = await show();
    const { sent } = presses((what) => { server.run = what === "pause" ? paused() : run(); return ok(server.run); });
    const pause = button("Pause");
    act(() => { pause.click(); pause.click(); });
    await pass(300);
    fireEvent.click(button("Pausing…"));
    await pass(800);
    expect(sent()).toEqual(["pause"]);
    expect(screen.getByText("Paused by you")).toBeTruthy();
    fireEvent.click(button("Go on"));
    await pass(800);
    expect(sent()).toEqual(["pause", "resume"]);
    expect(button("Pause")).toBeTruthy();
  });

  it("tells another admin that the new candidates are theirs once they go on with it", async () => {
    const { server } = await show({ run: paused({ startedBy: { ...DANA, you: false }, runsAs: { ...DANA, you: false }, pausedBy: { ...DANA, you: false } }) });
    expect(screen.getByText("Paused by Dana Lim")).toBeTruthy();
    expect(screen.getByText("If you press Go on, the new candidates from then on are yours.")).toBeTruthy();
    presses(() => { server.run = run({ startedBy: { ...DANA, you: false }, runsAs: { ...ARIF, you: true }, owners: [{ person: { ...DANA, you: false }, made: 2205 }] }); return ok(server.run); });
    fireEvent.click(button("Go on"));
    await pass(800);
    expect(section()?.textContent).toContain("Dana Lim owns 2,205 of the new candidates. Those from now on are yours.");
  });

  // Dana started it, Arif went on with it, and Dana again: both own some, whoever it runs as now.
  it("names everyone who owns some of them, also once it is over", async () => {
    const owners = [{ person: DANA, made: 4112 }, { person: ARIF, made: 1114 }];
    const { server } = await show({ run: run({ made: 5226, left: 621, owners }) });
    expect(section()?.textContent).toContain("You own 4,112 of the new candidates, Arif Rahman 1,114. Those from now on are yours.");
    server.run = ended({ made: 5737, owners: [{ person: ARIF, made: 4623 }, { person: DANA, made: 1114 }] });
    await pass(3100);
    expect(section()?.textContent).toContain("Arif Rahman owns 4,623 of the new candidates, you 1,114.");
    expect(section()?.textContent).not.toContain("own the new candidates");
  });

  it("says why it paused by itself, and leaves going on to those who may add candidates", async () => {
    await show({ run: paused({ pausedBy: null, pausedWhy: "disk", pausedMessage: "HyPlug's server is almost full. Make room, then press Go on." }) }, false);
    expect(screen.getByText("HyPlug's server is almost full. Make room, then press Go on.")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Paused. HyPlug's server is almost full. Make room, then press Go on.");
    expect(screen.queryByRole("button", { name: "Go on" })).toBeNull();
    expect(screen.getByText("Someone whose role may add candidates can go on with it.")).toBeTruthy();
    expect(button("Stop…")).toBeTruthy();
  });

  it("asks once before stopping, and says what stays where", async () => {
    const { server } = await show();
    const { sent } = presses(() => { server.run = ended({ status: "stopped", made: 2205, joined: 141, left: 3642, endedBy: DANA }); return ok(server.run); });
    fireEvent.click(button("Stop…"));
    let dialog = screen.getByRole("dialog", { name: "Stop bringing everyone in?" });
    expect(dialog.textContent).toContain("The 2,346 brought in so far stay in HyPlug. 3,642 people are left: they stay in the archive, and you can press Bring in everyone again later.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(sent()).toEqual([]);
    fireEvent.click(button("Stop…"));
    dialog = screen.getByRole("dialog");
    const stop = within(dialog).getByRole("button", { name: "Stop" });
    act(() => { stop.click(); stop.click(); });
    await pass(800);
    expect(sent()).toEqual(["stop"]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Stopped by you after 2,353 of 5,995 people. Those brought in stay in HyPlug; the others are still in the archive.", { selector: "b" })).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("Bring in everyone");
  });

  it("shows how it ended when it was over before the press arrived", async () => {
    const { server } = await show();
    presses(() => { server.run = ended(); return ENDED(); });
    fireEvent.click(button("Pause"));
    await pass(800);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Done: 5,988 of 5,995 people came into HyPlug.", { selector: "b" })).toBeTruthy();
  });

  it("says when a press got no answer", async () => {
    await show();
    presses(() => { throw new TypeError("Failed to fetch"); });
    fireEvent.click(button("Pause"));
    await pass(800);
    expect(screen.getByRole("alert").textContent).toContain("HyPlug did not answer.");
    expect(button("Pause")).toBeTruthy();
  });
});

describe("Bring in everyone: who was not brought in", () => {
  it("says who may be someone already here, and where the CVs are that did not come along", async () => {
    const { server } = await show({ run: ended({ toReview: 1240, resumesLeft: 1 }) });
    expect(section()?.textContent).toContain("1,240 new candidates have the email or phone of someone with another name: see Possible duplicates.");
    expect(screen.getByRole("link", { name: "Possible duplicates" }).getAttribute("href")).toBe("#/candidates/duplicates");
    expect(section()?.textContent).toContain("1 older or very large CV did not come along: a candidate keeps the newest four. The CV tab of the candidate says where the others are.");
    server.run = ended();
    await pass(20_100);
    expect(section()?.textContent).not.toMatch(/Possible duplicates|did not come along/);
  });

  it("keeps the totals and lists them with why, a page at a time, with the way to each", async () => {
    await show({ run: ended({ made: 5684, refused: 60 }), refused: REFUSED });
    const list = screen.getByRole("list", { name: "Not brought in" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(20);
    expect(within(list).getAllByRole("listitem")[0]?.textContent).toBe("Farah Aziz: Another candidate already has this email. See the candidate");
    expect(within(list).getByRole("link", { name: "Farah Aziz" }).getAttribute("href")).toBe(`#/jobadder/${REFUSED[0]?.personId ?? ""}`);
    expect(within(list).getByRole("link", { name: "See the candidate" }).getAttribute("href")).toBe(`#/candidates/${REFUSED[0]?.candidateId ?? ""}`);
    expect(screen.getByText("20 of 60 shown")).toBeTruthy();
    fireEvent.click(button("Show more"));
    await pass(10);
    expect(within(list).getAllByRole("listitem")).toHaveLength(60);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("reads them during the run only once opened, and again as more are refused", async () => {
    const { server, get } = await show({ refused: REFUSED.slice(0, 7) });
    const asked = () => get.mock.calls.filter((c) => String(c[0]).endsWith("/refused")).length;
    expect(asked()).toBe(0);
    const details = screen.getByText("Who was not brought in, and why (7)").closest("details") as HTMLDetailsElement;
    details.open = true;
    await pass(10);
    expect(within(screen.getByRole("list", { name: "Not brought in" })).getAllByRole("listitem")).toHaveLength(7);
    server.run = run({ refused: 9 });
    server.refused = REFUSED.slice(0, 9);
    await pass(3100);
    expect(within(screen.getByRole("list", { name: "Not brought in" })).getAllByRole("listitem")).toHaveLength(9);
  });
});

describe("Bring in everyone: its numbers in words", () => {
  it.each([[0, "about a minute"], [7, "about 7 minutes"], [58, "about 1 hour"], [135, "about 2 hours 15 minutes"], [380, "about 6 hours 15 minutes"], [1300, "about 22 hours"], [4300, "about 3 days"]])(
    "says %i minutes as %s", (minutes, says) => { expect(aboutTime(minutes)).toBe(says); });
  it.each([[0, "1 MB"], [850 * 1024 ** 2, "850 MB"], [9.24 * 1024 ** 3, "9.2 GB"], [140 * 1024 ** 3, "140 GB"]])(
    "says %i bytes as %s", (bytes, says) => { expect(room(bytes)).toBe(says); });
  it("looks again often while it goes, less while paused or over", () => {
    expect([run(), paused(), ended(), null].map(lookAgain)).toEqual([3000, 10_000, 20_000, 20_000]);
  });
});
