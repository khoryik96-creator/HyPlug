// While the AI still writes a call's notes (1.291.0), what it has written so
// far shows in the boxes it will stand in: on a screening call, a candidate's
// update call and a contact's call. It is only shown until all of it is there.
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../api/client";
import { ok, RECRUITER, renderWithClient, sentBody, testCandidate, testFieldSettings } from "../test-utils";
import { ContactCall } from "./ContactCall";
import { CandidateCall } from "./ReferenceCheck";
import { ScreeningCall } from "./ScreeningCall";

const CALLER: Permission[] = [...RECRUITER, "notes:create", "notes.sensitive:read", "dictations:create"];
const cand = testCandidate({ id: "cand_1" });
const contact = { id: "cont_1", fullName: "Aisyah Rahman", companyName: "Maju Foods", version: 1 };
const SORT = "/v1/dictations/sorts/{sortId}";

let sort: Partial<Schemas["DictationSort"]>; // how far the AI is
beforeEach(() => {
  sort = {};
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/settings/fields" ? testFieldSettings()
      : path === SORT ? { id: "dso_1", status: "sorting", sections: [], other: null, error: null, ...sort }
        : path === "/v1/me" ? { user: { id: "usr_1", email: "aina@agency.test", name: "Aina" }, permissions: [] }
          : path === "/v1/candidates/{candidateId}" ? cand
            : path === "/v1/contacts/{contactId}" ? contact
              : path === "/v1/candidates/{candidateId}/documents" ? { items: [] }
                : { enabled: false, usedTokens: 0, monthlyTokens: 0, usedPercent: 0 },
  ))) as never);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); sessionStorage.clear(); window.location.hash = ""; });

const posts = () => vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "dso_1", status: "sorting", sections: [], other: null, error: null }));
const box = (label: string) => screen.getByLabelText<HTMLTextAreaElement>(label);
/** What shows in a box that is not its own text: what the AI has written for it so far. */
const coming = (label: string) => {
  const shown = box(label).closest(".call-box")?.querySelector(".call-box-coming");
  return shown ? Array.from(shown.children).slice(1).map((line) => line.textContent).join("") : null;
};
/** The server's next answer on how the sort goes, a second later. */
const next = async (now: Partial<Schemas["DictationSort"]>) => {
  sort = now;
  await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
};
async function sorting(page: ReactElement) {
  renderWithClient(page);
  fireEvent.change(await screen.findByLabelText("Call notes"), { target: { value: "anything" } });
  await act(async () => { await vi.advanceTimersByTimeAsync(50); });
  fireEvent.click(screen.getByRole("button", { name: "Sort into the boxes" }));
  await next({});
}

describe("a call's notes while the AI writes them", () => {
  it("show line by line on a screening call, with what is typed meanwhile left as it is, and are put in once", async () => {
    const post = posts();
    await sorting(<ScreeningCall candidateId="cand_1" permissions={CALLER} />);
    expect(coming("RFL")).toBeNull();
    fireEvent.change(box("RFL"), { target: { value: "Keen to move." } });

    await next({ sections: [{ key: "rfl", text: "- No growth" }] });
    expect(coming("RFL")).toBe("- No growth");
    expect(coming("LF")).toBeNull();
    await next({ other: "- Has a cat", sections: [{ key: "rfl", text: "- No growth\n- Boss left" },
      { key: "current_salary", text: "- Basic: RM 8,200" }, { key: "notice_period", text: "1 month" }] });
    expect(coming("RFL")).toBe("- No growth\n- Boss left");
    expect(coming("Salary notes"), "talk about pay, where it goes").toBe("CS: - Basic: RM 8,200");
    expect(coming("Other notes")).toBe("NP: 1 month\n- Has a cat");
    // Only shown: the boxes are the person's until all of it is there, and nothing is saved before.
    expect([box("RFL").value, box("Salary notes").value, box("Other notes").value]).toEqual(["Keen to move.", "", ""]);
    expect(screen.queryByRole("button", { name: "Save the call" }), "Save says why it waits").toBeNull();
    fireEvent.change(box("RFL"), { target: { value: "Keen to move. Calls back." } });
    expect(coming("RFL")).toBe("- No growth\n- Boss left");

    await next({ status: "done", other: "- Has a cat\n- Drives", sections: [{ key: "rfl", text: "- No growth\n- Boss left\n- Long commute" },
      { key: "current_salary", text: "- Basic: RM 8,200\n- No bonus" }, { key: "notice_period", text: "1 month" }] });
    expect(box("RFL").value).toBe("Keen to move. Calls back.\n- No growth\n- Boss left\n- Long commute");
    expect(box("Salary notes").value).toBe("CS: - Basic: RM 8,200\n- No bonus");
    expect(box("Other notes").value).toBe("NP: 1 month\n- Has a cat\n- Drives");
    expect(document.querySelector(".call-box-coming"), "in the boxes themselves now").toBeNull();
    expect(box("Call notes").value).toBe("");
    const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save the call" });
    await waitFor(() => { expect(save.disabled).toBe(false); });
    fireEvent.click(save);
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    expect((sentBody(post, 1) as { notes: string }).notes)
      .toBe("RFL: Keen to move. Calls back.\n- No growth\n- Boss left\n- Long commute\n\nNP: 1 month\n- Has a cat\n- Drives");
  });

  it("go again when the AI could not sort them after all: nothing of them is in a box", async () => {
    posts();
    await sorting(<ScreeningCall candidateId="cand_1" permissions={CALLER} />);
    await next({ sections: [{ key: "rfl", text: "- No growth" }] });
    expect(coming("RFL")).toBe("- No growth");
    await next({ status: "failed", error: "The AI is off." });
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toContain("The AI is off.");
    expect(document.querySelector(".call-box-coming")).toBeNull();
    expect(box("RFL").value).toBe("");
    expect(box("Call notes").value, "the words stay, to sort again").toBe("anything");
  });

  it("show on a candidate's update call as on a screening call", async () => {
    posts();
    await sorting(<CandidateCall candidateId="cand_1" type="update" permissions={CALLER} />);
    await next({ other: "- Has a cat", sections: [{ key: "next_steps", text: "- Call on Friday" }, { key: "expected_salary", text: "- Wants a car" },
      { key: "notice_period", text: "2 weeks" }] });
    expect(coming("Next steps")).toBe("- Call on Friday");
    expect(coming("Salary notes")).toBe("ES: - Wants a car");
    expect(coming("Other notes")).toBe("NP: 2 weeks\n- Has a cat");
  });

  it("show on a contact's call, what fits no section in Other notes", async () => {
    posts();
    await sorting(<ContactCall contactId="cont_1" type="bd" permissions={["notes:create", "dictations:create"]} />);
    await next({ other: "- Moving office", sections: [{ key: "next_steps", text: "- Send terms" }] });
    expect(coming("Next steps")).toBe("- Send terms");
    expect(coming("Other notes")).toBe("- Moving office");
  });
});
