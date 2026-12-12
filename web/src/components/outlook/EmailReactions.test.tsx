import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { ok, renderWithClient, sentBody } from "../../test-utils";
import { EmailReactions, whoReacted } from "./EmailReactions";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const me = { user: { id: "usr_1", name: "Khor Guok", email: "k@x.my" }, tenant: { id: "t", name: "Hyppies", careersSlug: "hyppies" }, role: "recruiter", permissions: [] };
const reactions = (r: Schemas["EmailReactionGroup"][]): Schemas["EmailReactions"] => ({ key: "cab1@mail.test", reactions: r });

describe("email reactions (1.182.0)", () => {
  it("shows who reacted and how, and adds or takes back the caller's own", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me" ? me : reactions([
      { reaction: "like", count: 2, mine: true, people: ["Khor G.", "Aina Rahman"] },
      { reaction: "celebrate", count: 1, mine: false, people: ["Daniel Lim"] },
    ])))) as never);
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(reactions([{ reaction: "celebrate", count: 1, mine: false, people: ["Daniel Lim"] }])));
    renderWithClient(<EmailReactions messageKey="cab1@mail.test" />);
    const bar = await screen.findByRole("group", { name: "Reactions" });
    const like = await within(bar).findByRole("button", { name: "Like: You and Aina Rahman" });
    expect(like.getAttribute("aria-pressed")).toBe("true");
    expect(like.textContent).toBe("👍 2");
    expect(within(bar).getByRole("button", { name: "Celebrate: Daniel Lim" }).getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(like);
    await waitFor(() => { expect(put).toHaveBeenCalledTimes(1); });
    expect(sentBody(put)).toEqual({ key: "cab1@mail.test", reaction: "like", on: false });
    await waitFor(() => { expect(within(bar).queryByRole("button", { name: /^Like/ })).toBeNull(); });

    fireEvent.click(within(bar).getByRole("button", { name: "React" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Heart" }));
    await waitFor(() => { expect(put).toHaveBeenCalledTimes(2); });
    expect(sentBody(put, 1)).toEqual({ key: "cab1@mail.test", reaction: "heart", on: true });
  });

  it("says who reacted in words", () => {
    expect(whoReacted(["Aina Rahman"], false)).toBe("Aina Rahman");
    expect(whoReacted(["Khor G."], true)).toBe("You");
    // The caller first (as the server lists them), whatever they were called when they reacted: nobody else is dropped.
    expect(whoReacted(["Khor G.", "Aina Rahman", "Daniel Lim"], true)).toBe("You, Aina Rahman and Daniel Lim");
    expect(whoReacted(["A", "B", "C", "D", "E"], false)).toBe("A, B and 3 others");
  });
});
