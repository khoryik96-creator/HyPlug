import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ballSize, LARGEST, onSize, showSize, SMALLEST, START_SIZE } from "./bolaSize";
import { smallness } from "./look/painter";
import { clearOf } from "./bolaClear";
import { clampTo, EDGE, sideOf } from "./bolaThrow";
import { guideBall } from "./guide/flight";

afterEach(() => { showSize(undefined); });

describe("how large Bola's ball is", () => {
  it("starts a bit larger than the bar's icons, and never leaves its limits", () => {
    expect(ballSize()).toBe(START_SIZE);
    expect(START_SIZE).toBe(40); // the owner: slightly smaller than the 48 it was
    showSize(500);
    expect(ballSize()).toBe(LARGEST);
    showSize(3);
    expect(ballSize()).toBe(SMALLEST);
    showSize(undefined);
    expect(ballSize()).toBe(START_SIZE);
  });

  it("starts as large in the page's CSS, and drawn like the larger ones: only smaller, not as an icon", () => {
    expect(readFileSync("src/components/bola/bolaLook.css", "utf8")).toContain(`--bola-size: ${String(START_SIZE)}px;`);
    expect(smallness(START_SIZE), "as at 48, its lines clear").toBeLessThan(0.4);
    expect([smallness(SMALLEST), smallness(36)]).toEqual([1, 1]);
  });

  it("tells the page's CSS and who asked, once for each change", () => {
    const told = vi.fn(), stop = onSize(told);
    showSize(52);
    showSize(52);
    expect(told).toHaveBeenCalledTimes(1);
    expect(document.documentElement.style.getPropertyValue("--bola-size")).toBe("52px");
    stop();
    showSize(40);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it("is what its motion goes by: it stays inside the window and beside the page's words", () => {
    const box = { w: 1000, h: 800 };
    showSize(56);
    expect(clampTo({ x: 5000, y: 5000 }, box)).toEqual({ x: 1000 - 56 - EDGE, y: 800 - 56 - EDGE });
    expect(sideOf({ x: 480, y: 0 }, box), "by its middle").toBe("right");
    const word = { left: 340, top: 300, right: 400, bottom: 320 }; // clear of a ball of 24 at 300, not of one of 56
    const at = clearOf({ x: 300, y: 290 }, [word], box);
    expect(at.x + 56 <= word.left || at.y + 56 <= word.top || at.y >= word.bottom || at.x >= word.right).toBe(true);
    expect(at).not.toEqual({ x: 300, y: 290 });
    showSize(24);
    expect(clearOf({ x: 300, y: 290 }, [word], box)).toEqual({ x: 300, y: 290 });
  });

  it("flies as large in a tutorial, and never too small to follow", () => {
    showSize(56);
    expect(guideBall()).toBe(56);
    showSize(24);
    expect(guideBall()).toBe(30);
  });
});
