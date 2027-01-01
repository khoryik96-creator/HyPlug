import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { failure, invalidField, ok, renderWithClient, sentBody } from "../../test-utils";
import { BlindAdForm, RewriteForm } from "./AdForms";
import type { Ad } from "./adState";
import { AD, LIVE, rewrite } from "./adTestKit";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const press = (name: string) => { fireEvent.click(screen.getByRole("button", { name })); };

describe("the blind ad's own form", () => {
  const form = () => {
    const onDone = vi.fn();
    renderWithClient(<BlindAdForm ad={AD} onDone={onDone} />);
    return onDone;
  };

  it("saves the title and the text, and says what is wrong with them", async () => {
    const patch = vi.spyOn(api, "PATCH").mockResolvedValueOnce(invalidField("blindDescription", "still names the client")).mockResolvedValue(ok(AD));
    const onDone = form();
    fireEvent.change(screen.getByLabelText("Blind text"), { target: { value: "Join Northwind!" } });
    press("Save blind ad");
    expect(await screen.findByText("still names the client")).toBeTruthy();
    expect(sentBody(patch)).toEqual({ version: 3, blindTitle: "Finance Manager", blindDescription: "Join Northwind!" });
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/^Blind text/), { target: { value: "  " } });
    press("Save blind ad");
    await waitFor(() => { expect(onDone).toHaveBeenCalledWith(true); });
    expect(sentBody(patch, 1), "emptied").toEqual({ version: 3, blindTitle: "Finance Manager", blindDescription: null });
  });

  it("never writes over a blind ad changed meanwhile", async () => {
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(failure("CONFLICT_STALE_VERSION", "Someone else changed this job ad.", undefined, 409));
    const onDone = form();
    press("Save blind ad");
    fireEvent.click(await screen.findByRole("button", { name: /^Reload their version/ }));
    expect(patch).toHaveBeenCalledOnce();
    expect(onDone).toHaveBeenCalledWith(false);
  });
});

describe("having the AI write the blind ad again", () => {
  const form = (ad: Ad) => {
    const onDone = vi.fn();
    renderWithClient(<RewriteForm ad={ad} onDone={onDone} />);
    return onDone;
  };

  it("sends the tone, the rewording, what else to take out and whether it goes up by itself", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(rewrite({ status: "queued" })));
    const onDone = form(AD);
    fireEvent.click(screen.getByLabelText("Concise"));
    fireEvent.click(screen.getByLabelText(/^Strong/));
    fireEvent.change(screen.getByLabelText("Also take out (optional)"), { target: { value: " Project Falcon " } });
    press("Write it again");
    await waitFor(() => { expect(onDone).toHaveBeenCalledWith(true); });
    expect(sentBody(post)).toEqual({ tone: "concise", strength: "high", removeAlso: "Project Falcon", whyJoinUs: null, publish: true });
  });

  it("keeps it as a draft if asked", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(rewrite({ status: "queued" })));
    form(AD);
    fireEvent.click(screen.getByLabelText(/^Keep it as a draft/));
    press("Write it again");
    await waitFor(() => { expect(sentBody(post)).toMatchObject({ publish: false }); });
  });

  it.each<[string, Ad]>([["up already", LIVE], ["closed", { ...AD, status: "closed" }], ["a draft that shows as written", { ...AD, publishBlind: false }]])(
    "asks nothing about putting up an ad that is %s, and never puts it up should it be taken down meanwhile", async (_, ad) => {
      const post = vi.spyOn(api, "POST").mockResolvedValue(ok(rewrite({ status: "queued" })));
      form(ad);
      expect(screen.queryByLabelText(/^Put it on your careers page/)).toBeNull();
      press("Write it again");
      await waitFor(() => { expect(post).toHaveBeenCalled(); });
      expect(sentBody(post)).toEqual({ tone: "professional", strength: "medium", removeAlso: null, whyJoinUs: null, publish: false });
    });

  it("says when the AI is off, and what it writes over", async () => {
    vi.spyOn(api, "POST").mockResolvedValue(failure("JOB_AD_BLIND_AI_OFF", "Rewriting needs the AI: set up an AI provider in Settings.", undefined, 409));
    const onDone = form({ ...AD, blindEdited: true });
    expect(screen.getByText("It takes the place of the blind ad you have now.")).toBeTruthy();
    press("Write it again");
    expect(await screen.findByText(/set up an AI provider/)).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
  });
});
