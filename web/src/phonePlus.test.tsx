import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "./api/client";
import { phoneBox, phonesRead, withPlus } from "./phonePlus";
import { ok } from "./test-utils";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("a phone number typed without its +", () => {
  it("gets its + when it can only be a whole international number", () => {
    expect(withPlus("919860470944")).toBe("+919860470944");
    expect(withPlus("60 12-345 6789")).toBe("+60 12-345 6789");
    expect(withPlus(" 60123456789")).toBe("+60123456789"); // the space in front goes too
    expect(withPlus("(60) 12-345 6789")).toBe("+60 12-345 6789"); // the code's brackets go
    expect(withPlus("65 9123 4567")).toBe("+65 9123 4567"); // ten digits may be one too (1.176.3)
  });

  it("leaves local numbers, numbers with their + and anything else as typed", () => {
    for (const typed of ["012-345 6789", "0060123456789", "9123 4567", "+919860470944", "ext 1234567890", "", "1234567890123456", "15012345678", "1800 123 4567"]) {
      expect(withPlus(typed), typed).toBe(typed);
    }
  });

  /** A phone box, and how the server reads each number (as a candidate's phone is read when saved). */
  function renderBox(reads: Record<string, string | null>, nextDoor: string[] = []) {
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: { number?: string } } }) => {
      const number = init?.params?.query?.number ?? "";
      return Promise.resolve(path === "/v1/candidates/phone-reading" ? ok({ e164: reads[number] ?? null, nextDoor: nextDoor.includes(number) }) : ok({}));
    }) as never);
    function Box() {
      const [value, setValue] = useState("");
      return <input aria-label="Phone" value={value} onChange={(e) => { setValue(e.target.value); }} {...phoneBox(setValue)} />;
    }
    render(<Box />);
    return { get, box: screen.getByLabelText<HTMLInputElement>("Phone") };
  }

  it("is put in when the box is left", async () => {
    const { box } = renderBox({ "919860470944": "+919860470944" });
    fireEvent.change(box, { target: { value: "919860470944" } });
    expect(box.value, "not while typing").toBe("919860470944");
    fireEvent.blur(box);
    await waitFor(() => { expect(box.value).toBe("+919860470944"); });
  });

  it("is put in for a number with its trunk 0 in brackets, which the server reads without it (final review of 1.136.1)", async () => {
    const { box } = renderBox({ "44 (0)20 7946 0958": "+442079460958" });
    fireEvent.change(box, { target: { value: "44 (0)20 7946 0958" } });
    fireEvent.blur(box);
    await waitFor(() => { expect(box.value).toBe("+44 (0)20 7946 0958"); });
  });

  it("is not put in where the server reads a local number of the agency's country (review of 1.136.0)", async () => {
    // An Indonesian mobile, typed in an agency whose country (HP_DEFAULT_PHONE_REGION) is Indonesia: not +81, Japan.
    const { get, box } = renderBox({ "812 3456 7890": "+6281234567890" });
    fireEvent.change(box, { target: { value: "812 3456 7890" } });
    fireEvent.blur(box);
    await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/candidates/phone-reading", { params: { query: { number: "812 3456 7890" } } }); });
    await new Promise((r) => setTimeout(r, 20));
    expect(box.value).toBe("812 3456 7890");
  });

  it("is put in when a form is saved too, where the server reads it so (review of 1.136.0)", async () => {
    const opened = { phone: "919860470944", mobile: "", office: "" }; // saved before 1.124.0, without its "+"
    const { get } = renderBox({ "919860470944": "+919860470944", "60123456789": "+60123456789", "812 3456 7890": "+6281234567890" });
    expect(await phonesRead({ phone: "919860470944", mobile: "60123456789", office: "812 3456 7890" }, opened, ["phone", "mobile", "office"]))
      .toEqual({ phone: "919860470944", mobile: "+60123456789", office: "812 3456 7890" }); // a phone left as it was opened is sent as it was
    const asked = (get.mock.calls as unknown[][]).map((call) => (call[1] as { params: { query: { number: string } } }).params.query.number);
    expect(asked.sort()).toEqual(["60123456789", "812 3456 7890"]);

    get.mockRejectedValue(new Error("offline"));
    expect(await phonesRead({ ...opened, mobile: "447911123456" }, opened, ["mobile"]), "not read: as typed, for the server to say")
      .toEqual({ ...opened, mobile: "447911123456" });
  });

  it("gets a next-door country's code where the server reads the number there (1.176.3)", async () => {
    const { box } = renderBox({ "9123 4567": "+6591234567", "65 9123 4567": "+6591234567" }, ["9123 4567"]);
    fireEvent.change(box, { target: { value: "9123 4567" } });
    fireEvent.blur(box);
    await waitFor(() => { expect(box.value, "a Singapore number from a Malaysian agency").toBe("+65 9123 4567"); });
    fireEvent.change(box, { target: { value: "65 9123 4567" } });
    fireEvent.blur(box);
    await waitFor(() => { expect(box.value, "its code typed without the +").toBe("+65 9123 4567"); });
  });

  it("leaves eight digits the server reads as no number", async () => {
    const { get, box } = renderBox({});
    fireEvent.change(box, { target: { value: "5123 4567" } });
    fireEvent.blur(box);
    await waitFor(() => { expect(get).toHaveBeenCalled(); });
    await new Promise((r) => setTimeout(r, 20));
    expect(box.value).toBe("5123 4567");
  });

  it("asks nothing for a number that is plainly local", () => {
    const { get, box } = renderBox({});
    fireEvent.change(box, { target: { value: "012-345 6789" } });
    fireEvent.blur(box);
    expect(get).not.toHaveBeenCalled();
    expect(box.value).toBe("012-345 6789");
  });
});
