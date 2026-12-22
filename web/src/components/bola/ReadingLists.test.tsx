// What a benefits reading leaves to look at (1.253.1): Check these beside Not placed.
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ReadingLists } from "./ReadingLists";

afterEach(cleanup);

describe("what a reading leaves for the recruiter to look at", () => {
  it("lists what Bola's check found first, beside what fits no item", () => {
    render(<ReadingLists checkThese={["20 days in \u201c- Above 5 yrs: 20 days\u201d"]} notPlaced={["Probation: 3 months"]} />);
    const [checks, notPlaced] = screen.getAllByRole("region");
    expect(checks?.getAttribute("aria-label")).toBe("Check these");
    expect(within(checks as HTMLElement).getByText("20 days in \u201c- Above 5 yrs: 20 days\u201d")).toBeTruthy();
    expect(notPlaced?.getAttribute("aria-label")).toBe("Not placed");
    expect(within(notPlaced as HTMLElement).getByText("Probation: 3 months")).toBeTruthy();
  });

  it("shows nothing when there is nothing to look at, and a reading from before 1.253.1 has no list to check", () => {
    const { container } = render(<ReadingLists checkThese={[]} notPlaced={[]} />);
    expect(container.textContent).toBe("");
    render(<ReadingLists notPlaced={["Free parking"]} />);
    expect(screen.queryByRole("region", { name: "Check these" })).toBeNull();
    expect(screen.getByText("Free parking")).toBeTruthy();
  });
});
