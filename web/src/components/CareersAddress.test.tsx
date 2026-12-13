import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { failure, ok, renderWithClient, sentBody } from "../test-utils";
import { CareersAddress, tidySlug } from "./CareersAddress";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const me = { tenant: { id: "ten_1", name: "Hyppies", careersSlug: "hyppies-trial" } };

describe("careers page address (1.181.0)", () => {
  it("shows the address, and changes it as typed, tidied", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(me));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ ...me.tenant, careersSlug: "hyppies-recruitment" }));
    renderWithClient(<CareersAddress />);
    const box = await screen.findByRole("textbox", { name: "Careers page address" });
    await waitFor(() => { expect((box as HTMLInputElement).value).toBe("hyppies-trial"); });
    expect(screen.getByRole("button", { name: "Save" }).hasAttribute("disabled"), "nothing changed").toBe(true);
    fireEvent.change(box, { target: { value: "Hyppies Recruitment" } });
    expect(screen.getByRole("link", { name: `${window.location.origin}/careers/hyppies-recruitment` })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(put).toHaveBeenCalledTimes(1); });
    expect(put.mock.calls[0]?.[0]).toBe("/v1/agency/careers-address");
    expect(sentBody(put)).toEqual({ slug: "Hyppies Recruitment" });
  });

  it("shows the address saved at once, not the one before while the company is read again (1.182.2)", async () => {
    vi.spyOn(api, "GET").mockResolvedValueOnce(ok(me)).mockReturnValue(new Promise(() => undefined));
    vi.spyOn(api, "PUT").mockResolvedValue(ok({ ...me.tenant, careersSlug: "hyppies-recruitment" }));
    renderWithClient(<CareersAddress />);
    const box = await screen.findByRole("textbox", { name: "Careers page address" });
    await waitFor(() => { expect((box as HTMLInputElement).value).toBe("hyppies-trial"); });
    fireEvent.change(box, { target: { value: "Hyppies Recruitment" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect((box as HTMLInputElement).value).toBe("hyppies-recruitment"); });
  });

  it("says when another company has the address", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(me));
    vi.spyOn(api, "PUT").mockResolvedValue(failure("CAREERS_ADDRESS_TAKEN", "Another company's careers page has the address maju (or had it): choose another.", undefined, 409));
    renderWithClient(<CareersAddress />);
    const box = await screen.findByRole("textbox", { name: "Careers page address" });
    fireEvent.change(box, { target: { value: "maju" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Another company's careers page has the address maju/)).toBeTruthy();
  });

  it("tidies an address as the server does", () => {
    expect(tidySlug("  Hyppies  Recruitment Sdn. Bhd. ")).toBe("hyppies-recruitment-sdn-bhd");
    expect(tidySlug("--Maju--")).toBe("maju");
  });
});
