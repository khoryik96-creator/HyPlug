import { describe, expect, it } from "vitest";

import { ballShader } from "./ballShader";
import { type DrawnLook, LOOKS } from "./looks";

const drawn = LOOKS.map((l) => l.id).filter((id): id is DrawnLook => id !== "classic");

describe("the light inside Bola's ball", () => {
  // The owner: "The aurora ought to pulsating inside the ball rather than being static".
  it.each(drawn)("pulses in the look %s, however small the ball", (look) => {
    for (const detail of [4, 7]) {
      const inside = ballShader(look, detail);
      expect(inside).toContain("float pulse(vec2 p)");
      expect(inside).toMatch(/beat = pulse\(p\)/);
      expect([...inside.matchAll(/\bbeat\b/g)].length).toBeGreaterThan(2); // and the light follows it
    }
  });
});
