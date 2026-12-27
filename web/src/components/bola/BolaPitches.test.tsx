import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../../api/client";
import { renderWithClient } from "../../test-utils";
import { BolaActions } from "./BolaActions";

afterEach(() => { cleanup(); vi.restoreAllMocks(); window.location.hash = ""; });

const pitch = (company: string, leadId: string, job: string, text: string): Schemas["AssistantAction"] =>
  ({ kind: "pitch", label: "Candidate 1", candidateId: "can_dana", company, leadId, job, text });
const answer: Schemas["AssistantAnswer"] = {
  id: "asa_1", subjectType: "chat", subjectId: "me", kind: "question", question: "Who can I pitch Dana to?", status: "done", answer: "Northwind Trading first.", error: null,
  people: [{ label: "Candidate 1", candidateId: "can_dana", name: "Dana Lim" }], model: "m", read: null, createdAt: "2026-12-27T03:30:00Z", answeredAt: "2026-12-27T03:30:09Z",
  actions: [
    { kind: "note", label: "Candidate 1", candidateId: "can_dana", text: "Asked whom to pitch Candidate 1 to." },
    pitch("Northwind Trading", "lead_1", "Senior Auditor", "Shah Alam · your client · posted 2 days ago"),
    pitch("Maju Foods Bhd", "lead_2", "Audit Lead", "posted today"),
  ],
};
const show = (permissions: Permission[]) => {
  renderWithClient(<BolaActions answer={answer} permissions={permissions} />);
  return within(screen.getByRole("list", { name: "Bola can do" }));
};

describe("the companies a candidate can be pitched to, under Bola's answer (1.281.0)", () => {
  it("are one card, each with what its ad is and a link to the email drafted for it; nothing is sent from it", () => {
    const post = vi.spyOn(api, "POST");
    const card = show(["leads:manage", "notes:create"]);
    expect(card.getByText("Asked whom to pitch Dana Lim to.")).toBeTruthy();
    expect(card.getAllByText((_, el) => el?.textContent === "Pitch Dana Lim to"), "one card for them all").toHaveLength(1);
    expect(card.getByText("Senior Auditor · Shah Alam · your client · posted 2 days ago")).toBeTruthy();
    expect(card.getByText("Audit Lead · posted today")).toBeTruthy();
    const links = card.getAllByRole("link", { name: /^Write to / });
    expect(links.map((l) => [l.getAttribute("aria-label"), l.getAttribute("href")])).toEqual([
      ["Write to Northwind Trading about Dana Lim", "#/leads?lead=lead_1&pitch=can_dana"],
      ["Write to Maju Foods Bhd about Dana Lim", "#/leads?lead=lead_2&pitch=can_dana"],
    ]);
    expect(post).not.toHaveBeenCalled();
  });

  it("gives an address the page is at already again, so that its email opens once more", () => {
    const card = show(["leads:manage"]);
    const again = vi.fn();
    window.location.hash = "#/leads?lead=lead_1&pitch=can_dana";
    window.addEventListener("hashchange", again);
    const link = card.getByRole("link", { name: "Write to Northwind Trading about Dana Lim" });
    fireEvent.click(link);
    window.removeEventListener("hashchange", again);
    expect(again).toHaveBeenCalled();
  });

  it("without the right to write to companies, it says so and links to none", () => {
    const card = show(["notes:create"]);
    expect(card.queryByRole("link", { name: /^Write to / })).toBeNull();
    expect(card.getByText("Your role cannot write to companies from Leads.")).toBeTruthy();
  });
});
