const { devices } = require("@playwright/test");

module.exports = {
  testDir: "./test",
  fullyParallel: true,
  forbidOnly: process.env.CI ? true : false,
  retries: 1,
  workers: 3,
  reporter: "list",
  use: {
    baseURL: "http://localhost:5174",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
};
