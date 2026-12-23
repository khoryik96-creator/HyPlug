import { cleanup, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { CompanyPicker } from "./CompanyPicker";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("begins the search with a name it is given, as if typed (1.256.0)", async () => {
  const get = vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [{ id: "comp_1", name: "Northwind Trading Sdn Bhd", country: "MY", city: "Klang" }] }));
  renderWithClient(<CompanyPicker value={null} onChange={() => undefined} start="Northwind" />);
  expect(await screen.findByRole("button", { name: /^Northwind Trading Sdn Bhd \[MY\]/ })).toBeTruthy();
  expect(screen.getByPlaceholderText<HTMLInputElement>("Search companies").value).toBe("Northwind");
  expect(get).toHaveBeenCalledWith("/v1/companies", { params: { query: { q: "Northwind", limit: 8 } } });
});
