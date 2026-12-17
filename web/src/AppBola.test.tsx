import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "./api/client";
import { App } from "./App";
import { clearToken, setToken } from "./auth";
import { ok, RECRUITER, testFieldSettings, testMe } from "./test-utils";

afterEach(() => { cleanup(); clearToken(); vi.restoreAllMocks(); window.location.hash = ""; });

function signedIn(permissions: Parameters<typeof testMe>[0]) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/me") return Promise.resolve(ok(testMe(permissions)));
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    return Promise.resolve(ok({ items: [] }));
  }) as never);
  setToken("test-token");
  window.location.hash = "#/account";
  render(<App />);
}

it("places Bola in the top bar between the search and Outlook, only for those who may use the AI assistant (1.213.0)", async () => {
  signedIn([...RECRUITER, "assistant:use", "emails:send"]);
  const outlook = await screen.findByRole("link", { name: "Outlook" });
  const bola = screen.getByRole("button", { name: "Bola" });
  expect(bola.closest("header")?.className).toContain("topbar");
  const search = screen.getByRole("combobox");
  expect(search.compareDocumentPosition(bola) & Node.DOCUMENT_POSITION_FOLLOWING, "the search, then Bola").toBeTruthy();
  expect(bola.compareDocumentPosition(outlook) & Node.DOCUMENT_POSITION_FOLLOWING, "Bola, then Outlook").toBeTruthy();
  cleanup();
  signedIn([...RECRUITER, "emails:send"]);
  await screen.findByRole("link", { name: "Outlook" });
  expect(screen.queryByRole("button", { name: "Bola" })).toBeNull();
});
