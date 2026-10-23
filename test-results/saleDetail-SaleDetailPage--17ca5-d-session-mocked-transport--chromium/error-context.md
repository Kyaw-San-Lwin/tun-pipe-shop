# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: saleDetail.spec.js >> SaleDetailPage - Business workflows >> C: Fulfil Stock with a 400 validation response keeps the valid session (mocked transport)
- Location: test\saleDetail.spec.js:691:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText('WS-42').first()
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByText('WS-42').first() with timeout 5000ms
  - waiting for getByText('WS-42').first()

```

# Test source

```ts
  289 |       await route.fulfill({
  290 |         status: 200,
  291 |         contentType: "application/json",
  292 |         body: JSON.stringify({ deliveries: MOCK_DELIVERIES }),
  293 |       });
  294 |     }
  295 |   });
  296 | 
  297 |   page.route("**/api/sales-returns**", async (route) => {
  298 |     if (route.request().method() === "POST") {
  299 |       await route.fulfill({
  300 |         status: 201,
  301 |         contentType: "application/json",
  302 |         body: JSON.stringify({ returnId: 11, totalAmount: 500 }),
  303 |       });
  304 |     } else {
  305 |       await route.fulfill({
  306 |         status: 200,
  307 |         contentType: "application/json",
  308 |         body: JSON.stringify({ salesReturns: MOCK_RETURNS }),
  309 |       });
  310 |     }
  311 |   });
  312 | 
  313 |   page.route("**/api/sales/42/fulfilment", async (route) => {
  314 |     await route.fulfill({
  315 |       status: 200,
  316 |       contentType: "application/json",
  317 |       body: JSON.stringify(MOCK_FULFILMENT),
  318 |     });
  319 |   });
  320 | 
  321 |   page.route("**/api/sales/42/fulfilment/items", async (route) => {
  322 |     if (route.request().method() === "POST") {
  323 |       await route.fulfill({
  324 |         status: 200,
  325 |         contentType: "application/json",
  326 |         body: JSON.stringify({ message: "Fulfilment recorded." }),
  327 |       });
  328 |     }
  329 |   });
  330 | 
  331 |   page.route("**/api/inventory/availability/**", async (route) => {
  332 |     const url = route.request().url();
  333 |     if (url.includes("/availability/1")) {
  334 |       await route.fulfill({
  335 |         status: 200,
  336 |         contentType: "application/json",
  337 |         body: JSON.stringify(MOCK_AVAILABILITY),
  338 |       });
  339 |     } else if (url.includes("/availability/2")) {
  340 |       await route.fulfill({
  341 |         status: 200,
  342 |         contentType: "application/json",
  343 |         body: JSON.stringify(MOCK_AVAILABILITY_2),
  344 |       });
  345 |     } else {
  346 |       await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({}) });
  347 |     }
  348 |   });
  349 | 
  350 |   page.route("**/api/payments", async (route) => {
  351 |     if (route.request().method() === "POST") {
  352 |       const body = JSON.parse(route.request().postData());
  353 |       await route.fulfill({
  354 |         status: 201,
  355 |         contentType: "application/json",
  356 |         body: JSON.stringify({
  357 |           payment: { paymentId: 99, customerId: body.customerId, amount: body.amount, paymentMethod: body.paymentMethod, referenceNo: body.referenceNo, status: "Completed" },
  358 |           allocations: [],
  359 |         }),
  360 |       });
  361 |     }
  362 |   });
  363 | 
  364 |   page.route("**/api/external-procurements", async (route) => {
  365 |     if (route.request().method() === "POST") {
  366 |       await route.fulfill({
  367 |         status: 201,
  368 |         contentType: "application/json",
  369 |         body: JSON.stringify({ procurementId: 10, ...JSON.parse(route.request().postData()) }),
  370 |       });
  371 |     }
  372 |   });
  373 | }
  374 | 
  375 | async function setupAuth(page) {
  376 |   await page.addInitScript(() => {
  377 |     localStorage.setItem("authToken", "test-token");
  378 |     localStorage.setItem("authUser", JSON.stringify({ userId: 1, username: "owner", role: "Owner" }));
  379 |   });
  380 | }
  381 | 
  382 | async function getViewportSize(page) {
  383 |   return await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  384 | }
  385 | 
  386 | async function navigateToSaleDetail(page) {
  387 |   await page.goto("http://localhost:5174/sales/wholesale/42");
  388 |   await page.waitForLoadState("networkidle");
> 389 |   await expect(page.getByText("WS-42").first()).toBeVisible();
      |                                                 ^ Error: expect(locator).toBeVisible() failed
  390 |   await page.waitForTimeout(500);
  391 | }
  392 | 
  393 | const viewports = [
  394 |   ["desktop-1440", { width: 1440, height: 900 }],
  395 |   ["desktop-1366", { width: 1366, height: 768 }],
  396 |   ["tablet-768", { width: 768, height: 1024 }],
  397 |   ["mobile-390", { width: 390, height: 844 }],
  398 |   ["mobile-360", { width: 360, height: 640 }],
  399 | ];
  400 | 
  401 | test.describe("SaleDetailPage - Viewport responsive tests", () => {
  402 |   for (const [name, vp] of viewports) {
  403 |     test.describe(`Viewport ${name} (${vp.width}x${vp.height})`, () => {
  404 |       test.use({ viewport: vp });
  405 | 
  406 |       test.beforeEach(async ({ page }) => {
  407 |         await setupAuth(page);
  408 |         setupMockRoutes(page);
  409 |         await navigateToSaleDetail(page);
  410 |       });
  411 | 
  412 |       test("New Delivery modal fits in viewport and Create button visible", async ({ page }) => {
  413 |         await page.getByRole("button", { name: "New Delivery" }).click();
  414 |         const modal = page.locator(".rounded-xl.bg-white.shadow-xl");
  415 |         await expect(modal).toBeVisible();
  416 |         const box = await modal.boundingBox();
  417 |         const { height } = await getViewportSize(page);
  418 |         expect(box.height).toBeLessThanOrEqual(height - 5);
  419 |         await expect(modal.getByRole("button", { name: "Create" })).toBeVisible();
  420 |       });
  421 | 
  422 |       test("Create Sales Return modal: no horizontal overflow", async ({ page }) => {
  423 |         await page.getByRole("button", { name: "Create Sales Return" }).click();
  424 |         const modal = page.locator(".rounded-xl.bg-white.shadow-xl");
  425 |         await expect(modal).toBeVisible();
  426 |         const { width } = await getViewportSize(page);
  427 |         const box = await modal.boundingBox();
  428 |         expect(box.x + box.width).toBeLessThanOrEqual(width + 5);
  429 |       });
  430 | 
  431 |       test("Record Payment modal fits and Record button visible", async ({ page }) => {
  432 |         await page.getByRole("button", { name: "Record Payment" }).click();
  433 |         const modal = page.locator(".rounded-xl.bg-white.shadow-xl");
  434 |         await expect(modal).toBeVisible();
  435 |         const box = await modal.boundingBox();
  436 |         const { height } = await getViewportSize(page);
  437 |         expect(box.height).toBeLessThanOrEqual(height - 5);
  438 |         await expect(modal.getByRole("button", { name: "Record Payment" })).toBeVisible();
  439 |       });
  440 | 
  441 |       test("External Procurement modal fits in viewport", async ({ page }) => {
  442 |         await page.locator("text=Items").click();
  443 |         await page.getByRole("button", { name: "Procure" }).first().click();
  444 |         const modal = page.locator(".rounded-xl.bg-white.shadow-xl");
  445 |         await expect(modal).toBeVisible();
  446 |         const box = await modal.boundingBox();
  447 |         const { height } = await getViewportSize(page);
  448 |         expect(box.height).toBeLessThanOrEqual(height - 5);
  449 |       });
  450 | 
  451 |       test("Fulfil Stock modal: warehouse rows readable", async ({ page }) => {
  452 |         await page.locator("text=Fulfilment").click();
  453 |         await page.getByRole("button", { name: /Fulfil \d+/ }).first().click();
  454 |         const modal = page.locator(".rounded-xl.bg-white.shadow-xl");
  455 |         await expect(modal).toBeVisible();
  456 |         const warehouseRows = modal.locator(".space-y-2 > div");
  457 |         const count = await warehouseRows.count();
  458 |         expect(count).toBeGreaterThan(0);
  459 |         await expect(warehouseRows.first()).toBeVisible();
  460 |       });
  461 | 
  462 |       test("Cancel Sale dialog fits in viewport", async ({ page }) => {
  463 |         await page.getByRole("button", { name: "Cancel Sale" }).click();
  464 |         const dialog = page.locator(".rounded-xl.bg-white.shadow-xl");
  465 |         await expect(dialog).toBeVisible();
  466 |         const box = await dialog.boundingBox();
  467 |         const { height } = await getViewportSize(page);
  468 |         expect(box.height).toBeLessThanOrEqual(height - 5);
  469 |       });
  470 |     });
  471 |   }
  472 | });
  473 | 
  474 | test.describe("SaleDetailPage - Modal accessibility", () => {
  475 |   test.beforeEach(async ({ page }) => {
  476 |     await setupAuth(page);
  477 |     setupMockRoutes(page);
  478 |     await navigateToSaleDetail(page);
  479 |   });
  480 | 
  481 |   test("Cancel Sale dialog: Escape closes", async ({ page }) => {
  482 |     const trigger = page.getByRole("button", { name: "Cancel Sale" });
  483 |     await trigger.focus();
  484 |     await trigger.click();
  485 |     const dialog = page.locator('.rounded-xl.bg-white.shadow-xl');
  486 |     await expect(dialog).toBeVisible();
  487 |     await page.keyboard.press("Escape");
  488 |     await expect(dialog).not.toBeVisible();
  489 |   });
```