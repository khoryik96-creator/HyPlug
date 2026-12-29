// Notes that tag you with @, and client meetings and internal interviews a
// colleague tagged you on: in the bell, and their switch in Settings.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient, sentBody } from "../test-utils";
import { NotificationBell, NotificationSettings } from "./Notifications";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const noContent = () => ({ data: undefined, error: undefined, response: new Response(null, { status: 204 }) }) as never;

function list(over: Partial<Schemas["NotificationList"]> = {}): Schemas["NotificationList"] {
  return { unseen: 1, morningEmail: false, mutedKinds: [], asOf: "2026-11-22T02:00:00Z", items: [], ...over };
}

describe("being tagged", () => {
  it("says who tagged you in a note, opening that note", async () => {
    const href = "#/companies/comp_1?tab=activity&note=note_1";
    vi.spyOn(api, "GET").mockResolvedValue(ok(list({ items: [
      { id: "mention:note_1", kind: "mention", title: "Ben Tan mentioned you in a note on Contoh Berhad", detail: "@Aida Rahman please call their HR", href, at: "2026-11-22T01:30:00Z", new: true },
    ] })));
    vi.spyOn(api, "POST").mockResolvedValue(noContent());
    renderWithClient(<NotificationBell />);
    fireEvent.click(await screen.findByLabelText("Notifications: 1 new"));
    const item = within(await screen.findByRole("dialog", { name: "Notifications" })).getByText("Ben Tan mentioned you in a note on Contoh Berhad").closest("li");
    expect(item?.className).toContain("kind-mention");
    expect(within(item as HTMLElement).getByText("Tagged")).toBeTruthy();
    expect(item?.querySelector("a")?.getAttribute("href")).toBe(href);
  });

  it("says who tagged you on a client meeting, beside their tag in its note", async () => {
    const href = "#/contacts/con_1?tab=activity&note=note_1", at = "2026-11-22T01:30:00Z";
    vi.spyOn(api, "GET").mockResolvedValue(ok(list({ unseen: 2, items: [
      { id: "mention:note_1:joined", kind: "mention", title: "Ben Tan tagged you on a client meeting with Wei Ling", detail: "Agenda: the brief", href, at, new: true },
      { id: "mention:note_1", kind: "mention", title: "Ben Tan mentioned you in a note on Wei Ling", detail: "Agenda: the brief", href, at, new: true },
    ] })));
    vi.spyOn(api, "POST").mockResolvedValue(noContent());
    renderWithClient(<NotificationBell />);
    fireEvent.click(await screen.findByLabelText("Notifications: 2 new"));
    const menu = within(await screen.findByRole("dialog", { name: "Notifications" }));
    expect(menu.getByText("Ben Tan tagged you on a client meeting with Wei Ling").closest("a")?.getAttribute("href")).toBe(href);
    expect(menu.getAllByText("Tagged")).toHaveLength(2);
  });

  it("offers notes that tag you to those who may read notes", async () => {
    const name = "Notes that tag you with @, and client meetings and internal interviews you are tagged on";
    vi.spyOn(api, "GET").mockResolvedValue(ok(list()));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ morningEmail: false, mutedKinds: ["mention"] }));
    renderWithClient(<NotificationSettings permissions={["notes:read"]} />);
    fireEvent.click(await screen.findByRole("switch", { name }));
    await waitFor(() => { expect(sentBody(put)).toEqual({ morningEmail: false, mutedKinds: ["mention"] }); });
    cleanup();
    renderWithClient(<NotificationSettings permissions={["pipeline:read"]} />);
    await screen.findByRole("switch", { name: "New applicants on jobs you own" });
    expect(screen.queryByRole("switch", { name })).toBeNull();
  });
});
