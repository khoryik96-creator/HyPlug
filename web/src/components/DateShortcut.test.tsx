import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../api/client";
import { invalidField, ok, renderWithClient, sentBody, testMe } from "../test-utils";
import { dateMark, localDay as anyDay } from "./noteDates";
import { NoteForm } from "./NoteForm";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** A day from today where the agency is (testMe's Kuala Lumpur), as the calendar counts. */
const localDay = (days: number) => anyDay(days, new Date(), "Asia/Kuala_Lumpur");

const mockGets = (permissions: Permission[] = ["automations.tasks:read"]) => vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
  path === "/v1/me" ? ok(testMe(permissions)) : ok({ items: [], hiddenSensitive: 0 }))) as never);

/** Types into the note as a person would (an input event), the caret at its end. */
function type(box: HTMLTextAreaElement, text: string) {
  fireEvent.input(box, { target: { value: text } }); // the caret goes to its end
}

describe("/date in a note (1.131.0)", () => {
  it("opens a calendar; the day chosen goes in its place, and the note reminds you that day", async () => {
    mockGets();
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({}));
    renderWithClient(<NoteForm subjectType="candidate" subjectId="cand_1" canSensitive={false} canSpeak={false} />);
    const box = screen.getByLabelText<HTMLTextAreaElement>("Note");
    fireEvent.focus(box);
    await waitFor(() => { expect(box.placeholder).toBe("Type @ to tag a teammate, /date for a reminder"); });
    type(box, "Call back about the offer /date");
    const panel = await screen.findByRole("group", { name: "Remind me on" });
    fireEvent.click(within(panel).getByRole("button", { name: "Tomorrow" }));
    const tomorrow = localDay(1);
    expect(box.value).toBe(`Call back about the offer ${dateMark(tomorrow)} `);
    expect(screen.queryByRole("group", { name: "Remind me on" })).toBeNull();
    expect(screen.getByText(/^🔔 Reminds you on/).textContent).toContain(dateMark(tomorrow).slice(3));

    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toMatchObject({ body: `Call back about the offer ${dateMark(tomorrow)} `, reminders: [tomorrow] });
  });

  it("takes a day from the calendar, and leaves /date as typed on Escape", async () => {
    mockGets();
    renderWithClient(<NoteForm subjectType="contact" subjectId="cont_1" canSensitive={false} canSpeak={false} />);
    const box = screen.getByLabelText<HTMLTextAreaElement>("Note");
    await waitFor(() => { expect(box.placeholder).toContain("/date"); });
    type(box, "/date");
    const day = localDay(10);
    fireEvent.change(await screen.findByLabelText("Day to be reminded"), { target: { value: day } });
    fireEvent.click(screen.getByRole("button", { name: "Set reminder" }));
    expect(box.value).toBe(`${dateMark(day)} `);

    type(box, `${dateMark(day)} and /date`);
    await screen.findByRole("group", { name: "Remind me on" });
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByRole("group", { name: "Remind me on" })).toBeNull();
    expect(box.value).toBe(`${dateMark(day)} and /date`);

    type(box, "Call /date");
    await screen.findByRole("group", { name: "Remind me on" });
    type(box, "Call /dat"); // the /date it was for, edited away
    expect(screen.queryByRole("group", { name: "Remind me on" })).toBeNull();
    type(box, "Call /date");
    await screen.findByRole("group", { name: "Remind me on" });
    type(box, "Call /dated"); // typed on into another word
    expect(screen.queryByRole("group", { name: "Remind me on" })).toBeNull();
  });

  it("closes once the note is added with it open", async () => {
    mockGets();
    vi.spyOn(api, "POST").mockResolvedValue(ok({}));
    renderWithClient(<NoteForm subjectType="candidate" subjectId="cand_1" canSensitive={false} canSpeak={false} />);
    const box = screen.getByLabelText<HTMLTextAreaElement>("Note");
    await waitFor(() => { expect(box.placeholder).toContain("/date"); });
    type(box, "Ping /date");
    await screen.findByRole("group", { name: "Remind me on" });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() => { expect(box.value).toBe(""); });
    expect(screen.queryByRole("group", { name: "Remind me on" })).toBeNull();
  });

  it("is not offered to a role that does not see tasks: it would never be reminded", async () => {
    const get = mockGets([]);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({}));
    renderWithClient(<NoteForm subjectType="candidate" subjectId="cand_1" canSensitive={false} canSpeak={false} />);
    const box = screen.getByLabelText<HTMLTextAreaElement>("Note");
    await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/me"); });
    type(box, `Ping /date ${dateMark(localDay(2))}`);
    type(box, "Ping /date");
    expect(screen.queryByRole("group", { name: "Remind me on" })).toBeNull();
    type(box, `Ping ${dateMark(localDay(2))}`);
    expect(screen.queryByText(/^🔔/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).not.toHaveProperty("reminders");
  });

  it("sends no reminders for a note without days (or with a day already past), and says why the server refused one", async () => {
    mockGets();
    const post = vi.spyOn(api, "POST").mockResolvedValue(invalidField("reminders", "has too many days (at most 5)"));
    renderWithClient(<NoteForm subjectType="candidate" subjectId="cand_1" canSensitive={false} canSpeak={false} />);
    const box = screen.getByLabelText<HTMLTextAreaElement>("Note");
    type(box, "Met them 📅 1 Jan 2020");
    fireEvent.change(box, { target: { value: "Met them 📅 1 Jan 2020" } });
    expect(screen.queryByText(/^🔔/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).not.toHaveProperty("reminders");
    expect((await screen.findByRole("alert")).textContent).toBe("has too many days (at most 5)");
  });
});
