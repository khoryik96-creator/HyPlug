import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as companion from "../companion";
import { renderWithClient } from "../test-utils";
import { GIVE_UP_MS } from "./linkedin/linkedinAsk";
import { LinkedinPageFinder } from "./LinkedinPageFinder";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("finding a company's LinkedIn page with the companion", () => {
  it("stops a search still running when the box goes away, so the companion is free again", async () => {
    vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: true, version: "1.6.0" });
    vi.spyOn(companion, "operationId").mockReturnValueOnce("op_1").mockReturnValueOnce("op_2");
    const call = vi.spyOn(companion, "companionCall").mockImplementation(((action: string) =>
      action === "cancel" ? Promise.resolve({}) : new Promise(() => undefined)));
    const { rerender } = renderWithClient(<LinkedinPageFinder name="Nusantara Logistik" value="" onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Find on LinkedIn" }));
    await waitFor(() => { expect(call).toHaveBeenCalledWith("companySearch", { operation_id: "op_1", name: "Nusantara Logistik" }, GIVE_UP_MS.search); });
    expect(call.mock.calls.some((c) => c[0] === "cancel")).toBe(false);

    rerender(<p>Panel closed</p>);
    await waitFor(() => { expect(call).toHaveBeenCalledWith("cancel", { operation_id: "op_1" }, 5_000); });
    expect(call.mock.calls.filter((c) => c[0] === "cancel")).toHaveLength(1);
  });

  it("drops what was found for a name once the name changes", async () => {
    vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: true, version: "1.6.0" });
    vi.spyOn(companion, "companionCall").mockResolvedValue({ companies: [{ url: "https://www.linkedin.com/company/nusantara-logistik/", name: "Nusantara Logistik", subtitle: "" }] });
    const { rerender } = renderWithClient(<LinkedinPageFinder name="Nusantara Logistik" value="" onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Find on LinkedIn" }));
    expect(await screen.findByRole("list", { name: "Found on LinkedIn" })).toBeTruthy();
    rerender(<LinkedinPageFinder name="Nusantara Logistik " value="" onChange={vi.fn()} />);
    expect(screen.getByRole("list", { name: "Found on LinkedIn" }), "the same name, spaced differently").toBeTruthy();
    rerender(<LinkedinPageFinder name="Nusantara Freight" value="" onChange={vi.fn()} />);
    await waitFor(() => { expect(screen.queryByRole("list", { name: "Found on LinkedIn" })).toBeNull(); });
  });

  it("with auto, looks at once and picks the one company of the same name, legal words aside (1.169.0)", async () => {
    vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: true, version: "1.18.2" });
    vi.spyOn(companion, "companionCall").mockResolvedValue({ companies: [
      { url: "https://www.linkedin.com/company/nexsap-solution/", name: "NexSap Solution Sdn. Bhd.", subtitle: "IT Services · Kuala Lumpur" },
      { url: "https://www.linkedin.com/company/nexsap-labs/", name: "NexSap Labs", subtitle: "" },
    ] });
    const onChange = vi.fn();
    renderWithClient(<LinkedinPageFinder name="NexSap Solution" value="" onChange={onChange} auto />);
    await waitFor(() => { expect(onChange).toHaveBeenCalledWith("https://www.linkedin.com/company/nexsap-solution/"); });
    expect(await screen.findByRole("list", { name: "Found on LinkedIn" }), "the others shown to pick from").toBeTruthy();
  });

  it("with auto, picks none when several have the name, and never looks when a page is there", async () => {
    vi.spyOn(companion, "useCompanion").mockReturnValue({ ready: true, version: "1.18.2" });
    const call = vi.spyOn(companion, "companionCall").mockResolvedValue({ companies: [
      { url: "https://www.linkedin.com/company/clarks/", name: "Clarks", subtitle: "" },
      { url: "https://www.linkedin.com/company/clarks-malaysia/", name: "Clarks Sdn Bhd", subtitle: "" },
    ] });
    const onChange = vi.fn();
    renderWithClient(<LinkedinPageFinder name="Clarks" value="" onChange={onChange} auto />);
    expect(await screen.findByRole("list", { name: "Found on LinkedIn" })).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
    cleanup();
    call.mockClear();
    renderWithClient(<LinkedinPageFinder name="Clarks" value="https://www.linkedin.com/company/clarks/" onChange={onChange} auto />);
    await new Promise((r) => { setTimeout(r, 30); });
    expect(call).not.toHaveBeenCalled();
  });
});
