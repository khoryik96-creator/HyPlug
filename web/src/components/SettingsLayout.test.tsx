import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { menu } from "../routes";
import { ok, renderWithClient } from "../test-utils";
import { SettingsLayout } from "./SettingsLayout";
import { findSetting } from "./useSettingsAnchor";

const lists = [
  { name: "screening_call", label: "Screening call", options: [{ label: "Interested" }] },
  { name: "notice_period", label: "Notice period", options: [{ label: "Immediate" }] },
];

afterEach(() => { vi.restoreAllMocks(); window.location.hash = ""; });

/** The dropdowns page as it draws: nothing until its lists load, then each list inside the closed "Dropdowns" fold. */
function ListsPage() {
  const [loaded, setLoaded] = useState(false);
  return (
    <main>
      <button type="button" onClick={() => { setLoaded(true); }}>Load</button>
      {loaded && (
        <details>
          <summary>Dropdowns</summary>
          {lists.map((l) => <section key={l.name} className="panel"><h4>{l.label}</h4></section>)}
        </details>
      )}
    </main>
  );
}

function renderLayout() {
  const permissions = ["settings:manage"] as const;
  vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok({ lists, mandatory: [] }))) as never);
  return renderWithClient(
    <SettingsLayout section="settings-lists" pages={menu("settings", [...permissions])} permissions={permissions}><ListsPage /></SettingsLayout>,
  );
}

it("finds a dropdown by its name and opens it on the page, though it has no id and sits in a closed fold (1.143.0)", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  renderLayout();
  fireEvent.change(screen.getByRole("searchbox", { name: "Search settings and features" }), { target: { value: "screening" } });
  const hit = await screen.findByRole("link", { name: /Screening call/ });
  expect(hit.getAttribute("href")).toBe("#/settings/lists#screening-call");

  window.location.hash = "#/settings/lists#screening-call";
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); await vi.advanceTimersByTimeAsync(60); });
  fireEvent.click(screen.getByRole("button", { name: "Load" })); // the lists arrive after the page opened
  const heading = await screen.findByRole("heading", { name: "Screening call" });
  await waitFor(() => { expect(document.activeElement).toBe(heading); });
  expect(heading.closest("details")?.open, "its fold opened").toBe(true);
  vi.useRealTimers();
});

it("matches a heading by its first words, and an id before any heading", () => {
  document.body.innerHTML = `<div><h3>Withdrew consent (3)</h3><h3 id="x">Other</h3><h3>X</h3></div>`;
  expect(findSetting("withdrew-consent")?.textContent).toBe("Withdrew consent (3)");
  expect(findSetting("x")?.textContent).toBe("Other");
  expect(findSetting("consent")).toBeNull();
  document.body.innerHTML = "";
});

it("shows the part on the settings page, not a heading of the same name elsewhere, when the open page's result is chosen again (review of 1.143.0)", async () => {
  window.location.hash = "#/settings/lists#screening-call";
  const permissions = ["settings:manage"] as const;
  vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok({ lists, mandatory: [] }))) as never);
  renderWithClient(<>
    <aside><h3 tabIndex={-1}>Screening call</h3></aside>
    <SettingsLayout section="settings-lists" pages={menu("settings", [...permissions])} permissions={permissions}><ListsPage /></SettingsLayout>
  </>);
  fireEvent.click(screen.getByRole("button", { name: "Load" }));
  const onPage = await screen.findByRole("heading", { name: "Screening call", level: 4 });
  await waitFor(() => { expect(document.activeElement).toBe(onPage); });
  onPage.blur();
  fireEvent.change(screen.getByRole("searchbox", { name: "Search settings and features" }), { target: { value: "screening" } });
  fireEvent.click(await screen.findByRole("link", { name: /Screening call/ }));
  expect(document.activeElement).toBe(onPage);
});
