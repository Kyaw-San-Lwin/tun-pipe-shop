export function getCustomerPaymentChartSeries(dailyTotals, formatDate = (value) => value) {
  const rows = Array.isArray(dailyTotals) ? dailyTotals : [];
  return {
    labels: rows.map((row) => formatDate(row.paymentDate)),
    values: rows.map((row) => Number(row.totalAmount ?? 0)),
  };
}

export function getReportChartSeries(reportId, rows, formatDate = (value) => value) {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const sumByLabel = (items, labelFor, valueFor) => {
    const totals = new Map();
    items.forEach((row) => {
      const label = labelFor(row);
      totals.set(label, (totals.get(label) || 0) + Number(valueFor(row) || 0));
    });
    return { labels: [...totals.keys()], values: [...totals.values()] };
  };
  const topRows = (labelFor, valueFor, limit = 10) => ({
    labels: rows.slice(0, limit).map(labelFor),
    values: rows.slice(0, limit).map((row) => Number(valueFor(row) || 0)),
  });

  switch (reportId) {
    case "sales":
    case "retail-sales":
    case "wholesale-sales":
      return sumByLabel(rows, (row) => formatDate(row.saleDate), (row) => row.totalAmount);
    case "product-sales":
      return topRows((row) => `${row.productName} · ${row.unit}`, (row) => row.totalValue);
    case "low-stock":
    case "out-of-stock":
      return topRows((row) => `${row.productName} · ${row.warehouseName}`, (row) => row.quantity);
    case "inventory": {
      const statusSeries = sumByLabel(rows, (row) => row.stockStatus || "Unknown", () => 1);
      return statusSeries;
    }
    case "customer-payments":
      return getCustomerPaymentChartSeries(rows, formatDate);
    case "outstanding-balances":
      return topRows((row) => row.customerName, (row) => row.outstandingBalance);
    case "stock-movements":
      return sumByLabel(
        rows,
        (row) => row.movementType || "Unknown",
        (row) => row.movementCount === undefined ? 1 : row.movementCount,
      );
    case "forecast-results":
      return topRows(
        (row) => `${row.productName} · ${row.forecastPeriod} · ${row.modelName}`,
        (row) => row.predictedValue,
      );
    case "goods-receiving":
      return sumByLabel(rows, (row) => formatDate(row.receivedDate), () => 1);
    default:
      return null;
  }
}
