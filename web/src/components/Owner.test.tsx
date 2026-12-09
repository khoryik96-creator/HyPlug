import { cleanup, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { Owner } from "./Owner";
import { renderWithClient } from "../test-utils";

afterEach(cleanup);
const save = () => Promise.resolve();

it("as a chip, shows the owner's initials, and no made-up initials for nobody", () => {
  renderWithClient(<Owner chip what="job" ownerId="usr_1" ownerName="Guok Wei" canChange={false} save={save} />);
  expect(screen.getByLabelText("Guok Wei").textContent).toBe("GW");
  cleanup();
  renderWithClient(<Owner chip what="job" ownerId={null} ownerName={null} canChange={false} save={save} />);
  expect(screen.getByText("Nobody")).toBeTruthy();
  expect(screen.queryByLabelText("Nobody")).toBeNull(); // not an "N" avatar
  expect(document.querySelector(".no-owner")).toBeTruthy();
});

it("keeps \"Owner:\" outside a chip", () => {
  renderWithClient(<Owner what="candidate" ownerId={null} ownerName={null} canChange={false} save={save} />);
  expect(screen.getByText(/Owner:/)).toBeTruthy();
});

it("says someone who left, not nobody, for an owner it cannot name", () => {
  renderWithClient(<Owner what="company" ownerId="usr_01jbz6w0m0k8q9x2r3s4t5v6z9" ownerName={null} canChange={false} save={save} />);
  expect(screen.getByText("Someone who left")).toBeTruthy();
  expect(screen.queryByText("Nobody")).toBeNull();
});
