import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { failure, ok, renderWithClient } from "../../test-utils";
import { BringAll } from "./BringAll";
import { ARIF, button, ended, pass, plan, presses, run, section, serve, type Server } from "./bringEveryoneFixtures";
import { dialogsWork } from "./waitingFixtures";

beforeEach(() => { dialogsWork(); vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const show = async (over: Partial<Server> = {}, canStart = true) => {
  const served = serve(over);
  const { client } = renderWithClient(<BringAll canStart={canStart} />);
  await pass(10);
  return { ...served, client };
};
const ask = async (name: string | RegExp = /^Bring in everyone/) => { fireEvent.click(button(name)); await pass(10); return screen.getByRole("dialog"); };
const BUSY = () => failure("JOBADDER_BRING_ALL_BUSY", "Everyone is being brought in already.", {}, 409);

describe("Bring in everyone: offered, asked once, started once", () => {
  it("offers it with how many, asks first, and Cancel and Escape start nothing", async () => {
    const { get } = await show();
    const { sent } = presses(() => ok(run()));
    let dialog = await ask("Bring in everyone (5,995)");
    expect(within(dialog).getByRole("heading").textContent).toBe("Bring in all 5,995 people?");
    expect(get.mock.calls.filter((c) => String(c[0]).endsWith("/plan"))).toHaveLength(2); // counted again as it opens
    expect(document.activeElement?.className).toBe("bring-all-question"); // the text: a second Enter starts nothing
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    dialog = await ask();
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sent()).toEqual([]);
  });

  it("says who joins, whose they are, how long, what it costs, the room and that there is no undo", async () => {
    await show();
    const rows = within(await ask()).getAllByRole("definition").map((d) => d.textContent);
    expect(rows).toEqual([
      "Anyone already in HyPlug (same email, LinkedIn profile or phone, and the same name) is joined to their candidate. The rest become new candidates, with their notes and newest CVs; "
        + "one with the email or phone of someone with another name is also put on Possible duplicates.",
      "Those in HyPlug's Bin are not brought in. Those deleted for good before this update may come back if JobAdder has them: HyPlug kept nothing to know them by.",
      "You (Dana Lim) will own all the new candidates, and HyPlug cannot change many owners at once. If another owner or admin should have them, let them press this button instead.",
      "About 40 minutes, in the background: everyone can keep working. Their CVs are read along the way.",
      "None: no paid AI is used. Nobody is emailed.",
      "About 366 MB of the 10 GB free on HyPlug's server. The 14 nightly backups kept will take about 512 MB more in all.",
      "There is no undo for all of them at once. Try some first: press Cancel, then Bring in all matching (up to 200), and look at a few of them.",
    ]);
    expect(screen.queryByText(/Check their résumés first/)).toBeNull();
  });

  it("asks to check the résumés first, with the way there", async () => {
    await show({ plan: plan({ notChecked: 516, checking: 2, fixesWaiting: 1, cvMinutes: 380 }) });
    const dialog = await ask();
    expect(dialog.textContent).toContain("Check their résumés first. 516 people have résumés the Archive CV check has not read yet, 2 résumés are being read by it now and "
      + "1 person has a fix waiting for your decision. They would come in with the details JobAdder has, wrong names included, and the check cannot fix them afterwards.");
    expect(within(dialog).getByRole("link", { name: "Open the Archive CV check" }).getAttribute("href")).toMatch(/^#\//);
    expect(dialog.textContent).toContain("Reading all their CVs takes longer, about 6 hours 15 minutes: until then search finds people by name and details");
    expect(dialog.textContent).not.toContain("import");
    expect(button("Bring in 5,995 people").disabled).toBe(false);
  });

  it("does not start while an import goes on, and says when the last one was cut short", async () => {
    const { server } = await show({ plan: plan({ importRunning: true }) });
    const { sent } = presses(() => failure("JOBADDER_TRANSFER_BUSY", "JobAdder data is being imported now. Press it again once that is done.", {}, 409));
    let dialog = await ask();
    expect(dialog.textContent).toContain("JobAdder data is being imported now, and people come in before their notes and CVs. This can start once that is done.");
    expect(within(dialog).getByRole("link", { name: "Open JobAdder import" }).getAttribute("href")).toBe("#/settings/jobadder-import");
    expect(button("Bring in 5,995 people").disabled).toBe(true);
    fireEvent.click(button("Cancel"));
    server.plan = plan({ importUnfinished: true });
    dialog = await ask();
    expect(dialog.textContent).toContain("The last JobAdder import stopped before everyone's notes and CVs were in. Run it again first: anyone brought in without theirs stays without them.");
    // One that began after the question opened: the server refuses, and the question says so once.
    server.plan = plan({ importRunning: true });
    fireEvent.click(button("Bring in 5,995 people"));
    await pass(800);
    expect(sent()).toEqual(["bring-all"]);
    expect(dialog.textContent?.match(/is being imported now/g)).toHaveLength(1);
    expect(button("Bring in 5,995 people").disabled).toBe(true);
  });

  it("does not start without room on the server, and warns when the backups kept would not fit", async () => {
    const small = { needBytes: 9.5 * 1024 ** 3, freeBytes: 10 * 1024 ** 3 };
    const { server } = await show({ plan: plan({ ...small, enoughRoom: false }) });
    let dialog = await ask();
    expect(dialog.textContent).toContain("There is not enough room on HyPlug's server: 10 GB is free, this takes about 9.5 GB, and 1.0 GB has to stay free. Make room first.");
    expect(button("Bring in 5,995 people").disabled).toBe(true);
    fireEvent.click(button("Cancel"));
    server.plan = plan({ enoughForBackup: false });
    dialog = await ask();
    expect(dialog.textContent).toContain("The nightly backups would soon not fit on the server: the 14 kept need about 512 MB more. Make room first, or one of the next backups fails.");
    expect(button("Bring in 5,995 people").disabled).toBe(false);
  });

  it("starts once however fast it is pressed, then shows the run, with the keyboard at its heading", async () => {
    await show();
    const { sent } = presses(() => ok(run({ status: "queued", made: 0, joined: 0, refused: 0, left: 5995, filesAdded: 0, cvsWaiting: 0, minutesLeft: null })));
    await ask();
    const yes = button("Bring in 5,995 people");
    act(() => { yes.click(); yes.click(); });
    await pass(800);
    expect(sent()).toEqual(["bring-all"]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("About to start…")).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("Bringing everyone in");
    expect(screen.queryByRole("button", { name: /^Bring in everyone/ })).toBeNull();
  });

  it("shows the other admin's run when they pressed it a moment earlier", async () => {
    const { server } = await show();
    presses(() => { server.run = run({ startedBy: ARIF, runsAs: ARIF }); return BUSY(); });
    await ask();
    fireEvent.click(button("Bring in 5,995 people"));
    await pass(800);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Arif Rahman pressed it just before you: this is the same run.")).toBeTruthy();
    expect(section()?.textContent).toContain("Arif Rahman owns the new candidates.");
    expect(document.activeElement?.textContent).toBe("Bringing everyone in");
  });

  it("closes the question when a colleague's run shows up while it is open, for good", async () => {
    const { server } = await show();
    await ask();
    server.run = run({ startedBy: ARIF, runsAs: ARIF });
    await pass(20_100);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("progressbar")).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("Bringing everyone in");
    server.run = ended();
    server.plan = plan({ people: 7 });
    await pass(3100);
    expect(button("Bring in everyone (7)")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says so when HyPlug does not answer, and lets them press again", async () => {
    await show();
    const { sent } = presses(() => { throw new TypeError("Failed to fetch"); });
    await ask();
    fireEvent.click(button("Bring in 5,995 people"));
    await pass(800);
    expect(screen.getByRole("alert").textContent).toContain("HyPlug did not answer. Check your connection");
    fireEvent.click(button("Bring in 5,995 people"));
    await pass(800);
    expect(sent()).toHaveLength(2);
  });
});

describe("Bring in everyone: who and how many", () => {
  it("is worded for one person", async () => {
    await show({ plan: plan({ people: 1, withResume: 0, notChecked: 0, minutes: 1 }) });
    const dialog = await ask("Bring in everyone (1)");
    expect(within(dialog).getByRole("heading").textContent).toBe("Bring in the 1 person left?");
    expect(dialog.textContent).toContain("There is no undo for all of them at once.");
    expect(dialog.textContent).not.toContain("Try some first");
    expect(button("Bring in 1 person")).toBeTruthy();
  });

  it("shows nothing when no one is left and it never ran, and says so after a run", async () => {
    const { server, client } = await show({ plan: plan({ people: 0 }) });
    expect(section()).toBeNull();
    server.run = ended({ refused: 0, total: 5988 });
    await act(async () => { await client.invalidateQueries(); });
    await pass(10);
    expect(screen.getByText("Done: all 5,988 people came into HyPlug.", { selector: "b" })).toBeTruthy();
    expect(screen.getByText("No one is left in the archive.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Bring in everyone/ })).toBeNull();
  });

  it("does not offer it to a role that may not add candidates, which still sees a run", async () => {
    const { server, get, client } = await show({}, false);
    expect(section()).toBeNull();
    expect(get.mock.calls.map((c) => c[0])).not.toContain("/v1/jobadder/bring-all/plan");
    server.run = run();
    await act(async () => { await client.invalidateQueries(); });
    await pass(10);
    expect(screen.getByRole("progressbar")).toBeTruthy();
  });

  it("asks again when the first look failed", async () => {
    const { get } = serve();
    get.mockResolvedValueOnce(failure("INTERNAL", "Something went wrong.", {}, 500));
    renderWithClient(<BringAll canStart />);
    await pass(10);
    fireEvent.click(button("Try again"));
    await pass(10);
    expect(button("Bring in everyone (5,995)")).toBeTruthy();
  });
});
