import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Permission } from "../../api/client";
import { failure, renderWithClient } from "../../test-utils";
import { TabHiddenContext } from "../tabHidden";
import { bd, job, meeting, serveBriefs, update } from "./briefTestKit";
import { JobBriefs } from "./JobBriefs";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const MAY: Permission[] = ["jobs:read", "jobs:update", "notes:read"];
const rows = () => within(screen.getByRole("list", { name: "Calls tagged Job brief" })).getAllByRole("button").map((b) =>
  `${b.getAttribute("aria-pressed") === "true" ? "used" : "not"} ${/: (.+?) with (.+?),/.exec(b.getAttribute("aria-label") ?? "")?.slice(1).join(" ") ?? ""}`);
const row = (name: RegExp) => screen.getByRole("button", { name });
const itemOf = (name: RegExp) => row(name).closest("li") as HTMLElement;

describe("a job's Job brief tab", () => {
  it("lists the client's calls tagged Job brief, those the job uses first and in full, and uses one by a press anywhere on it", async () => {
    const { at } = serveBriefs([meeting, { ...bd, used: true }, update]);
    const { client } = renderWithClient(<JobBriefs job={job} permissions={MAY} />);
    await screen.findByRole("list", { name: "Calls tagged Job brief" });
    expect(rows()).toEqual(["used Business development call Ravi Kumar", "not Client meeting Mei Tan", "not Update call Mei Tan"]);
    const used = itemOf(/Business development call/), other = itemOf(/Client meeting/);
    expect(within(used).getAllByRole("listitem").map((li) => li.textContent), "read here in full").toEqual(["SAP S/4HANA", "Fluent in Malay"]);
    expect(other.querySelector(".activity-preview")?.textContent).toBe("Roles discussed: Finance Manager, leads six people · Payroll clerk · Next steps: Send two profiles");
    expect(within(other).queryAllByRole("listitem")).toEqual([]);
    expect(within(other).getByRole("link", { name: "Open this call on Mei Tan's page" }).getAttribute("href")).toBe(`#/contacts/${meeting.contact.id}?tab=activity&note=note_meeting`);

    const again = vi.spyOn(client, "invalidateQueries");
    fireEvent.click(within(other).getByText("Mei Tan")); // not only the button at its end
    await waitFor(() => { expect(at.sent).toEqual(["use note_meeting for the job"]); });
    expect(rows(), "nothing moves under the pointer").toEqual(["used Business development call Ravi Kumar", "used Client meeting Mei Tan", "not Update call Mei Tan"]);
    expect(within(other).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Finance Manager, leads six people", "Payroll clerk", "Send two profiles"]);
    expect(within(other).getByText("With Ben Tan"), "who joined").toBeTruthy();
    await waitFor(() => { expect(again.mock.calls.map((c) => c[0]?.queryKey)).toEqual([["job-briefs"], ["suggestions"], ["matches"], ["activity", "job", job.id]]); });
  });

  it("takes a call off again by another press", async () => {
    const { at } = serveBriefs([{ ...meeting, used: true }]);
    renderWithClient(<JobBriefs job={job} permissions={MAY} />);
    await screen.findByText("Used for this job");
    fireEvent.click(row(/Client meeting/));
    expect(await screen.findByText("Use for this job")).toBeTruthy();
    await waitFor(() => { expect(at.sent).toEqual(["drop note_meeting for the job"]); });
  });

  it("puts a call back and says why when it was refused", async () => {
    const { at, get } = serveBriefs([meeting]);
    at.refuse = true;
    renderWithClient(<JobBriefs job={job} permissions={MAY} />);
    const press = await screen.findByRole("button", { name: /Client meeting/ });
    get.mockImplementation((() => Promise.resolve(failure("INTERNAL", "Not now.", undefined, 500))) as never); // nor can the calls be read again
    fireEvent.click(press);
    expect((await screen.findByRole("alert")).textContent).toContain("This call is not tagged Job brief any more.");
    expect(rows()).toEqual(["not Client meeting Mei Tan"]);
  });

  it("sends quick presses one after another, and reads the calls again once after the last", async () => {
    const { at, get } = serveBriefs([meeting, bd]);
    renderWithClient(<JobBriefs job={job} permissions={MAY} />);
    await screen.findByRole("list", { name: "Calls tagged Job brief" });
    let answer: (() => void) | undefined;
    at.until = new Promise((resolve) => { answer = resolve; });
    fireEvent.click(row(/Client meeting/));
    fireEvent.click(row(/Business development call/));
    await waitFor(() => { expect(rows()).toEqual(["used Client meeting Mei Tan", "used Business development call Ravi Kumar"]); });
    fireEvent.click(row(/Client meeting/));
    await waitFor(() => { expect(rows()[0]).toBe("not Client meeting Mei Tan"); });
    expect(at.sent, "the others wait for the first").toEqual(["use note_meeting for the job"]);
    answer?.();
    await waitFor(() => { expect(at.sent).toEqual(["use note_meeting for the job", "use note_bd for the job", "drop note_meeting for the job"]); });
    await waitFor(() => { expect(get).toHaveBeenCalledTimes(2); });
    expect(rows()).toEqual(["not Client meeting Mei Tan", "used Business development call Ravi Kumar"]);
  });

  it("keeps its order while it is open, a call tagged meanwhile on top, and puts those used first once it is left", async () => {
    const { at } = serveBriefs([bd, { ...update, used: true }]);
    const tab = (hidden: boolean) => <TabHiddenContext value={hidden}><JobBriefs job={job} permissions={MAY} /></TabHiddenContext>;
    const { client, rerender } = renderWithClient(tab(false));
    await screen.findByRole("list", { name: "Calls tagged Job brief" });
    expect(rows()).toEqual(["used Update call Mei Tan", "not Business development call Ravi Kumar"]);
    at.calls = [meeting, { ...bd, used: true }, update]; // someone tagged one, and chose another for the job
    await client.invalidateQueries({ queryKey: ["job-briefs"] });
    await waitFor(() => { expect(rows()).toEqual(["not Client meeting Mei Tan", "not Update call Mei Tan", "used Business development call Ravi Kumar"]); });
    rerender(tab(true));
    rerender(tab(false));
    expect(rows()).toEqual(["used Business development call Ravi Kumar", "not Client meeting Mei Tan", "not Update call Mei Tan"]);
  });

  it("says the day a call was held, not the line it was kept with, and that a sensitive one is never read by the AI", async () => {
    serveBriefs([{ ...update, used: true, sensitive: true }, meeting, { ...update, noteId: "note_2" }]);
    renderWithClient(<JobBriefs job={job} permissions={MAY} />);
    expect(await screen.findByText("🔒 A sensitive call: Possible candidates and the fit scores never go by it.")).toBeTruthy();
    const [first, , last] = screen.getAllByRole("listitem").filter((li) => li.querySelector(".brief-row"));
    expect(first?.querySelector(".brief-row-top")?.textContent).toBe("Update call 🔒Mei Tan, HR Manager30 Nov 2026 · Ben Tan");
    expect(last?.querySelector(".activity-preview")?.textContent).toBe("New needs: Someone calm");
  });

  it("is only read by those who may not change the job: the calls it uses", async () => {
    serveBriefs([{ ...meeting, used: true }, bd]);
    renderWithClient(<JobBriefs job={job} permissions={["jobs:read", "notes:read"]} />);
    expect(await screen.findByText("Payroll clerk")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText("Ravi Kumar")).toBeNull();
    cleanup();
    serveBriefs([meeting]);
    renderWithClient(<JobBriefs job={job} permissions={["jobs:read", "notes:read"]} />);
    expect(await screen.findByText("No call is used as this job's brief.")).toBeTruthy();
  });

  it("with no call tagged yet says where to tag one, and leads to the job's contact, or to the client's contacts", async () => {
    serveBriefs([]);
    const { rerender } = renderWithClient(<JobBriefs job={job} permissions={MAY} />);
    expect((await screen.findByText(/No call tagged Job brief yet/)).textContent).toContain("someone at Northwind Trading, press Job brief.");
    expect(screen.getByRole("link").getAttribute("href")).toBe(`#/contacts/${job.contactId ?? ""}?tab=activity`);
    expect(screen.getByRole("link").textContent).toBe("Open Mei Tan's calls");
    rerender(<JobBriefs job={{ ...job, contactId: null, contactName: null }} permissions={MAY} />);
    expect(screen.getByRole("link", { name: "Open their contacts" }).getAttribute("href")).toBe(`#/companies/${job.companyId}?tab=contacts`);
  });
});
