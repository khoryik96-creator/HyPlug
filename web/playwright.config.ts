// Browser smoke tests: the built app, served with production's security
// headers (vite preview), against a running API with the demo company from
// `hp dev-setup`. CI runs them in the end-to-end job; locally:
//   pnpm build && HP_E2E_TOKENS_FILE=path/to/devsetup.txt pnpm e2e
import { defineConfig } from "@playwright/test";

// On CI a failing test runs once more (1.133.2), its failed run kept as a trace: a rare
// failure (#7's old salary notes) no longer blocks a merge, and when it comes, its trace
// says why. One that passes only the second time is flaky, named in a warning by
// .github/scripts/e2e-flaky.py from the JSON report: seen and fixed, never quiet.
const ci = !!process.env.CI;

export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  retries: ci ? 1 : 0,
  reporter: ci ? [["list"], ["json", { outputFile: "test-results/report.json" }]] : [["list"]],
  use: { baseURL: "http://localhost:4173", trace: ci ? "retain-on-first-failure" : "off" },
  webServer: {
    command: "pnpm exec vite preview --port 4173 --strictPort",
    url: "http://localhost:4173",
    reuseExistingServer: true,
    timeout: 60_000,
  },
  projects: [{
    name: "chromium",
    use: {
      browserName: "chromium",
      // A pre-installed Chromium (e.g. a sandbox) when Playwright's own is not downloaded.
      ...(process.env.HP_E2E_CHROMIUM ? { launchOptions: { executablePath: process.env.HP_E2E_CHROMIUM } } : {}),
    },
  }],
});
