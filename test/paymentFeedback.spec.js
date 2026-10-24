const { test, expect } = require("@playwright/test");

test("payment screen uses an idempotency key and keeps a failed submission recoverable", async ({ page }) => {
  const paymentRequests = [];
  let releaseFirstResponse;
  await page.addInitScript(() => {
    localStorage.setItem("authToken", "test-token");
    localStorage.setItem("authUser", JSON.stringify({ userId: 5, username: "staff", role: "Staff" }));
  });

  await page.route("**/api/auth/profile", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ user: { userId: 5, username: "staff", role: "Staff" } }),
  }));
  await page.route("**/api/customers?status=Active", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ customers: [{ customerId: 9, customerName: "Test Customer", customerType: "Retail" }] }),
  }));
  await page.route("**/api/payments**", async (route) => {
    if (route.request().method() === "POST") {
      paymentRequests.push({
        idempotencyKey: route.request().headers()["idempotency-key"],
        body: route.request().postDataJSON(),
      });
      if (paymentRequests.length === 1) {
        await new Promise((resolve) => { releaseFirstResponse = resolve; });
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ message: "ER_NO_SUCH_TABLE SELECT * FROM payment" }),
        });
        return;
      }
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ payment: { paymentId: 31 } }),
      });
      return;
    }
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ payments: [] }) });
  });

  await page.goto("/payments");
  await page.getByRole("button", { name: /record payment/i }).click();
  await page.getByLabel("Customer", { exact: true }).selectOption("9");
  await page.getByLabel("Amount (MMK)").fill("2500");

  await page.getByRole("button", { name: "Save Payment" }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByRole("button", { name: "Save Payment" })).toBeFocused();

  const savePaymentButton = page.getByRole("button", { name: "Save Payment" });
  const firstSubmission = savePaymentButton.click();
  const savingButton = page.getByRole("button", { name: "Saving..." });
  await expect(savingButton).toBeDisabled();
  await expect(savingButton).toHaveAttribute("aria-busy", "true");
  await expect(page.getByRole("button", { name: "Close" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Cancel" })).toBeDisabled();
  releaseFirstResponse();
  await firstSubmission;
  await expect(page.getByText(/couldn't complete this action/i)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Record Payment" })).toBeVisible();

  await page.getByRole("button", { name: "Save Payment" }).click();
  await expect(page.getByText("Payment created.")).toBeVisible();
  expect(paymentRequests).toHaveLength(2);
  expect(paymentRequests[0].idempotencyKey).toBeTruthy();
  expect(paymentRequests[1].idempotencyKey).toBe(paymentRequests[0].idempotencyKey);
  expect(paymentRequests[1].body).toEqual(paymentRequests[0].body);
});
