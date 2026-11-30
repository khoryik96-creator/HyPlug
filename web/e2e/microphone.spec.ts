// The microphone works on HyPlug's pages as production serves them: the
// security headers (deploy/security-headers.conf) allow it for the app itself
// (speaking notes and emails, recording calls), so a browser that allows the
// site may use it. A fake microphone stands in for a real one.
import { expect, test } from "@playwright/test";

test.use({
  permissions: ["microphone"],
  launchOptions: {
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
    // A pre-installed Chromium (e.g. a sandbox) when Playwright's own is not downloaded.
    ...(process.env.HP_E2E_CHROMIUM ? { executablePath: process.env.HP_E2E_CHROMIUM } : {}),
  },
});

test("the app may use the microphone, and share a call's sound, once the browser allows the site", async ({ page }) => {
  await page.goto("/");
  const mic = await page.evaluate(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      for (const t of stream.getTracks()) t.stop();
      return "allowed";
    } catch (e) {
      return String(e);
    }
  });
  expect(mic).toBe("allowed");
  // Recording a call also takes the call's sound from a shared tab or window.
  const share = await page.evaluate(() =>
    (document as Document & { featurePolicy?: { allowsFeature: (f: string) => boolean } }).featurePolicy?.allowsFeature("display-capture"));
  expect(share).toBe(true);
});
