import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// jsdom does no layout, so this reads the rules: on a phone the job tab ran under "Select all"
// because the tab and its group would not shrink below their full width.
const css = readFileSync(join(__dirname, "styles.css"), "utf8");
const sheet = new CSSStyleSheet();
sheet.replaceSync(css);
const rule = (selector: string) => [...sheet.cssRules].find((r): r is CSSStyleRule => r instanceof CSSStyleRule && r.selectorText === selector);

describe("the open records strip", () => {
  it.each([".open-tab-group", ".open-tab"])("lets %s shrink so a long name never runs under the actions", (selector) => {
    const style = rule(selector)?.style;
    expect(style).toBeDefined();
    expect(style?.getPropertyValue("flex-shrink") || style?.getPropertyValue("flex").split(" ")[1]).not.toBe("0");
    expect(style?.getPropertyValue("min-width")).toMatch(/^0(px)?$/);
  });
});
