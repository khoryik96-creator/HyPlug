import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { BolaFold, FOLD_AT } from "./BolaFold";

afterEach(cleanup);

describe("BolaFold", () => {
  it("shows a short answer as it is, with nothing to unfold", () => {
    render(<BolaFold text="Dana Lim fits: she ran month-end close for 5 years." />);
    expect(screen.getByText(/ran month-end close/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.querySelector(".bola-folded")).toBeNull();
  });

  it("folds a long answer to its first lines, with Show more and Show less (the owner: no blocks to scroll)", () => {
    const long = "Arif Rahman has led payroll teams at two logistics firms. ".repeat(10);
    expect(long.length).toBeGreaterThan(FOLD_AT);
    render(<BolaFold text={long} />);
    expect(document.querySelector(".bola-folded")).not.toBeNull();
    const more = screen.getByRole("button", { name: "Show more" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    expect(document.querySelector(".bola-folded")).toBeNull();
    const less = screen.getByRole("button", { name: "Show less" });
    expect(less.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(less);
    expect(document.querySelector(".bola-folded")).not.toBeNull();
  });
});
