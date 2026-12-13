import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { App } from "../../App";
import { clearToken, setToken } from "../../auth";
import { ok, RECRUITER, testFieldSettings, testMe } from "../../test-utils";

afterEach(() => { cleanup(); clearToken(); vi.restoreAllMocks(); window.location.hash = ""; });

describe("HyPlug's updates in the app", () => {
  it("has What's new beside the version in the top bar, and after an update says what changed above the page", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => {
      if (path === "/v1/me") return Promise.resolve(ok(testMe(RECRUITER)));
      if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
      if (path === "/v1/me/preferences") return Promise.resolve(ok({})); // never saw one: this version's
      return Promise.resolve(ok({ items: [] }));
    }) as never);
    setToken("test-token");
    window.location.hash = "#/account";
    render(<App />);
    const version = await screen.findByTitle("HyPlug version");
    expect(version.closest("header"), "in the top bar").not.toBeNull();
    expect(version.nextElementSibling?.textContent, "beside the version number").toBe("What's new");
    const panel = await screen.findByRole("region", { name: "What's new in HyPlug" });
    expect(panel.closest("header"), "above the page, not in the top bar").toBeNull();
    within(panel).getByText(__APP_VERSION__);
  });
});
