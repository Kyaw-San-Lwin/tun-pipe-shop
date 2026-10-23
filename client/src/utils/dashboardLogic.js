export function buildDashboardUrl(pageStates, pageSize = 10) {
  const params = new URLSearchParams({
    "low-stock-page": pageStates.lowStockPage,
    "low-stock-limit": pageSize,
    "orders-page": pageStates.pendingOrdersPage,
    "orders-limit": pageSize,
    "balances-page": pageStates.balancesPage,
    "balances-limit": pageSize,
    "deliveries-page": pageStates.deliveriesPage,
    "deliveries-limit": pageSize,
    "returns-page": pageStates.returnsPage,
    "returns-limit": pageSize,
    "forecasts-page": pageStates.forecastsPage,
    "forecasts-limit": pageSize,
    "material-issues-limit": pageSize,
    "month-limit": 12,
    "product-limit": 10,
  });
  return `/dashboard?${params.toString()}`;
}

export function buildSectionUrl(section, page, pageSize = 10) {
  const endpoints = {
    lowStock: "/dashboard/low-stock",
    orders: "/dashboard/pending-orders",
    balances: "/dashboard/outstanding-balances",
    deliveries: "/dashboard/pending-deliveries",
    returns: "/dashboard/recent-returns",
    forecasts: "/dashboard/latest-forecasts",
  };
  const endpoint = endpoints[section];
  if (!endpoint) throw new Error(`Unknown section: ${section}`);
  return `${endpoint}?limit=${pageSize}&page=${page}`;
}

export function normalizeDashboardData(payload) {
  const summary = payload?.summary;
  const stockByStatus = Array.isArray(payload?.stockByStatus)
    ? payload.stockByStatus
    : [];
  const stockByWarehouse = Array.isArray(payload?.stockByWarehouse)
    ? payload.stockByWarehouse
    : [];

  if (
    !summary ||
    !Array.isArray(payload?.stockByStatus) ||
    !Array.isArray(payload?.stockByWarehouse)
  ) {
    throw new Error("Dashboard data is incomplete.");
  }

  return { summary, stockByStatus, stockByWarehouse };
}

export function extractDashboardData(payload) {
  const monthlySales = payload.monthlySales;
  const topProducts = payload.topProducts;
  const lowStock = payload.lowStock?.items || [];
  const pendingOrders = payload.pendingOrders?.orders || [];
  const balances = payload.balances?.customers || [];
  const recentReturns = payload.recentReturns?.returns || [];
  const deliveries = payload.pendingDeliveries?.deliveries || [];
  const forecasts = payload.latestForecasts?.forecasts || [];
  const materialIssues = payload.materialIssues?.issues || [];

  return {
    data: normalizeDashboardData(payload),
    monthlySales: monthlySales || [],
    topProducts: topProducts || [],
    lowStock,
    pendingOrders,
    balances,
    recentReturns,
    deliveries,
    forecasts,
    materialIssues,
    pagination: {
      lowStock: payload.lowStock?.pagination,
      pendingOrders: payload.pendingOrders?.pagination,
      balances: payload.balances?.pagination,
      returns: payload.recentReturns?.pagination,
      deliveries: payload.pendingDeliveries?.pagination,
      forecasts: payload.latestForecasts?.pagination,
    },
  };
}

export function isAbortError(err) {
  return err?.name === "AbortError";
}

export function buildOperationalAlerts(summary, lowStockCount) {
  const alerts = [];

  if (lowStockCount > 0) {
    alerts.push({
      type: "warning",
      icon: "⚠",
      message: `${lowStockCount} product${lowStockCount > 1 ? "s are" : " is"} low or out of stock.`,
      navPath: "/inventory",
      navLabel: "Review inventory",
    });
  }

  if (Number(summary?.replenishmentNeeded) > 0) {
    alerts.push({
      type: "info",
      icon: "⚊",
      message: `${summary.replenishmentNeeded} product${summary.replenishmentNeeded > 1 ? "s need" : " needs"} main shop replenishment.`,
      navPath: "/inventory",
      navLabel: "Transfer from warehouse",
    });
  }

  if (Number(summary?.pendingOrders) > 0) {
    alerts.push({
      type: "info",
      icon: "📋",
      message: `${summary.pendingOrders} pending order${summary.pendingOrders > 1 ? "s need" : " needs"} attention.`,
      navPath: "/sales/wholesale",
      navLabel: "Review orders",
    });
  }

  if (Number(summary?.pendingDeliveries) > 0) {
    alerts.push({
      type: "info",
      icon: "🚚",
      message: `${summary.pendingDeliveries} deliver${summary.pendingDeliveries > 1 ? "ies" : "y"} pending.`,
      navPath: "/deliveries",
      navLabel: "Track deliveries",
    });
  }

  if (Number(summary?.openMaterialIssues) > 0) {
    alerts.push({
      type: "info",
      icon: "📄",
      message: `${summary.openMaterialIssues} open material issue${summary.openMaterialIssues > 1 ? "s" : ""}.`,
      navPath: "/material-issues",
      navLabel: "Open issues",
    });
  }

  if (Number(summary?.pendingProcurement) > 0) {
    alerts.push({
      type: "info",
      icon: "🛒",
      message: `${summary.pendingProcurement} procurement request${summary.pendingProcurement > 1 ? "s are" : " is"} pending approval.`,
      navPath: "/external-procurements",
      navLabel: "Review procurements",
    });
  }

  return alerts;
}
