import { defineConfig, devices } from "@playwright/test";

// Runs the built app against a real olliefms-server: see CONTRIBUTING.md.
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/setup.ts",
  forbidOnly: !!process.env.CI,
  fullyParallel: true,
  // CI's machine is slow, and saves wait there for a run of statements that another test started.
  ...(process.env.CI ? { timeout: 60_000, expect: { timeout: 15_000 } } : {}),
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: "http://localhost:4173", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
    // What changes the whole company for everybody meanwhile. To run only these: --project=alone --no-deps
    {
      name: "alone",
      testMatch: "*.alone.ts",
      workers: 1, // or they would change it for each other
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
      dependencies: ["desktop", "phone"],
    },
  ],
  webServer: [
    {
      command: "bash e2e/server.sh",
      url: "http://localhost:3000/v1/system/health",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    { command: "npm run preview", url: "http://localhost:4173", reuseExistingServer: true },
  ],
});
