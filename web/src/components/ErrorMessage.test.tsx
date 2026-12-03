// An action with no form of its own (a contact added from Find HR, a lead's
// company) says which field the server refused, so a field Settings made
// mandatory is named instead of "Some fields are invalid".
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { ApiError } from "../api/client";
import { ErrorMessage } from "./ErrorMessage";

afterEach(cleanup);

const refused = new ApiError({ error: { code: "VALIDATION_FAILED", message: "Some fields are invalid.", requestId: "req_1", details: { fields: [
  { field: "mobile", message: "is mandatory in your company's settings" },
  { field: "linkedinUrl", message: "is mandatory in your company's settings" },
] } } });

it("names the fields the server refused when asked to", () => {
  render(<ErrorMessage error={refused} fields />);
  expect(screen.getByText("Mobile: is mandatory in your company's settings")).toBeTruthy();
  expect(screen.getByText("LinkedIn: is mandatory in your company's settings")).toBeTruthy();
});

it("leaves them to the form otherwise", () => {
  render(<ErrorMessage error={refused} />);
  expect(screen.getByText("Some fields are invalid.")).toBeTruthy();
  expect(screen.queryByText(/Mobile/)).toBeNull();
});
