import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/full",
  testMatch: "**/*.spec.mjs",
  timeout: 120_000,
  expect: { timeout: 8_000 },
  workers: 2,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    channel: process.env.SAGA_QA_BROWSER || "chrome",
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
    locale: "ru-RU",
    timezoneId: "Europe/Moscow",
    actionTimeout: 8_000,
    navigationTimeout: 18_000,
    trace: "retain-on-failure"
  }
});
