import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient, sentBody } from "../test-utils";
import { Integrations } from "./Integrations";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const searchOff = { provider: "off", internet: false, monthlyCap: 200, usedThisMonth: 0, keysSupported: true, keys: [] };
const reads = () =>
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/webhooks"
    ? { items: [], events: ["candidate.created", "application.moved"] }
    : path === "/v1/lead-search/settings" ? searchOff
    : { items: [{ id: "akey_1", name: "Payroll sync", role: "recruiter", prefix: "hpk_3f9a", createdAt: "2026-11-01T00:00:00Z", createdByName: "Aina", lastUsedAt: null }] }))) as never);

describe("integrations", () => {
  it("creates an API key and shows it once", async () => {
    reads();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ key: "hpk_secretvalue", apiKey: {} }));
    renderWithClient(<Integrations />);
    expect(await screen.findByText("hpk_3f9a…")).toBeTruthy();
    const keys = screen.getByRole("region", { name: "API keys" });
    fireEvent.change(within(keys).getByLabelText("Name"), { target: { value: "Website" } });
    fireEvent.change(within(keys).getByLabelText("Acts as"), { target: { value: "viewer" } });
    fireEvent.click(within(keys).getByRole("button", { name: "Create key" }));
    expect(await screen.findByText("hpk_secretvalue")).toBeTruthy();
    expect(sentBody(post)).toEqual({ name: "Website", role: "viewer" });
  });

  it("adds a webhook for chosen events and shows its secret once", async () => {
    reads();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ secret: "whsec_abc", webhook: {} }));
    renderWithClient(<Integrations />);
    const hooks = await screen.findByRole("region", { name: "Webhooks" });
    fireEvent.change(within(hooks).getByLabelText("Address"), { target: { value: "https://example.com/hooks" } });
    fireEvent.click(await within(hooks).findByLabelText("application.moved"));
    fireEvent.click(within(hooks).getByRole("button", { name: "Add webhook" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ url: "https://example.com/hooks", events: ["application.moved"] });
    expect(await screen.findByText("whsec_abc")).toBeTruthy();
    expect(within(hooks).getByRole("button", { name: "Copy signing secret" }), "the secret it shows once can be copied").toBeTruthy();
    fireEvent.click(within(hooks).getByRole("button", { name: "Done" }));
    expect(screen.queryByText("whsec_abc")).toBeNull();
  });

  it("revokes a key with an icon named after it, and copies a new key", async () => {
    reads();
    vi.spyOn(api, "POST").mockResolvedValue(ok({ key: "hpk_secretvalue", apiKey: {} }));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderWithClient(<Integrations />);
    const keys = await screen.findByRole("region", { name: "API keys" });
    fireEvent.click(await within(keys).findByRole("button", { name: "Revoke Payroll sync" }));
    expect(confirm).toHaveBeenCalledWith('Revoke "Payroll sync"? Anything using it stops working.');
    expect(within(keys).queryByText("Revoke"), "an icon, not the word").toBeNull();
    fireEvent.change(within(keys).getByLabelText("Name"), { target: { value: "Website" } });
    fireEvent.click(within(keys).getByRole("button", { name: "Create key" }));
    expect(await within(keys).findByRole("button", { name: "Copy key" })).toBeTruthy();
  });

  it("gives each webhook a row of named icons; Deliveries opens and closes its list", async () => {
    const hook = { id: "wh_1", version: 1, url: "https://example.com/hooks", events: ["application.moved"], active: true, description: null,
      createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z" };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/webhooks"
      ? { items: [hook], events: ["application.moved"] } : path === "/v1/lead-search/settings" ? searchOff : { items: [] }))) as never);
    renderWithClient(<Integrations />);
    const row = await screen.findByRole("article", { name: "https://example.com/hooks" });
    const tools = within(row).getByRole("toolbar", { name: "https://example.com/hooks: actions" });
    expect(within(tools).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Turn off", "Send test", "Deliveries", "Remove"]);
    expect(within(tools).getByRole("button", { name: "Turn off" }).getAttribute("aria-pressed"), "on, so the power icon shows pressed").toBe("true");
    const deliveries = within(tools).getByRole("button", { name: "Deliveries" });
    expect(deliveries.getAttribute("data-tip")).toBe("Show deliveries");
    fireEvent.click(deliveries);
    expect(await within(row).findByText("Nothing sent yet.")).toBeTruthy();
    expect(deliveries.getAttribute("aria-pressed")).toBe("true");
    expect(deliveries.getAttribute("data-tip")).toBe("Hide deliveries");
  });
});
