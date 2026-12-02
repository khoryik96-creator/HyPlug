import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { api, type Permission } from "../api/client";
import { ok, renderWithClient, testMe } from "../test-utils";
import { AddressInput } from "./AddressInput";
import { mergeSuggestions, ranked, typedAddress, withAddress } from "./addressSuggestions";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

type Mail = { address: string; name: string | null };
const ALL: Permission[] = ["emails:send", "calendars:use", "contacts:read"];

/** The person's mail, appointments and contacts, as the API gives them. */
function serve({ mail = [], calendar = [], contacts = [] }: { mail?: Mail[]; calendar?: { email: string; name: string | null }[]; contacts?: unknown[] }, permissions = ALL) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/me" ? testMe(permissions)
      : path === "/v1/outlook/addresses" ? { items: mail }
        : path === "/v1/calendar/attendees" ? { items: calendar }
          : { items: contacts, nextCursor: null },
  ))) as never);
}
const asked = (get: ReturnType<typeof serve>, path: string) => get.mock.calls.filter((c) => (c as unknown[])[0] === path);

function Box({ single = false }: { single?: boolean }) {
  const [value, setValue] = useState("");
  return <><label htmlFor="to">To</label><AddressInput id="to" single={single} value={value} onChange={setValue} /></>;
}

it("knows what is being typed, and puts the chosen address in its place", () => {
  expect(typedAddress("a@x.test, nad")).toBe("nad");
  expect(typedAddress("nad")).toBe("nad");
  expect(withAddress("a@x.test, nad", "nadia@example.test")).toBe("a@x.test, nadia@example.test, ");
  expect(withAddress("a@x.test;nad", "nadia@example.test")).toBe("a@x.test; nadia@example.test, ");
  expect(withAddress("nad", "nadia@example.test")).toBe("nadia@example.test, ");
});

it("suggests the people in their mail as they type, by address or name, and fills one in", async () => {
  const get = serve({ mail: [{ address: "nadia@example.test", name: "Nadia Rahman" }, { address: "nadine@client.test", name: null }] });
  renderWithClient(<Box />);
  const to = screen.getByLabelText<HTMLInputElement>("To");
  fireEvent.change(to, { target: { value: "nad" } });
  expect(await screen.findByRole("option", { name: /Nadia Rahman/ })).toBeTruthy();
  expect(get).toHaveBeenCalledWith("/v1/outlook/addresses", expect.objectContaining({ params: { query: { q: "nad" } } }));
  fireEvent.keyDown(to, { key: "ArrowDown" });
  expect(screen.getByRole("option", { name: "nadine@client.test" }).getAttribute("aria-selected")).toBe("true");
  fireEvent.keyDown(to, { key: "Enter" });
  expect(to.value).toBe("nadine@client.test, ");
  // The next one, by clicking it; one already in is not offered again.
  fireEvent.change(to, { target: { value: "nadine@client.test, na" } });
  fireEvent.mouseDown(await screen.findByRole("option", { name: /Nadia Rahman/ }));
  expect(to.value).toBe("nadine@client.test, nadia@example.test, ");
  fireEvent.change(to, { target: { value: "nadine@client.test, nadia@example.test, n" } });
  await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/outlook/addresses", expect.objectContaining({ params: { query: { q: "n" } } })); });
  expect(screen.queryByRole("option")).toBeNull();
});

it("remembers the people on their appointments and offers their client contacts too, once each", async () => {
  serve({
    mail: [{ address: "siti@contoh.example", name: null }],
    calendar: [{ email: "siti@contoh.example", name: "Siti Aminah" }, { email: "farid@maju.example", name: "Farid Hassan" }],
    contacts: [
      { fullName: "Siti Aminah", companyName: "Contoh Berhad", email: "Siti@contoh.example", emailCheckStatus: "valid", mailboxStatus: "accepted" },
      { fullName: "Sita Old", companyName: "Contoh Berhad", email: "sita@contoh.example", emailCheckStatus: "valid", mailboxStatus: "invalid" },
      { fullName: "Sitara Lim", companyName: "Maju Foods", email: "sitara@maju.example", emailCheckStatus: null, mailboxStatus: null },
    ],
  });
  renderWithClient(<Box />);
  const to = screen.getByLabelText<HTMLInputElement>("To");
  fireEvent.change(to, { target: { value: "sit" } });
  await screen.findByRole("option", { name: /Sitara Lim/ });
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
    "Siti Aminah siti@contoh.example · Contoh Berhad", // from the mail, named by the calendar, its company from the contacts
    "Sitara Lim sitara@maju.example · Maju Foods",
  ]); // never a contact whose mailbox is known not to exist
});

it("asks no source the person may not use, and nothing until something is typed", async () => {
  const get = serve({ mail: [{ address: "nadia@example.test", name: null }] }, ["emails:send"]);
  renderWithClient(<Box />);
  const to = screen.getByLabelText("To");
  fireEvent.focus(to);
  expect(asked(get, "/v1/outlook/addresses")).toHaveLength(0);
  fireEvent.change(to, { target: { value: "n" } });
  await screen.findByRole("option");
  expect(asked(get, "/v1/calendar/attendees")).toHaveLength(0);
  expect(asked(get, "/v1/contacts")).toHaveLength(0);
});

it("closes only the list with Escape", async () => {
  serve({ mail: [{ address: "nadia@example.test", name: null }] });
  renderWithClient(<Box />);
  const to = screen.getByLabelText("To");
  fireEvent.change(to, { target: { value: "n" } });
  await screen.findByRole("option");
  const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  to.dispatchEvent(escape);
  await waitFor(() => { expect(screen.queryByRole("option")).toBeNull(); });
  expect(escape.defaultPrevented).toBe(true); // a window it is in stays open
});

it("puts the address typed exactly first, then those it starts, and asks once typing pauses", async () => {
  expect(ranked([
    { address: "anna.nadia@x.test", name: null }, { address: "lim@x.test", name: "Nadia Lim" }, { address: "nad@x.test", name: null },
  ], "nad@x.test").map((s) => s.address)).toEqual(["nad@x.test", "anna.nadia@x.test", "lim@x.test"]);
  expect(ranked([{ address: "anna.nadia@x.test", name: null }, { address: "lim@x.test", name: "Nadia Lim" }], "nad").map((s) => s.address))
    .toEqual(["lim@x.test", "anna.nadia@x.test"]); // a name starting with it before an address merely holding it
  const get = serve({ mail: [{ address: "nadia@example.test", name: null }] });
  renderWithClient(<Box />);
  const to = screen.getByLabelText("To");
  for (const v of ["n", "na", "nad"]) fireEvent.change(to, { target: { value: v } });
  await screen.findByRole("option");
  expect(asked(get, "/v1/outlook/addresses")).toHaveLength(1);
  expect(get).toHaveBeenCalledWith("/v1/outlook/addresses", expect.objectContaining({ params: { query: { q: "nad" } } }));
});

it("merges the sources: once each in lower case, only what holds what is typed, none already in, at most eight", () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ address: `n${String(i)}@x.test`, name: null, detail: null }));
  expect(mergeSuggestions([many], "n", [])).toHaveLength(8);
  expect(mergeSuggestions([
    [{ address: "Nadia@X.test", name: null, detail: null }, { address: "lim@x.test", name: null, detail: null }],
    [{ address: "nadia@x.test", name: "Nadia Rahman", detail: "Contoh" }, { address: "taken@x.test", name: "Nadia T", detail: null }],
  ], "nad", ["Taken@x.test"])).toEqual([{ address: "nadia@x.test", name: "Nadia Rahman", detail: "Contoh" }]);
});

it("never swaps a whole address typed for someone else's, and lets Tab move on", async () => {
  serve({ mail: [{ address: "aina@client.test.my", name: "Aina Rahman" }] }); // holds the address typed, yet is someone else
  renderWithClient(<Box />);
  const to = screen.getByLabelText<HTMLInputElement>("To");
  fireEvent.change(to, { target: { value: "aina@client.test" } });
  await screen.findByRole("option", { name: /Aina Rahman/ });
  fireEvent.keyDown(to, { key: "Enter" });
  expect(to.value).toBe("aina@client.test, "); // what was typed, not the suggestion

  fireEvent.change(to, { target: { value: "aina@client.test, ain" } });
  await screen.findByRole("option", { name: /Aina Rahman/ });
  const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
  to.dispatchEvent(tab);
  expect(tab.defaultPrevented).toBe(false); // focus moves on
  expect(to.value).toBe("aina@client.test, ain");
  await waitFor(() => { expect(screen.queryByRole("option")).toBeNull(); });
});

it("puts one address alone in a box for one (a rule's sender)", async () => {
  serve({ mail: [{ address: "jobs@jobstreet.example", name: "JobStreet" }] });
  renderWithClient(<Box single />);
  const to = screen.getByLabelText<HTMLInputElement>("To");
  fireEvent.change(to, { target: { value: "jobst" } });
  fireEvent.mouseDown(await screen.findByRole("option", { name: /JobStreet/ }));
  expect(to.value).toBe("jobs@jobstreet.example");
});
