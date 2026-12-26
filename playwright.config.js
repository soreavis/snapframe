const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "./tests",
  outputDir: "./_local/test-results",
  timeout: 60_000,
  retries: 0,
  use: {
    baseURL: "http://localhost:3005",
  },
  webServer: {
    command: "node server.js",
    env: { PORT: "3005" },
    port: 3005,
    reuseExistingServer: true,
    timeout: 10_000,
  },
});
