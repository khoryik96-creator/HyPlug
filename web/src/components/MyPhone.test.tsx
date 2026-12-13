import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient, sentBody } from "../test-utils";
import { MyPhone } from "./MyPhone";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("saves the phone clients see on your shortlist links, and removes it when cleared", async () => {
  vi.spyOn(api, "GET").mockResolvedValue(ok({ phone: null }));
  const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ phone: "+60 12 345 6789" }));
  renderWithClient(<MyPhone />);
  const box = await screen.findByLabelText("Phone number, with the country code");
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save phone" });
  expect(save.disabled, "nothing changed yet").toBe(true);
  fireEvent.change(box, { target: { value: " +60 12 345 6789 " } });
  fireEvent.click(save);
  await waitFor(() => { expect(put).toHaveBeenCalled(); });
  expect(put.mock.calls[0]?.[0]).toBe("/v1/me/phone");
  expect(sentBody(put)).toEqual({ phone: "+60 12 345 6789" });
  expect((await screen.findByLabelText<HTMLInputElement>("Phone number, with the country code")).value).toBe("+60 12 345 6789");
  expect((await screen.findByRole("status")).textContent, "it says it is saved").toBe("Saved.");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save phone" }).disabled, "nothing new to save").toBe(true);

  put.mockResolvedValue(ok({ phone: null }));
  fireEvent.change(screen.getByLabelText("Phone number, with the country code"), { target: { value: "  " } });
  fireEvent.click(screen.getByRole("button", { name: "Save phone" }));
  await waitFor(() => { expect(put).toHaveBeenCalledTimes(2); });
  expect(sentBody(put, 1), "blank removes it").toEqual({ phone: null });
});
