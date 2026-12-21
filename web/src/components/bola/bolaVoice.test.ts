import { afterEach, describe, expect, it } from "vitest";

import { pickVoice, saveVoiceOn, savedVoiceOn, sentences, spoken } from "./bolaVoice";

const v = (lang: string, localService: boolean, isDefault = false) => ({ lang, localService, default: isDefault, name: `${lang}${localService ? "" : " online"}` });

afterEach(() => { localStorage.removeItem("hyplug.bola.voice"); });

describe("Bola's voice", () => {
  it("reads with the computer's own English voice, British or Malaysian first, never an online one", () => {
    expect(pickVoice([v("en-US", true), v("en-GB", false), v("en-GB", true)])?.name).toBe("en-GB");
    expect(pickVoice([v("ms-MY", true), v("en_MY", true)])?.name, "written with an underscore too").toBe("en_MY");
    expect(pickVoice([v("en-IN", true), v("fr-FR", true)])?.name, "any English one before another language").toBe("en-IN");
    expect(pickVoice([v("en-GB", false), v("en-US", false)]), "only online voices: none").toBeNull();
    expect(pickVoice([])).toBeNull();
  });

  it("reads an answer without the marks that are only for the screen, pausing after each point", () => {
    expect(spoken("**Dana Lim** first:\n- her interview is on Friday\n- the prep call is due\n\n1. Call her")).toBe(
      "Dana Lim first: her interview is on Friday. the prep call is due. Call her.");
    expect(spoken("See [Mei Tan](#/candidates/cand_1) for the role.")).toBe("See Mei Tan for the role.");
    expect(spoken("# Next\nAll done!")).toBe("Next. All done!");
    expect(spoken("  \n ")).toBe("");
  });

  it("reads an answer a sentence at a time, so the first starts as soon as it is there (1.243.0)", () => {
    expect(sentences("Dana Lim first: her interview is on Friday at 10.30am. Arif Rahman waits! Is Mei Tan next? \"Yes.\" Call her."))
      .toEqual(["Dana Lim first: her interview is on Friday at 10.30am.", "Arif Rahman waits!", "Is Mei Tan next?", "\"Yes.\"", "Call her."]);
    expect(sentences("")).toEqual([]);
  });

  it("is off until it is turned on, and remembered in this browser", () => {
    expect(savedVoiceOn()).toBe(false);
    saveVoiceOn(true);
    expect(savedVoiceOn()).toBe(true);
    saveVoiceOn(false);
    expect(savedVoiceOn()).toBe(false);
  });
});
