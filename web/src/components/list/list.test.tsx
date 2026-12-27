import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient, sentBody, testMe } from "../../test-utils";
import type { Calls } from "../CallMenu";
import type { Person } from "../SeparateEmail";
import { allowDialogs } from "../whatsAppTestApi";
import { LastContactCell } from "./Cells";
import { ListFoot, ListHead } from "./ListHead";
import { useCompanyFacts, useLastContacts } from "./useByIds";
import { useReach } from "./useReach";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("when someone was last in touch", () => {
  const now = Date.parse("2026-12-27T04:00:00Z");
  const shown = (at: string) => render(<LastContactCell last={{ id: "cand_1", at, how: "whatsapp" }} now={now} />).container.querySelector(".last-contact");

  it("says how long ago and how, in amber after 60 days, and nothing while it is not known", () => {
    expect(shown("2026-12-24T04:00:00Z")?.textContent).toBe("3 days ago (WhatsApp)");
    expect(shown("2026-10-29T04:00:00Z")?.className, "59 days").toBe("last-contact");
    expect(shown("2026-10-27T04:00:00Z")?.className, "61 days").toBe("last-contact quiet");
    expect(render(<LastContactCell last={null} />).container.textContent).toBe("Not yet");
    expect(render(<LastContactCell last={undefined} />).container.textContent).toBe("");
  });
});

describe("a list's head and foot", () => {
  it("count what is shown, and say when there are more", () => {
    const what = ["person", "people"] as const;
    const head = (count: number | undefined, more = false) => {
      render(<ListHead title="Contacts" count={count} more={more} what={what}>{null}</ListHead>);
      const text = screen.getByRole("heading", { name: "Contacts" }).textContent;
      cleanup();
      return text;
    };
    expect([head(undefined), head(1), head(1, true), head(1200)]).toEqual(["Contacts", "Contacts1 person", "Contacts1+ people", "Contacts1,200 people"]);

    const onMore = vi.fn();
    render(<ListFoot shown={100} more loading={false} onMore={onMore} />);
    expect(screen.getByText("The first 100 shown")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(onMore).toHaveBeenCalled();
    cleanup();
    render(<ListFoot shown={12} more={false} loading={false} onMore={onMore} />);
    expect(screen.getByText("All 12 shown")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

/** The page's own reads, for someone who may do these. */
function allowed(...permissions: Permission[]) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me" ? testMe(permissions) : { items: [] }))) as never);
}

describe("what a list asks for all its rows", () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `cand_${String(i).padStart(3, "0")}`);
  const at = "2026-12-01T00:00:00Z";
  function Rows({ start }: { start: number }) {
    const [n, setN] = useState(start);
    const last = useLastContacts("candidate", ids(n), true);
    return <><button type="button" onClick={() => { setN(n + 25); }}>More</button><output>{ids(n).filter((id) => last(id)).length}/{ids(n).filter((id) => last(id) === null).length}</output></>;
  }

  it("asks a hundred rows at a time, and for a longer list only what it gained; none is lost meanwhile", async () => {
    allowed("notes:read");
    const post = vi.spyOn(api, "POST").mockImplementation(((_: string, init: { body: { ids: string[] } }) => Promise.resolve(ok({
      items: init.body.ids.filter((id) => !id.endsWith("0")).map((id) => ({ id, at, how: "call" })),
    }))) as never);
    renderWithClient(<Rows start={100} />);
    await screen.findByText("90/10"); // 10 of them never in touch
    expect(post).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByRole("status").textContent, "those known stay").toBe("90/10");
    await screen.findByText("112/13");
    expect(post).toHaveBeenCalledTimes(2);
    expect(sentBody(post, 1)).toEqual({ subjectType: "candidate", ids: ids(125).slice(100) });
  });

  it("asks for nothing that this person may not see", async () => {
    allowed("candidates:read");
    const post = vi.spyOn(api, "POST");
    function Both() {
      const last = useLastContacts("candidate", ["cand_1"], true), facts = useCompanyFacts(["comp_1"], true);
      return <output>{last("cand_1") === undefined ? "not known" : "known"}, {facts("comp_1") === undefined ? "not known" : "known"}</output>;
    }
    renderWithClient(<Both />);
    await waitFor(() => { expect(api.GET).toHaveBeenCalled(); });
    await new Promise((r) => { setTimeout(r, 30); });
    expect(screen.getByRole("status").textContent).toBe("not known, not known");
    expect(post).not.toHaveBeenCalled();
  });
});

describe("reaching someone from their row", () => {
  const calls: Calls = { numbers: ["+60 12-345 6789", null, "+60 12-345 6789"], pages: [{ label: "Screening call", href: "#/candidates/cand_1/screening" }] };
  function Row({ onEmail, writing = false, email = "dana.lim@example.com", ways = calls }: { onEmail?: (p: Person) => void; writing?: boolean; email?: string | null; ways?: Calls }) {
    const reach = useReach("candidate", { onEmail, writing });
    return <>{reach.ways({ id: "cand_1", name: "Dana Lim", email, calls: ways })}{reach.dialog}</>;
  }

  it("offers their number and the calls to write down, WhatsApp and an email", async () => {
    allowDialogs();
    allowed("emails:send", "notes:create", "candidates:read");
    const onEmail = vi.fn();
    renderWithClient(<Row onEmail={onEmail} />);
    const call = screen.getByLabelText("Call Dana Lim").closest("details");
    if (!call) throw new Error("no menu");
    expect(within(call).getAllByRole("link", { hidden: true }).map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Ring +60 12-345 6789", "tel:+60123456789"], ["Screening call", "#/candidates/cand_1/screening"],
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Email Dana Lim" }));
    expect(onEmail).toHaveBeenCalledWith({ candidateId: "cand_1", name: "Dana Lim", email: "dana.lim@example.com" });
    fireEvent.click(await screen.findByRole("button", { name: "WhatsApp Dana Lim" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("says why it cannot: no address, no number, or an email being written", async () => {
    allowed("emails:send", "notes:create");
    const noNumber = { numbers: [null], pages: [] };
    renderWithClient(<Row onEmail={vi.fn()} email={null} ways={noNumber} />);
    const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
    expect(button("Email Dana Lim").title).toBe("Dana Lim has no email address here");
    expect(button("Email Dana Lim").disabled).toBe(true);
    expect((await screen.findByRole<HTMLButtonElement>("button", { name: "WhatsApp Dana Lim" })).disabled).toBe(true);
    expect(screen.queryByLabelText("Call Dana Lim"), "nothing to ring or write down").toBeNull();
    cleanup();
    renderWithClient(<Row onEmail={vi.fn()} writing />);
    expect(button("Email Dana Lim").title).toContain("Send or close the email");
    cleanup();
    allowed("candidates:read"); // may neither email nor message
    renderWithClient(<Row />);
    await new Promise((r) => { setTimeout(r, 30); });
    expect(screen.queryByRole("button")).toBeNull();
  });
});
