import { describe, it } from "node:test";
import assert from "node:assert";
import { filterNavigationByRole, staffRestrictedPaths } from "../src/utils/navigationUtils.js";

const navigationGroups = [
  {
    label: "MAIN",
    items: [
      { label: "Dashboard", path: "/", icon: () => null },
    ],
  },
  {
    label: "PRODUCTS & INVENTORY",
    items: [
      { label: "Products", path: "/products", icon: () => null },
      { label: "Categories", path: "/categories", icon: () => null },
      { label: "Warehouses", path: "/warehouses", icon: () => null },
      { label: "Inventory", path: "/inventory", icon: () => null },
      { label: "Product Search", path: "/product-search", icon: () => null },
    ],
  },
  {
    label: "SALES",
    items: [
      { label: "Sales", path: "/sales", icon: () => null },
      { label: "Retail Sales", path: "/sales/retail", icon: () => null },
      { label: "Wholesale Orders", path: "/sales/wholesale", icon: () => null },
      { label: "Payments", path: "/payments", icon: () => null },
      { label: "Sales Returns", path: "/sales-returns", icon: () => null },
      { label: "Deliveries", path: "/deliveries", icon: () => null },
    ],
  },
  {
    label: "OPERATIONS",
    items: [
      { label: "Material Issues", path: "/material-issues", icon: () => null },
      { label: "External Procurement", path: "/external-procurements", icon: () => null },
      { label: "Goods Receiving", path: "/goods-receiving", icon: () => null },
    ],
  },
  {
    label: "ANALYTICS",
    items: [
      { label: "Reports", path: "/reports", icon: () => null },
      { label: "Forecasting", path: "/forecasting", icon: () => null },
    ],
  },
  {
    label: "MANAGEMENT",
    items: [
      { label: "Customers", path: "/customers", icon: () => null },
      { label: "Suppliers", path: "/suppliers", icon: () => null },
      { label: "Users", path: "/users", icon: () => null },
    ],
  },
];

const ownerRestrictedPaths = [...staffRestrictedPaths];

describe("filterNavigationByRole - Owner", () => {
  it("shows all navigation groups and items", () => {
    const result = filterNavigationByRole(navigationGroups, "Owner");
    const allPaths = result.flatMap((g) => g.items.map((i) => i.path));
    const expectedPaths = navigationGroups.flatMap((g) => g.items.map((i) => i.path));
    assert.deepStrictEqual(allPaths.sort(), expectedPaths.sort());
  });

  it("shows Reports link", () => {
    const result = filterNavigationByRole(navigationGroups, "Owner");
    const reportsItem = result
      .flatMap((g) => g.items)
      .find((i) => i.path === "/reports");
    assert.ok(reportsItem, "Reports should be visible for Owner");
  });

  it("shows External Procurement link", () => {
    const result = filterNavigationByRole(navigationGroups, "Owner");
    const epItem = result
      .flatMap((g) => g.items)
      .find((i) => i.path === "/external-procurements");
    assert.ok(epItem, "External Procurement should be visible for Owner");
  });
});

describe("filterNavigationByRole - Staff", () => {
  it("hides all owner-restricted paths", () => {
    const result = filterNavigationByRole(navigationGroups, "Staff");
    const allPaths = result.flatMap((g) => g.items.map((i) => i.path));
    for (const restricted of ownerRestrictedPaths) {
      assert.ok(
        !allPaths.includes(restricted),
        `Staff should NOT see ${restricted}`,
      );
    }
  });

  it("hides Reports link", () => {
    const result = filterNavigationByRole(navigationGroups, "Staff");
    const reportsItem = result
      .flatMap((g) => g.items)
      .find((i) => i.path === "/reports");
    assert.strictEqual(reportsItem, undefined, "Reports should be hidden for Staff");
  });

  it("hides External Procurement link", () => {
    const result = filterNavigationByRole(navigationGroups, "Staff");
    const epItem = result
      .flatMap((g) => g.items)
      .find((i) => i.path === "/external-procurements");
    assert.strictEqual(epItem, undefined, "External Procurement should be hidden for Staff");
  });

  it("hides Users link", () => {
    const result = filterNavigationByRole(navigationGroups, "Staff");
    const usersItem = result
      .flatMap((g) => g.items)
      .find((i) => i.path === "/users");
    assert.strictEqual(usersItem, undefined, "Users should be hidden for Staff");
  });

  it("hides Forecasting link", () => {
    const result = filterNavigationByRole(navigationGroups, "Staff");
    const forecastItem = result
      .flatMap((g) => g.items)
      .find((i) => i.path === "/forecasting");
    assert.strictEqual(forecastItem, undefined, "Forecasting should be hidden for Staff");
  });

  it("hides Goods Receiving link", () => {
    const result = filterNavigationByRole(navigationGroups, "Staff");
    const grItem = result
      .flatMap((g) => g.items)
      .find((i) => i.path === "/goods-receiving");
    assert.strictEqual(grItem, undefined, "Goods Receiving should be hidden for Staff");
  });

  it("still shows non-restricted items (Dashboard, Products, Sales, etc.)", () => {
    const result = filterNavigationByRole(navigationGroups, "Staff");
    const allPaths = result.flatMap((g) => g.items.map((i) => i.path));

    assert.ok(allPaths.includes("/"), "Dashboard should be visible for Staff");
    assert.ok(allPaths.includes("/products"), "Products should be visible for Staff");
    assert.ok(allPaths.includes("/sales"), "Sales should be visible for Staff");
    assert.ok(allPaths.includes("/payments"), "Payments should be visible for Staff");
    assert.ok(allPaths.includes("/material-issues"), "Material Issues should be visible for Staff");
    assert.ok(allPaths.includes("/customers"), "Customers should be visible for Staff");
    assert.ok(allPaths.includes("/suppliers"), "Suppliers should be visible for Staff");
  });

  it("removes ANALYTICS group entirely when all items are restricted", () => {
    const result = filterNavigationByRole(navigationGroups, "Staff");
    const analyticsGroup = result.find((g) => g.label === "ANALYTICS");
    assert.strictEqual(analyticsGroup, undefined, "ANALYTICS group should be hidden for Staff");
  });

  it("keeps OPERATIONS group but only with non-restricted items", () => {
    const result = filterNavigationByRole(navigationGroups, "Staff");
    const opsGroup = result.find((g) => g.label === "OPERATIONS");
    assert.ok(opsGroup, "OPERATIONS group should still exist for Staff");
    const opsPaths = opsGroup.items.map((i) => i.path);
    assert.deepStrictEqual(opsPaths, ["/material-issues"], "Only Material Issues should be visible in OPERATIONS for Staff");
  });
});

describe("filterNavigationByRole - undefined/null role", () => {
  it("treats undefined role as non-Owner (restricts owner paths)", () => {
    const result = filterNavigationByRole(navigationGroups, undefined);
    const allPaths = result.flatMap((g) => g.items.map((i) => i.path));
    assert.ok(!allPaths.includes("/reports"), "Reports should be hidden when role is undefined");
    assert.ok(!allPaths.includes("/users"), "Users should be hidden when role is undefined");
  });

  it("treats null role as non-Owner (restricts owner paths)", () => {
    const result = filterNavigationByRole(navigationGroups, null);
    const allPaths = result.flatMap((g) => g.items.map((i) => i.path));
    assert.ok(!allPaths.includes("/reports"), "Reports should be hidden when role is null");
  });

  it("shows non-restricted items when role is undefined", () => {
    const result = filterNavigationByRole(navigationGroups, undefined);
    const allPaths = result.flatMap((g) => g.items.map((i) => i.path));
    assert.ok(allPaths.includes("/products"), "Products should be visible when role is undefined");
  });
});
