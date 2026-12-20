// The contact form saves what is on screen, even when its save step still
// holds the settings of an earlier render (CI failure of 1.235.0's branch).
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type * as ReactQuery from "@tanstack/react-query";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Contact } from "../api/client";
import { ok, renderWithClient, sentBody, testFieldSettings } from "../test-utils";
import { ContactForm } from "./ContactForm";

// React Query hands a mutation its new options only after the screen is drawn,
// so a click in between runs the options of the render before. Here they stay
// those of the first render, as for such a click on a slow machine.
vi.mock("@tanstack/react-query", async (original) => {
  const rq = await original<typeof ReactQuery>();
  return {
    ...rq,
    useMutation: ((options: Parameters<typeof rq.useMutation>[0]) => {
      const first = useRef(options);
      return rq.useMutation(first.current);
    }) as typeof rq.useMutation,
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const contact: Contact = {
  ownerId: null, ownerName: null,
  id: "cont_01jbz6w0m0k8q9x2r3s4t5v6w8", version: 1, companyId: "comp_01jbz6w0m0k8q9x2r3s4t5v6w8", companyName: "Northwind Trading Sdn Bhd",
  firstName: "Dana", lastName: "Lim", fullName: "Dana Lim", title: null, email: null,
  emailCheck: null, phone: null, mobile: null, linkedinUrl: null, status: "active", role: null, notes: null, employment: null, mailboxCheck: null, linkedinCheck: null,
  createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z",
};

describe("contact form: what it saves", () => {
  it("saves the company and name on screen, not those of the render before", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/settings/fields"
      ? ok(testFieldSettings())
      : ok({ items: [{ id: contact.companyId, name: "Northwind Trading Sdn Bhd" }], nextCursor: null }))) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(contact));
    renderWithClient(<ContactForm contact={null} onDone={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Dana" } });
    fireEvent.change(screen.getByLabelText("Company"), { target: { value: "north" } });
    fireEvent.click(await screen.findByRole("button", { name: "Northwind Trading Sdn Bhd" }));
    fireEvent.click(screen.getByRole("button", { name: "Add contact" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toMatchObject({ companyId: contact.companyId, firstName: "Dana" });
    expect(screen.queryByText("Choose the company they work at.")).toBeNull();
  });
});
