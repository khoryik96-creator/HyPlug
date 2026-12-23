import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { ContactLeaks } from "./ContactLeaks";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

type Leak = Schemas["CvContactLeak"];
const leak = (n: number, over: Partial<Leak> = {}): Leak => ({
  documentId: `doc_${String(n)}`, candidateId: `cand_${String(n)}`, candidateName: "Dana Lim", fileName: `Agency CV ${String(n)}.docx`,
  shows: ["phone"], status: "cleaned", formatAgain: false, sent: [], foundAt: "2026-12-23T12:10:00Z", ...over,
});

function shown(items: Leak[]) {
  const get = vi.spyOn(api, "GET").mockResolvedValue(ok({ items }));
  const post = vi.spyOn(api, "POST").mockResolvedValue({ data: undefined, response: new Response(null, { status: 204 }) });
  renderWithClient(<ContactLeaks />);
  return { get, post };
}

describe("formatted CVs that showed contact details", () => {
  it("says which, what kind of detail, what became of it, and which client had it", async () => {
    shown([
      leak(1, { status: "by_hand", shows: ["phone", "email", "linkedin"], sent: [
        { how: "link", at: "2026-12-03T02:00:00Z", to: "Northwind Trading Sdn Bhd", openedAt: "2026-12-04T02:00:00Z" },
        { how: "link", at: "2026-12-05T02:00:00Z", to: "Bluewater Logistics", openedAt: null },
        { how: "email", at: "2026-12-06T02:00:00Z", to: "hr@example.com", openedAt: null },
      ] }),
      leak(2, { candidateName: "Arif Rahman", status: "cleaning" }),
    ]);
    const list = await screen.findByRole("region", { name: /Formatted CVs that showed contact details/ });
    const [first, second] = [...list.querySelectorAll<HTMLElement>(".leaks-row")];
    if (!first || !second) throw new Error("two rows");
    expect(within(first).getByRole("link", { name: "Dana Lim" }).getAttribute("href")).toBe("#/candidates/cand_1?tab=cv");
    expect(within(first).getByText("To do by hand")).toBeTruthy();
    expect(within(first).getByText("Showed their phone, email and LinkedIn")).toBeTruthy();
    expect(within(first).getByText("Client link to Northwind Trading Sdn Bhd, 3 Dec 2026: opened 4 Dec 2026")).toBeTruthy();
    expect(within(first).getByText("Client link to Bluewater Logistics, 5 Dec 2026: not opened yet")).toBeTruthy();
    expect(within(first).getByText("Emailed to hr@example.com, 6 Dec 2026")).toBeTruthy();
    expect(within(second).getByText("No client link or email known")).toBeTruthy();
    expect(within(second).queryByRole("button"), "nothing to mark while it is being cleaned").toBeNull();
  });

  it("claims no more of a link than was known when the CV was cleaned or deleted", async () => {
    const link = (openedAt: string | null) => [{ how: "link" as const, at: "2026-12-05T02:00:00Z", to: "Bluewater Logistics", openedAt }];
    shown([leak(1, { status: "deleted", shows: ["personal"], sent: link(null) }), leak(2, { sent: link("2026-12-06T02:00:00Z") }), leak(3), leak(4)]);
    expect(await screen.findByText("Client link to Bluewater Logistics, 5 Dec 2026: not opened before it was deleted")).toBeTruthy();
    expect(screen.getByText("Showed their personal details or a blanked contact line")).toBeTruthy();
    expect(screen.getByText("Client link to Bluewater Logistics, 5 Dec 2026: opened 6 Dec 2026")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Clear the 2 cleaned with no client known" }), "not the one a client opened in time").toBeTruthy();
  });

  it("says when no job is left in a cleaned CV, so it has to be formatted again", async () => {
    const link = [{ how: "link" as const, at: "2026-12-05T02:00:00Z", to: "Bluewater Logistics", openedAt: null }];
    shown([leak(1, { status: "by_hand", formatAgain: true, sent: link }), leak(2, { status: "by_hand" })]);
    const again = await screen.findAllByText("The details are out, but no job is left in it: format the CV again.");
    expect(again).toHaveLength(1);
    expect(screen.getAllByText("To do by hand")).toHaveLength(2);
    expect(screen.getByText("Client link to Bluewater Logistics, 5 Dec 2026: not opened before it was cleaned, so it shows the clean CV")).toBeTruthy();
  });

  it("is not there when no CV showed any", async () => {
    const { get } = shown([]);
    await waitFor(() => { expect(get).toHaveBeenCalled(); });
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("shows five, all when asked, and takes one or all that need nothing off the list", async () => {
    const { post } = shown([leak(1, { status: "by_hand" }), ...[2, 3, 4, 5, 6].map((n) => leak(n)),
      leak(7, { sent: [{ how: "link", at: "2026-12-05T02:00:00Z", to: "Bluewater Logistics", openedAt: null }] }),
      leak(8, { sent: [{ how: "email", at: "2026-12-05T02:00:00Z", to: "Northwind Trading Sdn Bhd", openedAt: null }] })]);
    expect(await screen.findAllByRole("listitem")).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: "Show all 8" }));
    expect(document.querySelectorAll(".leaks-row")).toHaveLength(8);
    expect(screen.getByText("Client link to Bluewater Logistics, 5 Dec 2026: not opened before it was cleaned, so it shows the clean CV")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Done with Agency CV 1.docx" }));
    await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/formatted-cvs/contact-leaks/done", { body: { documentIds: ["doc_1"] } }); });
    fireEvent.click(await screen.findByRole("button", { name: "Clear the 6 cleaned with no client known" }));
    await waitFor(() => {
      expect(post).toHaveBeenLastCalledWith("/v1/formatted-cvs/contact-leaks/done", { body: { documentIds: ["doc_2", "doc_3", "doc_4", "doc_5", "doc_6", "doc_7"] } });
    });
  });
});
