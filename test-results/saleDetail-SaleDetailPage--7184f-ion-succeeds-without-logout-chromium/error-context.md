# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: saleDetail.spec.js >> SaleDetailPage - Business workflows >> C: Fulfil Stock submission succeeds without logout
- Location: test\saleDetail.spec.js:654:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('text=5 piece fulfilled.')
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" locator('text=5 piece fulfilled.') with timeout 5000ms
  - waiting for locator('text=5 piece fulfilled.')

```

```yaml
- complementary:
  - heading "Tun Pipe Shop" [level=1]
  - navigation "Primary navigation":
    - paragraph: MAIN
    - list:
      - listitem:
        - link "Dashboard":
          - /url: /
    - paragraph: PRODUCTS & INVENTORY
    - list:
      - listitem:
        - link "Products":
          - /url: /products
      - listitem:
        - link "Categories":
          - /url: /categories
      - listitem:
        - link "Warehouses":
          - /url: /warehouses
      - listitem:
        - link "Inventory":
          - /url: /inventory
      - listitem:
        - link "Product Search":
          - /url: /product-search
    - paragraph: SALES
    - list:
      - listitem:
        - link "Sales":
          - /url: /sales
      - listitem:
        - link "Retail Sales":
          - /url: /sales/retail
      - listitem:
        - link "Wholesale Orders":
          - /url: /sales/wholesale
      - listitem:
        - link "Payments":
          - /url: /payments
      - listitem:
        - link "Sales Returns":
          - /url: /sales-returns
      - listitem:
        - link "Deliveries":
          - /url: /deliveries
    - paragraph: OPERATIONS
    - list:
      - listitem:
        - link "Material Issues":
          - /url: /material-issues
      - listitem:
        - link "External Procurement":
          - /url: /external-procurements
      - listitem:
        - link "Goods Receiving":
          - /url: /goods-receiving
    - paragraph: ANALYTICS
    - list:
      - listitem:
        - link "Reports":
          - /url: /reports
      - listitem:
        - link "Forecasting":
          - /url: /forecasting
    - paragraph: MANAGEMENT
    - list:
      - listitem:
        - link "Customers":
          - /url: /customers
      - listitem:
        - link "Suppliers":
          - /url: /suppliers
      - listitem:
        - link "Users":
          - /url: /users
  - button "Logout"
- banner:
  - navigation "Breadcrumb":
    - list:
      - listitem:
        - link "Sales":
          - /url: /sales
      - listitem:
        - text: /
        - link "Wholesale Orders":
          - /url: /sales/wholesale
      - listitem: / Details
  - paragraph: owner
  - paragraph: Owner
  - text: O
- main:
  - link "Sales":
    - /url: /sales
  - text: /WS-42
  - link "Back to Sales":
    - /url: /sales
    - button "Back to Sales"
  - button "Overview"
  - button "Items"
  - button "Payments"
  - button "Deliveries"
  - button "Returns"
  - button "Fulfilment"
  - paragraph: Sale
  - paragraph: WS-42
  - paragraph: Wholesale • Jan 15, 2025
  - paragraph: Status
  - text: Completed PartiallyFulfilled
  - paragraph: Customer
  - paragraph: Wholesale Corp
  - paragraph: 123 Main St
  - paragraph: Totals
  - paragraph: 10,000 MMK
  - text: "Status: Order: Completed Payment: Outstanding Delivery: Delivered Outstanding: 5,000 MMK"
  - button "Print Voucher"
  - button "New Delivery"
  - button "Record Payment"
  - button "Create Sales Return"
  - button "Cancel Sale"
  - paragraph: Voucher Financial Summary
  - text: "Voucher Total: 10,000 MMK Previous Outstanding: 0 MMK Total Amount Due: 10,000 MMK Payment at Voucher: 0 MMK Customer Balance After Voucher: 10,000 MMK Paid to Date: 5,000 MMK Payment Status: PARTIALLY PAID Voucher Balance: 5,000 MMK"
  - paragraph: Later Payments Applied
  - table:
    - rowgroup:
      - row "Reference Amount Method":
        - columnheader "Reference"
        - columnheader "Amount"
        - columnheader "Method"
    - rowgroup:
      - row "5,000 MMK Bank Transfer":
        - cell
        - cell "5,000 MMK"
        - cell "Bank Transfer"
```

# Test source

```ts
  566 |     const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
  567 |     await modal.locator('input[type="number"]').fill("100");
  568 |     await expect(modal.getByRole("button", { name: "Record Payment" })).toBeEnabled();
  569 |     await modal.locator('input[type="number"]').fill("999999");
  570 |     await expect(modal.locator("text=Payment amount cannot be greater than the outstanding balance")).toBeVisible();
  571 |   });
  572 | 
  573 |   test("Delivery form: validation error when no deliver-by", async ({ page }) => {
  574 |     await page.getByRole("button", { name: "New Delivery" }).click();
  575 |     const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
  576 |     await modal.getByRole("button", { name: "Create" }).click();
  577 |     const error = page.locator("text=Please enter who will deliver this order.");
  578 |     await expect(error).toBeVisible();
  579 |   });
  580 | 
  581 |   test("Return form: quantity exceeding returnable is clamped to returnable", async ({ page }) => {
  582 |     await page.getByRole("button", { name: "Create Sales Return" }).click();
  583 |     const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
  584 |     await modal.locator('input[type="number"]').first().fill("999");
  585 |     await page.waitForTimeout(100);
  586 |     const inputValue = await modal.locator('input[type="number"]').first().inputValue();
  587 |     expect(Number(inputValue)).toBeLessThanOrEqual(10);
  588 |   });
  589 | });
  590 | 
  591 | test.describe("SaleDetailPage - Business workflows", () => {
  592 |   test.beforeEach(async ({ page }) => {
  593 |     await setupAuth(page);
  594 |     setupMockRoutes(page);
  595 |     await navigateToSaleDetail(page);
  596 |   });
  597 | 
  598 |   test("A: Partially paid voucher shows correct status", async ({ page }) => {
  599 |     await expect(page.locator("text=Partially Paid").first()).toBeVisible();
  600 |   });
  601 | 
  602 |   test("A: Voucher breakdown section displays correct amounts", async ({ page }) => {
  603 |     await expect(page.locator("text=Voucher Financial Summary")).toBeVisible();
  604 |     await expect(page.locator("text=10,000 MMK").first()).toBeVisible();
  605 |   });
  606 | 
  607 |   test("B: Payment form shows outstanding balance", async ({ page }) => {
  608 |     await page.getByRole("button", { name: "Record Payment" }).click();
  609 |     const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
  610 |     await expect(modal.locator("text=Outstanding balance")).toBeVisible();
  611 |     await expect(modal.locator("text=5,000 MMK").first()).toBeVisible();
  612 |   });
  613 | 
  614 |   test("B: Payment amount validation triggers error for values above outstanding", async ({ page }) => {
  615 |     await page.getByRole("button", { name: "Record Payment" }).click();
  616 |     const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
  617 |     await modal.locator('input[type="number"]').fill("100");
  618 |     await expect(modal.getByRole("button", { name: "Record Payment" })).toBeEnabled();
  619 |     await modal.locator('input[type="number"]').fill("999999");
  620 |     await expect(modal.locator("text=Payment amount cannot be greater than the outstanding balance")).toBeVisible();
  621 |   });
  622 | 
  623 |   test("C: Partial fulfilment shows remaining quantity (5 of 10)", async ({ page }) => {
  624 |     await page.locator("text=Fulfilment").click();
  625 |     await page.waitForTimeout(500);
  626 |     const itemCards = page.locator(".rounded-lg.bg-slate-50.p-4");
  627 |     const count = await itemCards.count();
  628 |     for (let i = 0; i < count; i++) {
  629 |       const text = await itemCards.nth(i).textContent();
  630 |       if (text.includes("Remaining:")) {
  631 |         expect(text).toContain("5");
  632 |         break;
  633 |       }
  634 |     }
  635 |   });
  636 | 
  637 |   test("C: Fulfil dialog shows already-fulfilled quantity", async ({ page }) => {
  638 |     await page.locator("text=Fulfilment").click();
  639 |     await page.waitForTimeout(500);
  640 |     await page.getByRole("button", { name: /Fulfil \d+/ }).first().click();
  641 |     const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
  642 |     await expect(modal.locator("text=Already fulfilled: 5")).toBeVisible();
  643 |   });
  644 | 
  645 |   test("C: Multi-warehouse fulfilment shows correct warehouse names", async ({ page }) => {
  646 |     await page.locator("text=Fulfilment").click();
  647 |     await page.waitForTimeout(500);
  648 |     await page.getByRole("button", { name: /Fulfil \d+/ }).first().click();
  649 |     const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
  650 |     await expect(modal.locator("text=Main Shop")).toBeVisible();
  651 |     await expect(modal.locator("text=Warehouse A").first()).toBeVisible();
  652 |   });
  653 | 
  654 |   test("C: Fulfil Stock submission succeeds without logout", async ({ page }) => {
  655 |     await page.locator("text=Fulfilment").click();
  656 |     await page.waitForTimeout(500);
  657 |     await page.getByRole("button", { name: /Fulfil \d+/ }).first().click();
  658 |     const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
  659 |     await expect(modal).toBeVisible();
  660 |     await modal.locator('input[type="number"]').first().fill("5");
  661 |     await modal.getByRole("button", { name: "Fulfil Stock" }).click();
  662 |     await page.waitForTimeout(500);
  663 |     const authToken = await page.evaluate(() => localStorage.getItem("authToken"));
  664 |     expect(authToken).not.toBeNull();
  665 |     await expect(page).toHaveURL(/.*\/sales\/wholesale\/42/);
> 666 |     await expect(page.locator("text=5 piece fulfilled.")).toBeVisible();
      |                                                           ^ Error: expect(locator).toBeVisible() failed
  667 |   });
  668 | 
  669 |   test("C: Fulfil Stock with 401 response triggers logout", async ({ page }) => {
  670 |     page.route("**/api/sales/42/fulfilment/items", async (route) => {
  671 |       if (route.request().method() === "POST") {
  672 |         await route.fulfill({
  673 |           status: 401,
  674 |           contentType: "application/json",
  675 |           body: JSON.stringify({ message: "Authentication token is required." }),
  676 |         });
  677 |       }
  678 |     });
  679 | 
  680 |     await page.locator("text=Fulfilment").click();
  681 |     await page.waitForTimeout(500);
  682 |     await page.getByRole("button", { name: /Fulfil \d+/ }).first().click();
  683 |     const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
  684 |     await expect(modal).toBeVisible();
  685 |     await modal.locator('input[type="number"]').first().fill("5");
  686 |     await modal.getByRole("button", { name: "Fulfil Stock" }).click();
  687 |     await page.waitForTimeout(500);
  688 |     await expect(page).toHaveURL(/\/login\/?$/);
  689 |   });
  690 | 
  691 |   test("C: Fulfil Stock with a 400 validation response keeps the valid session (mocked transport)", async ({ page }) => {
  692 |     await page.route("**/api/sales/42/fulfilment/items", async (route) => {
  693 |       if (route.request().method() === "POST") {
  694 |         await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ message: "Insufficient stock in the selected warehouse." }) });
  695 |       }
  696 |     });
  697 | 
  698 |     await page.locator("text=Fulfilment").click();
  699 |     await page.getByRole("button", { name: /Fulfil \d+/ }).first().click();
  700 |     const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
  701 |     await modal.locator('input[type="number"]').first().fill("5");
  702 |     await modal.getByRole("button", { name: "Fulfil Stock" }).click();
  703 |     await expect(page).toHaveURL(/.*\/sales\/wholesale\/42/);
  704 |     expect(await page.evaluate(() => localStorage.getItem("authToken"))).not.toBeNull();
  705 |     await expect(page.locator("text=Insufficient stock in the selected warehouse.")).toBeVisible();
  706 |   });
  707 | 
  708 |   test("C: Fulfil Stock with a 500 response keeps the valid session (mocked transport)", async ({ page }) => {
  709 |     await page.route("**/api/sales/42/fulfilment/items", async (route) => {
  710 |       if (route.request().method() === "POST") {
  711 |         await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "An unexpected server error occurred." }) });
  712 |       }
  713 |     });
  714 | 
  715 |     await page.locator("text=Fulfilment").click();
  716 |     await page.getByRole("button", { name: /Fulfil \d+/ }).first().click();
  717 |     const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
  718 |     await modal.locator('input[type="number"]').first().fill("5");
  719 |     await modal.getByRole("button", { name: "Fulfil Stock" }).click();
  720 |     await expect(page).toHaveURL(/.*\/sales\/wholesale\/42/);
  721 |     expect(await page.evaluate(() => localStorage.getItem("authToken"))).not.toBeNull();
  722 |     await expect(page.locator("text=An unexpected server error occurred.")).toBeVisible();
  723 |   });
  724 | 
  725 |   test("C: Fulfil Stock with a 403 permission response keeps the valid session (mocked transport)", async ({ page }) => {
  726 |     await page.route("**/api/sales/42/fulfilment/items", async (route) => {
  727 |       if (route.request().method() === "POST") {
  728 |         await route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ message: "You do not have permission for this action." }) });
  729 |       }
  730 |     });
  731 | 
  732 |     await page.locator("text=Fulfilment").click();
  733 |     await page.getByRole("button", { name: /Fulfil \d+/ }).first().click();
  734 |     const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
  735 |     await modal.locator('input[type="number"]').first().fill("5");
  736 |     await modal.getByRole("button", { name: "Fulfil Stock" }).click();
  737 |     await expect(page).toHaveURL(/.*\/sales\/wholesale\/42/);
  738 |     expect(await page.evaluate(() => localStorage.getItem("authToken"))).not.toBeNull();
  739 |     await expect(page.locator("text=You do not have permission for this action.")).toBeVisible();
  740 |   });
  741 | 
  742 |   test("D: Sales return shows returnable quantities", async ({ page }) => {
  743 |     await page.getByRole("button", { name: "Create Sales Return" }).click();
  744 |     const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
  745 |     await expect(modal.locator("text=Returnable").first()).toBeVisible();
  746 |   });
  747 | 
  748 |   test("D: Return form: quantity exceeding returnable is clamped", async ({ page }) => {
  749 |     await page.getByRole("button", { name: "Create Sales Return" }).click();
  750 |     const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
  751 |     const qtyInput = modal.locator('input[type="number"]').first();
  752 |     const maxValue = await qtyInput.getAttribute("max");
  753 |     expect(maxValue).toBeDefined();
  754 |     await qtyInput.fill("999");
  755 |     await page.waitForTimeout(100);
  756 |     const value = await qtyInput.inputValue();
  757 |     expect(Number(value)).toBeLessThanOrEqual(parseInt(maxValue));
  758 |   });
  759 | 
  760 |   test("E: Delivery form resets on reopen", async ({ page }) => {
  761 |     await page.getByRole("button", { name: "New Delivery" }).click();
  762 |     const modal = page.locator('.rounded-xl.bg-white.shadow-xl');
  763 |     await modal.locator('[aria-label="Close"]').first().click();
  764 |     await expect(modal).not.toBeVisible();
  765 |     await page.getByRole("button", { name: "New Delivery" }).click();
  766 |     const modal2 = page.locator('.rounded-xl.bg-white.shadow-xl');
```