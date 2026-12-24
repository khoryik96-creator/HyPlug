import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { failure, ok, renderWithClient, sentBody } from "../test-utils";
import { AiProvider } from "./AiProvider";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const none = { model: null, keyHint: null, updatedAt: null, check: null };
const state = (over: Record<string, unknown> = {}) => ({
  active: "server", serverAvailable: false, keysSupported: true,
  providers: [{ provider: "deepseek", ...none }, { provider: "claude", ...none }, { provider: "openai", ...none }],
  ...over,
});
const withClaude = state({
  active: "claude",
  providers: [
    { provider: "deepseek", ...none },
    { provider: "claude", model: "claude-opus-5-5", keyHint: "…5678", updatedAt: "2026-11-06T00:00:00Z",
      check: { status: "failed", message: "the AI provider refused the API key", checkedAt: "2026-11-06T00:00:00Z" } },
    { provider: "openai", ...none },
  ],
});

describe("AI provider settings", () => {
  it("offers Qwen with its own key, Model Studio's default model and where to get a key", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(state({ providers: [...state().providers as object[], { provider: "qwen", ...none }] })));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(state()));
    renderWithClient(<AiProvider />);
    const card = await screen.findByRole("region", { name: "Qwen" });
    expect(within(card).getByText("Alibaba Cloud")).toBeTruthy();
    expect(within(card).getByLabelText<HTMLInputElement>("Model").value).toBe("qwen-plus");
    expect(within(card).getByRole("link", { name: "Get a key" }).getAttribute("href")).toContain("modelstudio.console.alibabacloud.com");
    expect(screen.getByRole("radio", { name: "Qwen" })).toHaveProperty("disabled", true);
    fireEvent.change(within(card).getByLabelText("API key"), { target: { value: "sk-qwen-secret-1234" } });
    fireEvent.click(within(card).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(put.mock.calls[0]?.[1]).toMatchObject({ params: { path: { aiProvider: "qwen" } }, body: { model: "qwen-plus", apiKey: "sk-qwen-secret-1234" } });
  });

  it("saves a key with the default model and never shows it back", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(state()));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(withClaude));
    renderWithClient(<AiProvider />);
    const card = await screen.findByRole("region", { name: "Claude" });
    fireEvent.click(within(card).getByRole("button", { name: "Save" })); // no key yet
    expect(put).not.toHaveBeenCalled();
    expect(within(card).getByLabelText<HTMLInputElement>("API key").validity.valueMissing).toBe(true);
    expect(screen.getByRole("radio", { name: "Claude" })).toHaveProperty("disabled", true);
    fireEvent.change(within(card).getByLabelText("API key"), { target: { value: " sk-ant-secret-5678 " } });
    fireEvent.click(within(card).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toEqual({ model: "claude-opus-5-5", apiKey: "sk-ant-secret-5678" });
    expect((await within(card).findByText(/refused this key/)).textContent)
      .toBe("Claude refused this key. Copy a working key from platform.claude.com, paste it below and save.");
    expect(within(card).getByLabelText("API key (saved: …5678)")).toHaveProperty("value", "");
    expect(screen.queryByText(/sk-ant-secret/)).toBeNull();
  });

  it("switches the provider in use", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(withClaude));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ ...withClaude, active: "off" }));
    renderWithClient(<AiProvider />);
    expect(await screen.findByRole("radio", { name: "Claude" })).toHaveProperty("checked", true);
    fireEvent.click(screen.getByRole("radio", { name: "Off" }));
    await waitFor(() => { expect(sentBody(put)).toEqual({ provider: "off" }); });
    expect(await screen.findByRole("radio", { name: "Off" })).toHaveProperty("checked", true);
  });

  it("offers the server's own AI only when the server has one, and says when keys cannot be saved", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(state({ serverAvailable: true, keysSupported: false })));
    renderWithClient(<AiProvider />);
    expect(await screen.findByRole("radio", { name: "Server default" })).toHaveProperty("checked", true);
    expect(screen.getByRole("alert").textContent).toContain("HP_AI_KEYS_SECRET");
  });

  // Review of 1.47.0: a key whose check could not run while paid AI was
  // paused showed "Not working" though nothing was wrong with it.
  it("says a key was not checked while paid AI was paused, never that it does not work", async () => {
    const message = "Paid AI is paused on this server, so no key is checked (Settings > System turns it back on).";
    vi.spyOn(api, "GET").mockResolvedValue(ok(state({
      providers: [{ provider: "deepseek", ...none }, { provider: "claude", model: "claude-opus-5-5", keyHint: "…5678", updatedAt: "2026-11-06T00:00:00Z",
        check: { status: "paused", message, checkedAt: "2026-11-06T00:00:00Z" } }, { provider: "openai", ...none }],
    })));
    renderWithClient(<AiProvider />);
    const card = await screen.findByRole("region", { name: "Claude" });
    expect(within(card).getByText("Not checked")).toBeTruthy();
    expect(within(card).queryByText("Not working")).toBeNull();
    expect(within(card).getByText(/so no key is checked/)).toBeTruthy();
  });

  // DeepSeek renamed its model (1.261.10): the AI worker sends the new name for an older one that is saved.
  it("starts DeepSeek with the name its model has now, and finds nothing wrong with an older one that is saved", async () => {
    const get = vi.spyOn(api, "GET").mockResolvedValue(ok(state()));
    renderWithClient(<AiProvider />);
    const deepSeek = async () => within(await screen.findByRole("region", { name: "DeepSeek" }));
    expect((await deepSeek()).getByLabelText<HTMLInputElement>("Model").value).toBe("deepseek-flash");
    cleanup();

    get.mockResolvedValue(ok(state({ active: "deepseek", providers: [
      { provider: "deepseek", model: "deepseek-v4-flash", keyHint: "…1234", updatedAt: "2026-11-06T00:00:00Z",
        check: { status: "ok", message: null, checkedAt: "2026-11-06T00:00:00Z" } }] })));
    renderWithClient(<AiProvider />);
    const card = await deepSeek();
    expect(card.getByLabelText<HTMLInputElement>("Model").value, "shown as it was saved").toBe("deepseek-v4-flash");
    expect(card.getByText("Working")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.querySelector(".warning")).toBeNull();
  });

  // The owner asked whether a key "can be random digits" (1.253.15): no, and it is said at once, in words.
  it("shows why a key that cannot be the provider's was refused, until it is changed", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(state()));
    const said = "This doesn't look like a DeepSeek API key: they start with sk-. Copy it again from platform.deepseek.com > API keys.";
    vi.spyOn(api, "PUT").mockResolvedValue(failure("AI_PROVIDER_KEY_FORMAT", said, { fields: [{ field: "apiKey", message: said }] }, 422));
    renderWithClient(<AiProvider />);
    const card = await screen.findByRole("region", { name: "DeepSeek" });
    const key = within(card).getByLabelText("API key");
    fireEvent.change(key, { target: { value: "12345678" } });
    fireEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect((await within(card).findByRole("alert")).textContent).toContain(said);
    expect(key.getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(key, { target: { value: "sk-" } });
    expect(within(card).queryByRole("alert"), "gone once the key is changed").toBeNull();
    expect(key.getAttribute("aria-invalid")).toBeNull();
  });

  it("says that a key pasted into the Model box goes in the other one, until it is changed", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(state()));
    const said = "must be a model name, e.g. deepseek-flash: an API key goes in the API key box";
    vi.spyOn(api, "PUT").mockResolvedValue(failure("VALIDATION_FAILED", "Some fields are invalid.", { fields: [{ field: "model", message: said }] }, 400));
    renderWithClient(<AiProvider />);
    const card = await screen.findByRole("region", { name: "DeepSeek" });
    fireEvent.change(within(card).getByLabelText("Model"), { target: { value: "sk-test-0000aaaa1111bbbb" } });
    fireEvent.change(within(card).getByLabelText("API key"), { target: { value: "sk-test-0000aaaa1111bbbb" } });
    fireEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect((await within(card).findByRole("alert")).textContent).toContain(`Model: ${said}`);
    fireEvent.change(within(card).getByLabelText("Model"), { target: { value: "deepseek-flash" } });
    expect(within(card).queryByRole("alert"), "gone once the model is changed").toBeNull();
  });

  it("says why a provider whose key failed its check cannot be chosen, and that it is not used", async () => {
    const failed = state({
      active: "server",
      providers: [{ provider: "deepseek", model: "deepseek-flash", keyHint: "…1234", updatedAt: "2026-12-22T00:00:00Z", check: { status: "failed",
        message: "your company's AI key was refused (an owner or admin can fix it in Settings > AI provider)", checkedAt: "2026-12-22T00:00:00Z" } },
      { provider: "claude", model: "claude-opus-5-5", keyHint: "…5678", updatedAt: "2026-12-22T00:00:00Z", check: { status: "failed",
        message: "the AI provider account has no credit left: top it up, or switch provider", checkedAt: "2026-12-22T00:00:00Z" } },
      { provider: "openai", ...none }],
    });
    vi.spyOn(api, "GET").mockResolvedValue(ok(failed));
    const refused = "DeepSeek refused this key when it was checked, so it cannot be used. "
      + "Copy a working key from platform.deepseek.com > API keys, save it, then choose DeepSeek again.";
    vi.spyOn(api, "PUT").mockResolvedValue(failure("AI_PROVIDER_CHECK_FAILED", refused, undefined, 409));
    renderWithClient(<AiProvider />);
    const card = await screen.findByRole("region", { name: "DeepSeek" });
    expect(within(card).getByText(/refused this key/).textContent)
      .toBe("DeepSeek refused this key, so it is not used. Copy a working key from platform.deepseek.com, paste it below and save.");
    expect(within(card).getByRole("link", { name: "platform.deepseek.com" }).getAttribute("href")).toBe("https://platform.deepseek.com/api_keys");
    expect(within(card).getByText("Not working")).toBeTruthy();
    const claude = screen.getByRole("region", { name: "Claude" });
    expect(within(claude).getByText("The AI provider account has no credit left: top it up, or switch provider.")).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: "DeepSeek" }));
    expect((await screen.findByText(/cannot be used/)).textContent).toBe(refused);
    expect(screen.getByRole("radio", { name: "Off" })).toHaveProperty("checked", true);

    // The person does what it says: a working key is saved, and DeepSeek is in use.
    vi.spyOn(api, "PUT").mockResolvedValue(ok({ ...failed, active: "deepseek", providers: [
      { provider: "deepseek", model: "deepseek-flash", keyHint: "…9999", updatedAt: "2026-12-22T01:00:00Z", check: { status: "ok", message: null, checkedAt: "2026-12-22T01:00:00Z" } },
      ...failed.providers.slice(1)] }));
    fireEvent.change(within(card).getByLabelText("API key (saved: …1234)"), { target: { value: "sk-test-9999" } });
    fireEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await within(card).findByText("Working")).toBeTruthy();
    expect(within(card).getByText("In use")).toBeTruthy();
    expect(screen.queryByText(/cannot be used/), "the refusal is over").toBeNull();
  });

  // Check asks again about the saved model: the card says to save a corrected one.
  it("says a model the provider does not offer is changed here and saved", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(state({ active: "deepseek", providers: [
      { provider: "deepseek", model: "deepseek-typo", keyHint: "…1234", updatedAt: "2026-12-22T00:00:00Z", check: { status: "failed",
        message: "the AI provider does not offer the model 'deepseek-typo': change it in Settings > AI provider", checkedAt: "2026-12-22T00:00:00Z" } }] })));
    renderWithClient(<AiProvider />);
    const card = await screen.findByRole("region", { name: "DeepSeek" });
    expect(within(card).getByText(/does not offer/).textContent)
      .toBe("The AI provider does not offer the model 'deepseek-typo'. Change it below and save.");
  });
});
