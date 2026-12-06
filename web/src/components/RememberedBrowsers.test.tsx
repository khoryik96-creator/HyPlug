import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient, sentBody } from "../test-utils";
import { RememberLimit } from "./RememberedBrowsers";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const key = ["me", "two-step"] as const;

describe("the longest a browser may be remembered (owners)", () => {
  it("saves a shorter limit", async () => {
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ maxDays: 30 }));
    renderWithClient(<RememberLimit value={90} statusKey={key} />);
    const limit = screen.getByLabelText<HTMLSelectElement>(/Remember a browser after the code for at most/);
    expect(limit.value).toBe("90");
    fireEvent.change(limit, { target: { value: "30" } });
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toEqual({ maxDays: 30 });
  });

  it("asks before never remembering (it forgets every browser remembered)", async () => {
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ maxDays: 0 }));
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    renderWithClient(<RememberLimit value={90} statusKey={key} />);
    const limit = screen.getByLabelText(/Remember a browser after the code for at most/);
    fireEvent.change(limit, { target: { value: "0" } });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(put).not.toHaveBeenCalled();
    fireEvent.change(limit, { target: { value: "0" } });
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toEqual({ maxDays: 0 });
  });
});
