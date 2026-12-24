import { useQuery } from "@tanstack/react-query";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Candidate, unwrap } from "../api/client";
import { candidateKey } from "../api/keys";
import { failure, ok, renderWithClient, testCandidate, testFieldSettings } from "../test-utils";
import { QuickSpecialization, QuickTags } from "./ProfileQuickEdit";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const opened = testCandidate({ version: 4, tags: ["Audit", "Bonds", "Cards"], specialization: null });
/** A colleague's change since the page was opened. */
const theirs = { version: 5, tags: ["Audit", "Bonds", "Cards", "From a colleague"] };

/** A server that checks the version, and a page showing the candidate as opened (version 4). busy: someone changes them before every save. */
function page({ busy = false } = {}) {
  const server = { ...theirs };
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/settings/fields" ? ok(testFieldSettings())
    : path === "/v1/candidates/{candidateId}" ? ok(testCandidate({ ...server })) : ok({ tags: [], favourites: {} }))) as never);
  const patch = vi.spyOn(api, "PATCH").mockImplementation((async (_: string, init: { body: { version: number } }) => {
    await new Promise((done) => setTimeout(done, 20));
    if (busy) server.version += 1;
    if (init.body.version !== server.version) return failure("CONFLICT_STALE_VERSION", "Changed by someone else.", undefined, 409);
    Object.assign(server, init.body, { version: server.version + 1 });
    return ok(testCandidate({ ...server }));
  }) as never);
  let leave = () => { /* set below */ };
  function Page() {
    const [here, setHere] = useState(true);
    leave = () => { setHere(false); };
    const c = useQuery<Candidate>({ queryKey: candidateKey(opened.id), initialData: opened, staleTime: Infinity,
      queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}", { params: { path: { candidateId: opened.id } } })) }).data;
    return here ? <><QuickTags candidate={c} canEdit /><QuickSpecialization candidate={c} canEdit /></> : <p>Another tab</p>;
  }
  renderWithClient(<Page />);
  return { server, patch, leave: () => { act(leave); } };
}
const chips = () => screen.queryAllByRole("button", { name: /^Remove / }).map((b) => b.getAttribute("aria-label")?.replace("Remove ", ""));
const type = (value: string) => { fireEvent.change(screen.getByLabelText("A new tag, or one used before"), { target: { value } }); };

describe("a change of tags while a colleague changed the candidate", () => {
  it("takes off only what was pressed, however quickly, and keeps the colleague's", async () => {
    const { server } = page();
    for (const tag of ["Audit", "Bonds", "Cards"]) fireEvent.click(screen.getByRole("button", { name: `Remove ${tag}` }));
    expect(chips(), "shown at once").toEqual([]);
    await waitFor(() => { expect(server.tags).toEqual(["From a colleague"]); });
    await waitFor(() => { expect(chips()).toEqual(["From a colleague"]); });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("adds each of several typed quickly beside the colleague's", async () => {
    const { server } = page();
    fireEvent.click(screen.getByRole("button", { name: "Add a tag" }));
    type("Contract,Night shift,");
    type("Relocate,");
    await waitFor(() => { expect(server.tags).toEqual([...theirs.tags, "Contract", "Night shift", "Relocate"]); });
    await waitFor(() => { expect(chips()).toEqual(server.tags); });
  });

  it("saves one typed just before going to another tab", async () => {
    const { server, leave } = page();
    fireEvent.click(screen.getByRole("button", { name: "Add a tag" }));
    type("Night shift");
    fireEvent.mouseDown(document.body);
    leave();
    expect(screen.getByText("Another tab")).toBeTruthy();
    await waitFor(() => { expect(server.tags).toEqual([...theirs.tags, "Night shift"]); });
  });

  it("says so when it is refused a second time, and puts back what is saved", async () => {
    const { patch } = page({ busy: true });
    fireEvent.click(screen.getByRole("button", { name: "Remove Audit" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Changed by someone else.");
    expect(patch).toHaveBeenCalledTimes(2);
    await waitFor(() => { expect(chips()).toEqual(theirs.tags); });
  });
});

it("still sends any other choice from the version it was made on: a colleague's change is a conflict", async () => {
  const { patch } = page();
  fireEvent.click(await screen.findByRole("button", { name: "Specialization: not set. Change" }));
  await screen.findByRole("button", { name: "Cybersecurity" });
  // The tag's save brings the newest version while the choice waits for it.
  fireEvent.click(screen.getByRole("button", { name: "Remove Audit" }));
  fireEvent.click(screen.getByRole("button", { name: "Cybersecurity" }));
  await waitFor(() => { expect(patch).toHaveBeenCalledTimes(3); });
  expect(patch.mock.calls.map((c) => (c[1] as { body: { version: number } }).body.version)).toEqual([4, 5, 4]);
  expect((await screen.findByRole("alert")).textContent).toContain("Changed by someone else.");
});
