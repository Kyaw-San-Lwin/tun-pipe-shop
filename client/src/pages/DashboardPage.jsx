import { useCallback, useEffect, useRef, useState } from "react";
import Chart from "chart.js/auto";
import { apiRequest } from "../api/client";
import { formatCurrency, formatDate } from "../utils/salesHelpers";
import {
  Alert,
  EmptyState,
  LoadingState,
  PageHeader,
  StatusBadge,
  Table,
} from "../components";

const statusColors = {
  Available: "#16a34a",
  "Low Stock": "#f59e0b",
  "Out of Stock": "#dc2626",
};

function SummaryCard({ label, value, tone }) {
  return (
    <article className="rounded-xl bg-white p-5 shadow">
      <div className={`h-2 w-12 rounded ${tone}`} />
      <p className="mt-4 text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-3xl font-bold text-slate-800">{value}</p>
    </article>
  );
}

function RefreshButton({ onRefresh, disabled }) {
  return (
    <button
      type="button"
      onClick={onRefresh}
      disabled={disabled}
      className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
      aria-label="Refresh dashboard"
    >
      <span aria-hidden="true" className={disabled ? "animate-spin" : ""}>
        ⟳
      </span>
      Refresh
    </button>
  );
}

function normalizeDashboardData(payload) {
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

function extractDashboardData(payload) {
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

const lowStockColumns = [
  { key: "productName", header: "Product" },
  { key: "warehouseName", header: "Warehouse" },
  {
    key: "quantity",
    header: "Current Qty",
    render: (v) => Number(v || 0).toLocaleString("en-MM"),
  },
  {
    key: "reorderLevel",
    header: "Reorder Level",
    render: (v) => Number(v || 0).toLocaleString("en-MM"),
  },
  {
    key: "stockStatus",
    header: "Status",
    render: (v) => <StatusBadge status={v} type="availability" />,
  },
];

const pendingOrdersColumns = [
  { key: "saleDate", header: "Date", render: (v) => formatDate(v) },
  { key: "customerName", header: "Customer" },
  { key: "totalAmount", header: "Total", render: (v) => formatCurrency(v) },
  {
    key: "deliveryStatus",
    header: "Delivery",
    render: (v) => <StatusBadge status={v} type="delivery" />,
  },
];

const balancesColumns = [
  { key: "customerName", header: "Customer" },
  { key: "customerType", header: "Type" },
  {
    key: "totalSales",
    header: "Total Sales",
    render: (v) => formatCurrency(v),
  },
  {
    key: "totalPayments",
    header: "Total Paid",
    render: (v) => formatCurrency(v),
  },
  {
    key: "outstandingBalance",
    header: "Balance",
    render: (v) => formatCurrency(v),
  },
];

const returnsColumns = [
  { key: "returnDate", header: "Date", render: (v) => formatDate(v) },
  { key: "customerName", header: "Customer" },
  { key: "productName", header: "Product" },
  { key: "totalAmount", header: "Amount", render: (v) => formatCurrency(v) },
  {
    key: "status",
    header: "Status",
    render: (v) => <StatusBadge status={v} />,
  },
];

const deliveriesColumns = [
  { key: "deliveryDate", header: "Date", render: (v) => formatDate(v) },
  { key: "customerName", header: "Customer" },
  { key: "deliveredBy", header: "Deliver By", render: (v) => formatDate(v) },
  {
    key: "deliveredQuantity",
    header: "Qty",
    render: (v) => Number(v || 0).toLocaleString("en-MM"),
  },
  {
    key: "status",
    header: "Status",
    render: (v) => <StatusBadge status={v} type="delivery" />,
  },
];

const forecastColumns = [
  { key: "productName", header: "Product" },
  { key: "forecastPeriod", header: "Period" },
  { key: "modelName", header: "Model" },
  {
    key: "predictedValue",
    header: "Predicted",
    render: (v) =>
      Number(v || 0).toLocaleString("en-MM", { maximumFractionDigits: 3 }),
  },
  {
    key: "mae",
    header: "MAE",
    render: (v) =>
      v
        ? Number(v).toLocaleString("en-MM", { maximumFractionDigits: 3 })
        : "\u2014",
  },
  {
    key: "rmse",
    header: "RMSE",
    render: (v) =>
      v
        ? Number(v).toLocaleString("en-MM", { maximumFractionDigits: 3 })
        : "\u2014",
  },
  {
    key: "forecastStatus",
    header: "Status",
    render: (v) => <StatusBadge status={v} />,
  },
  { key: "forecastDate", header: "Date", render: (v) => formatDate(v) },
];

const materialIssuesColumns = [
  { key: "customerName", header: "Customer" },
  { key: "issueDate", header: "Date", render: (v) => formatDate(v) },
  { key: "balance", header: "Balance", render: (v) => formatCurrency(v) },
  {
    key: "status",
    header: "Status",
    render: (v) => <StatusBadge status={v} />,
  },
  { key: "createdByName", header: "Created By" },
];

export default function DashboardPage() {
  const [data, setData] = useState(null);
  const [monthlySales, setMonthlySales] = useState([]);
  const [topProducts, setTopProducts] = useState([]);
  const [lowStock, setLowStock] = useState([]);
  const [pendingOrders, setPendingOrders] = useState([]);
  const [balances, setBalances] = useState([]);
  const [recentReturns, setRecentReturns] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [forecasts, setForecasts] = useState([]);
  const [materialIssues, setMaterialIssues] = useState([]);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [loadingLowStock, setLoadingLowStock] = useState(false);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [loadingBalances, setLoadingBalances] = useState(false);
  const [loadingDeliveries, setLoadingDeliveries] = useState(false);
  const [loadingReturns, setLoadingReturns] = useState(false);
  const [loadingForecasts, setLoadingForecasts] = useState(false);
  const [lowStockPage, setLowStockPage] = useState(1);
  const [pendingOrdersPage, setPendingOrdersPage] = useState(1);
  const [balancesPage, setBalancesPage] = useState(1);
  const [deliveriesPage, setDeliveriesPage] = useState(1);
  const [returnsPage, setReturnsPage] = useState(1);
  const [forecastsPage, setForecastsPage] = useState(1);
  const [pageSize] = useState(10);
  const [pagination, setPagination] = useState({});
  const dashboardReady = useRef(false);
  const statusChartRef = useRef(null);
  const warehouseChartRef = useRef(null);
  const salesChartRef = useRef(null);
  const productChartRef = useRef(null);

  const initialFetchUrl = useCallback(() => {
    const params = new URLSearchParams({
      "low-stock-page": lowStockPage,
      "low-stock-limit": pageSize,
      "orders-page": pendingOrdersPage,
      "orders-limit": pageSize,
      "balances-page": balancesPage,
      "balances-limit": pageSize,
      "deliveries-page": deliveriesPage,
      "deliveries-limit": pageSize,
      "returns-page": returnsPage,
      "returns-limit": pageSize,
      "forecasts-page": forecastsPage,
      "forecasts-limit": pageSize,
      "material-issues-limit": pageSize,
      "month-limit": 12,
      "product-limit": 10,
    });
    return `/dashboard?${params.toString()}`;
  }, [
    lowStockPage,
    pendingOrdersPage,
    balancesPage,
    deliveriesPage,
    returnsPage,
    forecastsPage,
    pageSize,
  ]);

  useEffect(() => {
    if (dashboardReady.current) return;

    let active = true;

    async function fetchDashboard() {
      setRefreshing(true);
      try {
        const payload = await apiRequest(initialFetchUrl());

        if (active) {
          const extracted = extractDashboardData(payload);
          setData(extracted.data);
          setMonthlySales(extracted.monthlySales);
          setTopProducts(extracted.topProducts);
          setLowStock(extracted.lowStock);
          setPendingOrders(extracted.pendingOrders);
          setBalances(extracted.balances);
          setRecentReturns(extracted.recentReturns);
          setDeliveries(extracted.deliveries);
          setForecasts(extracted.forecasts);
          setMaterialIssues(extracted.materialIssues);
          setPagination(extracted.pagination);
          setError("");
          dashboardReady.current = true;
        }
      } catch (requestError) {
        if (active) setError(requestError.message);
      } finally {
        if (active) setRefreshing(false);
      }
    }

    fetchDashboard();
    return () => {
      active = false;
    };
  }, [initialFetchUrl]);

  useEffect(() => {
    if (!dashboardReady.current || lowStockPage === 1) return;
    async function fetchLowStock() {
      setLoadingLowStock(true);
      try {
        const payload = await apiRequest(
          `/dashboard/low-stock?limit=${pageSize}&page=${lowStockPage}`,
        );
        setLowStock(payload.lowStock || []);
        setPagination((prev) => ({ ...prev, lowStock: payload.pagination }));
      } catch (err) {
        setError(err.message);
      } finally {
        setLoadingLowStock(false);
      }
    }
    fetchLowStock();
  }, [lowStockPage, pageSize]);

  useEffect(() => {
    if (!dashboardReady.current || pendingOrdersPage === 1) return;
    async function fetchOrders() {
      setLoadingOrders(true);
      try {
        const payload = await apiRequest(
          `/dashboard/pending-orders?limit=${pageSize}&page=${pendingOrdersPage}`,
        );
        setPendingOrders(payload.orders || []);
        setPagination((prev) => ({
          ...prev,
          pendingOrders: payload.pagination,
        }));
      } catch (err) {
        setError(err.message);
      } finally {
        setLoadingOrders(false);
      }
    }
    fetchOrders();
  }, [pendingOrdersPage, pageSize]);

  useEffect(() => {
    if (!dashboardReady.current || balancesPage === 1) return;
    async function fetchBalances() {
      setLoadingBalances(true);
      try {
        const payload = await apiRequest(
          `/dashboard/outstanding-balances?limit=${pageSize}&page=${balancesPage}`,
        );
        setBalances(payload.customers || []);
        setPagination((prev) => ({ ...prev, balances: payload.pagination }));
      } catch (err) {
        setError(err.message);
      } finally {
        setLoadingBalances(false);
      }
    }
    fetchBalances();
  }, [balancesPage, pageSize]);

  useEffect(() => {
    if (!dashboardReady.current || deliveriesPage === 1) return;
    async function fetchDeliveries() {
      setLoadingDeliveries(true);
      try {
        const payload = await apiRequest(
          `/dashboard/pending-deliveries?limit=${pageSize}&page=${deliveriesPage}`,
        );
        setDeliveries(payload.deliveries || []);
        setPagination((prev) => ({ ...prev, deliveries: payload.pagination }));
      } catch (err) {
        setError(err.message);
      } finally {
        setLoadingDeliveries(false);
      }
    }
    fetchDeliveries();
  }, [deliveriesPage, pageSize]);

  useEffect(() => {
    if (!dashboardReady.current || returnsPage === 1) return;
    async function fetchReturns() {
      setLoadingReturns(true);
      try {
        const payload = await apiRequest(
          `/dashboard/recent-returns?limit=${pageSize}&page=${returnsPage}`,
        );
        setRecentReturns(payload.returns || []);
        setPagination((prev) => ({ ...prev, returns: payload.pagination }));
      } catch (err) {
        setError(err.message);
      } finally {
        setLoadingReturns(false);
      }
    }
    fetchReturns();
  }, [returnsPage, pageSize]);

  useEffect(() => {
    if (!dashboardReady.current || forecastsPage === 1) return;
    async function fetchForecasts() {
      setLoadingForecasts(true);
      try {
        const payload = await apiRequest(
          `/dashboard/latest-forecasts?limit=${pageSize}&page=${forecastsPage}`,
        );
        setForecasts(payload.forecasts || []);
        setPagination((prev) => ({ ...prev, forecasts: payload.pagination }));
      } catch (err) {
        setError(err.message);
      } finally {
        setLoadingForecasts(false);
      }
    }
    fetchForecasts();
  }, [forecastsPage, pageSize]);

  useEffect(() => {
    if (!data || !statusChartRef.current || !warehouseChartRef.current)
      return undefined;

    const statusChart = new Chart(statusChartRef.current, {
      type: "doughnut",
      data: {
        labels: data.stockByStatus.map((row) => row.stockStatus),
        datasets: [
          {
            data: data.stockByStatus.map((row) => row.itemCount),
            backgroundColor: data.stockByStatus.map(
              (row) => statusColors[row.stockStatus] || "#64748b",
            ),
            borderWidth: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "bottom" },
          tooltip: {
            callbacks: {
              label: (context) => ` ${context.raw} inventory records`,
            },
          },
        },
      },
    });

    const warehouseChart = new Chart(warehouseChartRef.current, {
      type: "bar",
      data: {
        labels: data.stockByWarehouse.map((row) => row.warehouseName),
        datasets: [
          {
            label: "Stock quantity",
            data: data.stockByWarehouse.map((row) => Number(row.quantity)),
            backgroundColor: "#2563eb",
            borderRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { y: { beginAtZero: true } },
        plugins: { legend: { display: false } },
      },
    });

    return () => {
      statusChart.destroy();
      warehouseChart.destroy();
    };
  }, [data]);

  useEffect(() => {
    if (!data || !monthlySales.length || !salesChartRef.current)
      return undefined;

    const labels = monthlySales.map((row) => row.month).reverse();
    const retailData = monthlySales
      .map((row) => Number(row.retailSales))
      .reverse();
    const wholesaleData = monthlySales
      .map((row) => Number(row.wholesaleSales))
      .reverse();
    const totalData = monthlySales
      .map((row) => Number(row.totalSales))
      .reverse();

    const salesChart = new Chart(salesChartRef.current, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "Retail",
            data: retailData,
            backgroundColor: "#3b82f6",
            borderRadius: 4,
          },
          {
            label: "Wholesale",
            data: wholesaleData,
            backgroundColor: "#8b5cf6",
            borderRadius: 4,
          },
          {
            label: "Total",
            data: totalData,
            backgroundColor: "#10b981",
            borderRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          tooltip: {
            callbacks: {
              label: (ctx) =>
                `${ctx.dataset.label}: ${Math.round(ctx.parsed.y)} MMK`,
            },
          },
        },
        scales: {
          y: { beginAtZero: true, ticks: { callback: (v) => `${v} MMK` } },
        },
      },
    });

    return () => salesChart.destroy();
  }, [data, monthlySales]);

  useEffect(() => {
    if (!data || !topProducts.length || !productChartRef.current)
      return undefined;

    const chart = new Chart(productChartRef.current, {
      type: "bar",
      data: {
        labels: topProducts.map((row) => row.productName),
        datasets: [
          {
            label: "Sales value (MMK)",
            data: topProducts.map((row) => Number(row.totalValue)),
            backgroundColor: "#f59e0b",
            borderRadius: 4,
          },
        ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        scales: { x: { beginAtZero: true } },
      },
    });

    return () => chart.destroy();
  }, [data, topProducts]);

  const summary = data?.summary;
  const lowStockCount = summary
    ? Number(summary.lowStockItems) + Number(summary.outOfStockItems)
    : 0;

  return (
    <section>
      <PageHeader
        title="Dashboard"
        description="Live overview of Tun Pipe Shop operations."
      >
        <RefreshButton
          onRefresh={() => {
            dashboardReady.current = false;
            setLowStockPage(1);
            setPendingOrdersPage(1);
            setBalancesPage(1);
            setDeliveriesPage(1);
            setReturnsPage(1);
            setForecastsPage(1);
            setRefreshing(true);
            apiRequest(initialFetchUrl())
              .then((payload) => {
                const extracted = extractDashboardData(payload);
                setData(extracted.data);
                setMonthlySales(extracted.monthlySales);
                setTopProducts(extracted.topProducts);
                setLowStock(extracted.lowStock);
                setPendingOrders(extracted.pendingOrders);
                setBalances(extracted.balances);
                setRecentReturns(extracted.recentReturns);
                setDeliveries(extracted.deliveries);
                setForecasts(extracted.forecasts);
                setMaterialIssues(extracted.materialIssues);
                setPagination(extracted.pagination);
                setError("");
                dashboardReady.current = true;
              })
              .catch((err) => setError(err.message))
              .finally(() => {
                setRefreshing(false);
              });
          }}
          disabled={refreshing}
        />
      </PageHeader>

      {error && (
        <Alert
          type="error"
          dismissible
          onDismiss={() => setError("")}
          className="mt-4"
        >
          {error}
        </Alert>
      )}

      {!data && !error && (
        <LoadingState text="Loading dashboard..." className="mt-8" />
      )}

      {data && summary && (
        <>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <SummaryCard
              label="Today's Sales"
              value={formatCurrency(summary.todaySalesTotal)}
              tone="bg-green-600"
            />
            <SummaryCard
              label="Pending Orders"
              value={summary.pendingOrders}
              tone="bg-blue-600"
            />
            <SummaryCard
              label="Outstanding Balance"
              value={formatCurrency(summary.outstandingBalance)}
              tone="bg-red-600"
            />
            <SummaryCard
              label="Pending Deliveries"
              value={summary.pendingDeliveries}
              tone="bg-amber-600"
            />
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
             <SummaryCard
              label="Low / Out of Stock"
              value={lowStockCount}
              tone="bg-orange-500"
            />
            <SummaryCard
              label="Replenishment Needed"
              value={summary?.replenishmentNeeded || 0}
              tone="bg-amber-400"
            />
            <SummaryCard
              label="Total Payments"
              value={formatCurrency(summary.totalPayments)}
              tone="bg-cyan-600"
            />
            <SummaryCard
              label="Open Material Issues"
              value={summary.openMaterialIssues}
              tone="bg-purple-600"
            />
            <SummaryCard
              label="Pending Procurement"
              value={summary.pendingProcurement}
              tone="bg-rose-600"
            />
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <article className="rounded-xl bg-white p-6 shadow">
              <h3 className="text-lg font-semibold text-slate-800">
                Stock by status
              </h3>
              <div className="mt-4 h-64">
                <canvas ref={statusChartRef} aria-label="Stock status chart" />
              </div>
            </article>
            <article className="rounded-xl bg-white p-6 shadow">
              <h3 className="text-lg font-semibold text-slate-800">
                Stock by warehouse
              </h3>
              <div className="mt-4 h-64">
                <canvas
                  ref={warehouseChartRef}
                  aria-label="Stock by warehouse chart"
                />
              </div>
            </article>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <article className="rounded-xl bg-white p-6 shadow">
              <h3 className="text-lg font-semibold text-slate-800">
                Sales by month (last 12 months)
              </h3>
              <div className="mt-4 h-64">
                <canvas ref={salesChartRef} aria-label="Sales by month chart" />
              </div>
            </article>
            <article className="rounded-xl bg-white p-6 shadow">
              <h3 className="text-lg font-semibold text-slate-800">
                Top selling products by value
              </h3>
              <div className="mt-4 h-64">
                <canvas ref={productChartRef} aria-label="Top products chart" />
              </div>
            </article>
          </div>

          <div className="mt-6 rounded-xl bg-white p-6 shadow">
            <h3 className="text-lg font-semibold text-slate-800 mb-4">
              Operational alerts
            </h3>
            <div className="space-y-3">
              {lowStockCount > 0 && (
                <Alert type="warning" className="flex items-center gap-2">
                  <span aria-hidden="true" className="text-amber-600">
                    ⚠
                  </span>
                  <span>
                    {lowStockCount} product{lowStockCount > 1 ? "s are" : " is"}{" "}
                    low or out of stock. Review the Inventory page.
                  </span>
                </Alert>
              )}
              {Number(summary?.replenishmentNeeded) > 0 && (
                <Alert type="info" className="flex items-center gap-2">
                  <span aria-hidden="true" className="text-amber-400">
                    ⚊
                  </span>
                  <span>
                    {summary.replenishmentNeeded} product{summary.replenishmentNeeded > 1 ? "s need" : " needs"} main shop replenishment. Transfer from warehouse.
                  </span>
                </Alert>
              )}
              {Number(summary.pendingDeliveries) > 0 && (
                <Alert type="info" className="flex items-center gap-2">
                  <span aria-hidden="true" className="text-blue-600">
                    🚚
                  </span>
                  <span>
                    {summary.pendingDeliveries} deliver
                    {summary.pendingDeliveries > 1 ? "ies" : "y"} pending. Track
                    from the Deliveries page.
                  </span>
                </Alert>
              )}
              {Number(summary.openMaterialIssues) > 0 && (
                <Alert type="info" className="flex items-center gap-2">
                  <span aria-hidden="true" className="text-cyan-600">
                    📄
                  </span>
                  <span>
                    {summary.openMaterialIssues} open material issue
                    {summary.openMaterialIssues > 1 ? "s" : ""}. Review from the
                    Material Issues page.
                  </span>
                </Alert>
              )}
              {Number(summary.pendingProcurement) > 0 && (
                <Alert type="info" className="flex items-center gap-2">
                  <span aria-hidden="true" className="text-rose-600">
                    🛒
                  </span>
                  <span>
                    {summary.pendingProcurement} procurement request
                    {summary.pendingProcurement > 1 ? "s are" : " is"} pending
                    approval.
                  </span>
                </Alert>
              )}
              {lowStockCount === 0 &&
                Number(summary?.replenishmentNeeded) === 0 &&
                Number(summary.pendingDeliveries) === 0 &&
                Number(summary.openMaterialIssues) === 0 &&
                Number(summary.pendingProcurement) === 0 && (
                  <EmptyState
                    title="No operational alerts"
                    description="All systems are running normally. No low stock, pending deliveries, or open material issues."
                  />
                )}
            </div>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <article className="rounded-xl bg-white p-6 shadow">
              <h3 className="text-lg font-semibold text-slate-800 mb-4">
                Recent low stock items
              </h3>
              <Table
                columns={lowStockColumns}
                data={lowStock}
                rowKey="productId"
                loading={loadingLowStock}
                striped
                pagination={{
                  currentPage: lowStockPage,
                  totalPages: Math.max(
                    1,
                    Number(pagination.lowStock?.totalPages) || 1,
                  ),
                  totalItems: Math.max(
                    0,
                    Number(pagination.lowStock?.totalItems) || 0,
                  ),
                  pageSize: pageSize,
                  onPageChange: setLowStockPage,
                }}
               emptyMessage="No low stock items"
             />
            </article>
            <article className="rounded-xl bg-white p-6 shadow">
              <h3 className="text-lg font-semibold text-slate-800 mb-4">
                Pending orders
              </h3>
              <Table
                columns={pendingOrdersColumns}
                data={pendingOrders}
                rowKey="saleId"
                loading={loadingOrders}
                striped
                emptyMessage="No pending orders"
                pagination={{
                  currentPage: pendingOrdersPage,
                  totalPages: Math.max(
                    1,
                    Number(pagination.pendingOrders?.totalPages) || 1,
                  ),
                  totalItems: Math.max(
                    0,
                    Number(pagination.pendingOrders?.totalItems) || 0,
                  ),
                  pageSize: pageSize,
                  onPageChange: setPendingOrdersPage,
                }}
              />
            </article>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <article className="rounded-xl bg-white p-6 shadow">
              <h3 className="text-lg font-semibold text-slate-800 mb-4">
                Outstanding balances
              </h3>
              <Table
                columns={balancesColumns}
                data={balances}
                rowKey="customerId"
                loading={loadingBalances}
                striped
                pagination={{
                  currentPage: balancesPage,
                  totalPages: Math.max(
                    1,
                    Number(pagination.balances?.totalPages) || 1,
                  ),
                  totalItems: Math.max(
                    0,
                    Number(pagination.balances?.totalItems) || 0,
                  ),
                  pageSize: pageSize,
                  onPageChange: setBalancesPage,
                }}
                emptyMessage="No outstanding balances"
              />
            </article>
            <article className="rounded-xl bg-white p-6 shadow">
              <h3 className="text-lg font-semibold text-slate-800 mb-4">
                Pending deliveries
              </h3>
              <Table
                columns={deliveriesColumns}
                data={deliveries}
                rowKey="deliveryId"
                loading={loadingDeliveries}
                striped
                pagination={{
                  currentPage: deliveriesPage,
                  totalPages: Math.max(
                    1,
                    Number(pagination.deliveries?.totalPages) || 1,
                  ),
                  totalItems: Math.max(
                    0,
                    Number(pagination.deliveries?.totalItems) || 0,
                  ),
                  pageSize: pageSize,
                  onPageChange: setDeliveriesPage,
                }}
                emptyMessage="No pending deliveries"
              />
            </article>
          </div>

          <div className="mt-6 rounded-xl bg-white p-6 shadow">
            <h3 className="text-lg font-semibold text-slate-800 mb-4">
              Recent returns
            </h3>
            <Table
              columns={returnsColumns}
              data={recentReturns}
              rowKey="returnId"
              loading={loadingReturns}
              striped
              pagination={{
                currentPage: returnsPage,
                totalPages: Math.max(
                  1,
                  Number(pagination.returns?.totalPages) || 1,
                ),
                totalItems: Math.max(
                  0,
                  Number(pagination.returns?.totalItems) || 0,
                ),
                pageSize: pageSize,
                onPageChange: setReturnsPage,
                }}
                emptyMessage="No recent returns"
              />
          </div>

          <div className="mt-6 rounded-xl bg-white p-6 shadow">
            <h3 className="text-lg font-semibold text-slate-800 mb-4">
              Forecast summary
            </h3>
            <Table
              columns={forecastColumns}
              data={forecasts}
              rowKey="forecastId"
              loading={loadingForecasts}
              striped
              pagination={{
                currentPage: forecastsPage,
                totalPages: Math.max(
                  1,
                  Number(pagination.forecasts?.totalPages) || 1,
                ),
                totalItems: Math.max(
                  0,
                  Number(pagination.forecasts?.totalItems) || 0,
                ),
                pageSize: pageSize,
                onPageChange: setForecastsPage,
                }}
                emptyMessage="No forecast data available"
              />
          </div>

          <div className="mt-6 rounded-xl bg-white p-6 shadow">
            <h3 className="text-lg font-semibold text-slate-800 mb-4">
              Open material issues
            </h3>
            <Table
              columns={materialIssuesColumns}
              data={materialIssues}
              rowKey="issueId"
              striped
              emptyMessage="No open material issues"
            />
          </div>
        </>
      )}
    </section>
  );
}
