import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { phoneBox, withPlus } from "./phonePlus";

afterEach(cleanup);

describe("a phone number typed without its +", () => {
  it("gets its + when it can only be a whole international number", () => {
    expect(withPlus("919860470944")).toBe("+919860470944");
    expect(withPlus("60 12-345 6789")).toBe("+60 12-345 6789");
    expect(withPlus(" 60123456789")).toBe("+60123456789"); // the space in front goes too
    expect(withPlus("(60) 12-345 6789")).toBe("+60 12-345 6789"); // the code's brackets go
  });

  it("leaves local numbers, numbers with their + and anything else as typed", () => {
    for (const typed of ["012-345 6789", "0060123456789", "9123 4567", "9860470944", "+919860470944", "ext 1234567890", "", "1234567890123456", "15012345678", "1800 123 4567"]) {
      expect(withPlus(typed), typed).toBe(typed);
    }
  });

  it("is put in when the box is left", () => {
    function Box() {
      const [value, setValue] = useState("");
      return <input aria-label="Phone" value={value} onChange={(e) => { setValue(e.target.value); }} {...phoneBox(setValue)} />;
    }
    render(<Box />);
    const box = screen.getByLabelText<HTMLInputElement>("Phone");
    fireEvent.change(box, { target: { value: "919860470944" } });
    expect(box.value, "not while typing").toBe("919860470944");
    fireEvent.blur(box);
    expect(box.value).toBe("+919860470944");
  });
});
