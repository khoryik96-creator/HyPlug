import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { api, type Permission } from "../../api/client";
import { ok, renderWithClient, testMe } from "../../test-utils";
import { EmailChips } from "./EmailChips";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const ALL: Permission[] = ["emails:send", "calendars:use", "contacts:read"];
function serve() {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/me" ? testMe(ALL)
      : path === "/v1/calendar/attendees" ? { items: [{ email: "siti@contoh.example", name: "Siti Aminah" }] }
        : path === "/v1/contacts" ? { items: [{ fullName: "Farid Hassan", companyName: "Maju Foods", email: "farid@maju.example", emailCheckStatus: null, mailboxStatus: null }], nextCursor: null }
          : { items: [] },
  ))) as never);
}

function Invite({ onEscape }: { onEscape?: () => void }) {
  const [emails, setEmails] = useState<string[]>([]);
  return (
    <div onKeyDown={(e) => { if (e.key === "Escape") onEscape?.(); }}>
      <EmailChips emails={emails} onChange={setEmails} />
      <output aria-label="Invited">{emails.join(" ")}</output>
    </div>
  );
}

it("remembers who was invited before and the client contacts, as part of a name is typed", async () => {
  const get = serve();
  renderWithClient(<Invite />);
  const box = screen.getByLabelText<HTMLInputElement>("Attendees");
  fireEvent.change(box, { target: { value: "siti" } });
  await screen.findByRole("option", { name: /Siti Aminah/ });
  expect(get).toHaveBeenCalledWith("/v1/calendar/attendees", expect.objectContaining({ params: { query: { q: "siti" } } }));
  fireEvent.keyDown(box, { key: "Enter" });
  expect(screen.getByLabelText("Invited").textContent).toBe("siti@contoh.example");
  expect(box.value).toBe("");

  fireEvent.change(box, { target: { value: "far" } });
  const farid = await screen.findByRole("option", { name: /Farid Hassan/ });
  expect(farid.textContent).toBe("Farid Hassan farid@maju.example · Maju Foods");
  fireEvent.mouseDown(farid);
  expect(screen.getByLabelText("Invited").textContent).toBe("siti@contoh.example farid@maju.example");
  fireEvent.change(box, { target: { value: "si" } });
  await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/calendar/attendees", expect.objectContaining({ params: { query: { q: "si" } } })); });
  expect(screen.queryByRole("option", { name: /Siti/ }), "one already invited is not offered again").toBeNull();
});

it("adds a whole address typed as it is, and Escape closes only the list", async () => {
  serve();
  const outside = vi.fn();
  renderWithClient(<Invite onEscape={outside} />);
  const box = screen.getByLabelText<HTMLInputElement>("Attendees");
  fireEvent.change(box, { target: { value: "siti@contoh.example.my" } });
  fireEvent.keyDown(box, { key: "Enter" });
  expect(screen.getByLabelText("Invited").textContent).toBe("siti@contoh.example.my");

  fireEvent.change(box, { target: { value: "siti" } });
  await screen.findByRole("option", { name: /Siti Aminah/ });
  fireEvent.keyDown(box, { key: "Escape" });
  expect(screen.queryByRole("option")).toBeNull();
  expect(outside, "the invite window stays open").not.toHaveBeenCalled();
});
