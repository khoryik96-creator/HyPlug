// A Find HR search going on keeps its page (on the Find HR tab) when you go
// to another record: its company's tab is orange meanwhile, green once it
// ends unseen, and closing that tab stops the search (1.204.0).
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import * as companion from "../companion";
import { ok, renderWithClient } from "../test-utils";
import { FINDING, FindHR } from "./FindHR";
import { company, scan, serve, withDialogs } from "./findHRFixtures";
import { activeRuns } from "./findHrRun";
import { FINISHED_BUSY, forgetPages, useKeptPages } from "./keptPages";
import { PageSlots } from "./PageSlots";

withDialogs();
afterEach(() => { cleanup(); vi.restoreAllMocks(); forgetPages(); activeRuns.clear(); });

const PAGE = `#/companies/${company.id}`;
const stopped = { ...scan, status: "stopped" as const, next: { query: 0, page: 3 }, pagesRead: 2, error: "LinkedIn did not finish loading" };

function Pages() {
  const [shown, setShown] = useState(PAGE);
  const kept = useKeptPages();
  return (
    <>
      <button type="button" onClick={() => { setShown("#/jobs/jo_1"); }}>Elsewhere</button>
      <output data-testid="kept">{kept.map((k) => `${k.why}:${k.tone}`).join("|")}</output>
      <PageSlots shown={shown} render={(k) => (k === PAGE ? <FindHR company={company} canCreate canUseApollo={false} /> : <p>Job page</p>)} />
    </>
  );
}

describe("Find HR, gone elsewhere while it searches", () => {
  it("keeps its page, marked busy, until the search ends; then it is finished unseen", async () => {
    serve();
    vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok({ scan: stopped }))) as never);
    let read: (page: unknown) => void = () => undefined;
    vi.spyOn(companion, "companionCall").mockImplementation(((action: string) => (action === "peoplePage"
      ? new Promise((r) => { read = r; }) : Promise.resolve({}))));
    vi.spyOn(api, "POST").mockResolvedValue(ok({ ...scan, status: "done" }));
    renderWithClient(<Pages />);
    fireEvent.click(await screen.findByRole("button", { name: "Resume" }));
    await waitFor(() => { expect(screen.getByTestId("kept").textContent).toBe(`${FINDING}:busy`); });

    fireEvent.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(screen.getByText("Job page")).toBeTruthy();
    expect(document.querySelector(".page-slot[hidden] .find-hr"), "kept as it was left, on Find HR").not.toBeNull();

    await act(async () => { read({ people: [], has_next: false }); await Promise.resolve(); });
    await waitFor(() => { expect(screen.getByTestId("kept").textContent).toBe(`${FINISHED_BUSY}:busy`); });
  });

  it("lets go of a page shown when its search ends, and stops the search when the page is given up", async () => {
    serve();
    vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok({ scan: stopped }))) as never);
    const call = vi.spyOn(companion, "companionCall").mockImplementation(((action: string) => (action === "peoplePage"
      ? new Promise(() => undefined) : Promise.resolve({}))));
    renderWithClient(<Pages />);
    fireEvent.click(await screen.findByRole("button", { name: "Resume" }));
    await waitFor(() => { expect(screen.getByTestId("kept").textContent).toBe(`${FINDING}:busy`); });
    const { dropPages } = await import("./keptPages");
    act(() => { dropPages([PAGE]); });
    expect(call.mock.calls.map((c) => c[0])).toContain("cancel"); // the companion stops reading
    expect(activeRuns.get(company.id)?.stopped).toBe(true);
  });

  it("is not kept once its search ends while it is shown", async () => {
    serve();
    vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok({ scan: stopped }))) as never);
    vi.spyOn(companion, "companionCall").mockResolvedValue({ people: [], has_next: false });
    vi.spyOn(api, "POST").mockResolvedValue(ok({ ...scan, status: "done" }));
    renderWithClient(<Pages />);
    fireEvent.click(await screen.findByRole("button", { name: "Resume" }));
    await waitFor(() => { expect(screen.queryByRole("button", { name: "Stop" })).toBeNull(); });
    expect(screen.getByTestId("kept").textContent).toBe("");
  });
});
