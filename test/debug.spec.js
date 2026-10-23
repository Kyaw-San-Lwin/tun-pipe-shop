const { test, expect } = require("@playwright/test");

test("debug: what does the page show", async ({ page }) => {
  page.addInitScript(() => {
    localStorage.setItem("authToken", "test-token");
    localStorage.setItem("authUser", JSON.stringify({ userId: 1, username: "owner", role: "Owner" }));
  });

  page.route("**/api/auth/profile", async (route) => {
    console.log("AUTH PROFILE REQUEST");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ user: { userId: 1, username: "owner", role: "Owner" } }),
    });
  });

  page.on("console", (msg) => console.log("PAGE CONSOLE:", msg.text()));
  page.on("response", (resp) => console.log("RESPONSE:", resp.url(), resp.status()));

  await page.goto("http://localhost:5174/sales/wholesale/42");
  await page.waitForTimeout(3000);
  await page.screenshot({ path: "debug-sale-detail.png", fullPage: true });
  const content = await page.content();
  console.log("PAGE CONTENT LENGTH:", content.length);
  console.log("HAS WS-42:", content.includes("WS-42"));
  console.log("HAS Sale:", content.includes("Sale"));
  console.log("IS LOGIN PAGE:", content.includes("Login") || content.includes("login") || content.includes("Password"));
});
