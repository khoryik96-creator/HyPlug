import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { AiError, ended, fixedInSettings, withoutSettingsPointer } from "./AiError";

const REFUSED = "your company's AI key was refused (an owner or admin can fix it in Settings > AI provider)";

afterEach(() => { cleanup(); });

describe("an AI failure shown where the AI was used", () => {
  it("links Settings > AI provider, where a refused key is fixed", () => {
    render(<p>No answer: <AiError text={REFUSED} /></p>);
    const link = screen.getByRole("link", { name: "Settings > AI provider" });
    expect(link.getAttribute("href")).toBe("#/ai-provider");
    expect(link.closest("p")?.textContent).toBe(`No answer: ${REFUSED}`);
  });

  it("leaves other failures as they are, and shows nothing for none", () => {
    const { container } = render(<p><AiError text="the AI provider did not answer in time" /><AiError text={null} /></p>);
    expect(container.textContent).toBe("the AI provider did not answer in time");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("tells settings problems from outages, ends sentences once, and drops the pointer on the settings page", () => {
    expect(fixedInSettings(REFUSED)).toBe(true);
    expect(fixedInSettings("the AI provider could not be reached")).toBe(false);
    expect(fixedInSettings(null)).toBe(false);
    expect(ended(REFUSED)).toBe(`${REFUSED}.`);
    expect(ended("The file was empty.")).toBe("The file was empty.");
    expect(withoutSettingsPointer(REFUSED)).toBe("your company's AI key was refused");
    expect(withoutSettingsPointer("the AI provider refused the API key: check it in Settings > AI provider")).toBe("the AI provider refused the API key");
    expect(withoutSettingsPointer("no credit left: top it up")).toBe("no credit left: top it up");
  });
});
