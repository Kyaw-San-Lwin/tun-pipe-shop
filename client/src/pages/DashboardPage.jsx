import { useEffect, useId, useRef, useState } from "react";
import Chart from "chart.js/auto";
import { useNavigate } from "react-router-dom";
import { apiRequest } from "../api/client";
import { formatCurrency, formatDate } from "../utils/salesHelpers";
import {
  buildDashboardUrl,
  buildSectionUrl,
  extractDashboardData,
} from "../utils/dashboardLogic";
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

function SummarySubCard({ label, value, tone }) {
  return (
    <div className="rounded-lg border border-slate-200 px-3 py-2">
      <p className={`mb-1 h-1 w-8 rounded ${tone}`} />
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-lg font-semibold text-slate-800">{value}</p>
    </div>
  );
}

function CollapsibleSection({ title, children, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  const contentId = `collapsible-content-${id}`;
  return (
    <article className="rounded-xl bg-white p-6 shadow">
      <button
        type="button"
        className="mb-4 flex w-full items-center justify-between text-left outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 rounded"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={contentId}
      >
        <h3 className="text-lg font-semibold text-slate-800">{title}</h3>
        <span
          className={`transition-transform duration-200 text-slate-400 ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        >
          ▼
        </span>
      </button>
      {open && (
        <div id={contentId} className="collapsible-content">
          {children}
        </div>
      )}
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

const lowStockColumns = [
  { key: "productName", header: "Product" },
  { key: "unit", header: "Unit" },
  { key: "warehouseName", header: "Stock scope" },
  {
    key: "quantity",
    header: "Total Qty",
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
  { key: "deliverBy", header: "Deliver By" },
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
  const navigate = useNavigate();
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
  const [sectionErrors, setSectionErrors] = useState({});
  const [refreshKey, setRefreshKey] = useState(0);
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
  const fetchAbort = useRef(null);
  const refreshGuard = useRef(false);

  useEffect(() => {
    if (fetchAbort.current) {
      fetchAbort.current.abort();
    }
    const controller = new AbortController();
    fetchAbort.current = controller;

    const url = buildDashboardUrl(
      {
        lowStockPage,
        pendingOrdersPage,
        balancesPage,
        deliveriesPage,
        returnsPage,
        forecastsPage,
      },
      pageSize,
    );

    setRefreshing(true);
    apiRequest(url, { signal: controller.signal })
      .then((payload) => {
        if (controller.signal.aborted) return;
        refreshGuard.current = false;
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
        setSectionErrors({});
        dashboardReady.current = true;
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        refreshGuard.current = false;
        if (err.name === "AbortError") return;
        setError(err.message);
        setData(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setRefreshing(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  useEffect(() => {
    if (!dashboardReady.current || refreshGuard.current) return;
    const controller = new AbortController();
    async function fetchLowStock() {
      setLoadingLowStock(true);
      try {
        const payload = await apiRequest(
          buildSectionUrl("lowStock", lowStockPage, pageSize),
          { signal: controller.signal },
        );
        setLowStock(payload.lowStock || []);
        setPagination((prev) => ({ ...prev, lowStock: payload.pagination }));
        setSectionErrors((prev) => {
          const copy = { ...prev };
          delete copy.lowStock;
          return copy;
        });
      } catch (err) {
        if (err.name === "AbortError") return;
        setSectionErrors((prev) => ({ ...prev, lowStock: err.message }));
        setLowStock([]);
      } finally {
        if (!controller.signal.aborted) setLoadingLowStock(false);
      }
    }
    fetchLowStock();
    return () => controller.abort();
  }, [lowStockPage, pageSize]);

  useEffect(() => {
    if (!dashboardReady.current || refreshGuard.current) return;
    const controller = new AbortController();
    async function fetchOrders() {
      setLoadingOrders(true);
      try {
        const payload = await apiRequest(
          buildSectionUrl("orders", pendingOrdersPage, pageSize),
          { signal: controller.signal },
        );
        setPendingOrders(payload.orders || []);
        setPagination((prev) => ({
          ...prev,
          pendingOrders: payload.pagination,
        }));
        setSectionErrors((prev) => {
          const copy = { ...prev };
          delete copy.orders;
          return copy;
        });
      } catch (err) {
        if (err.name === "AbortError") return;
        setSectionErrors((prev) => ({ ...prev, orders: err.message }));
        setPendingOrders([]);
      } finally {
        if (!controller.signal.aborted) setLoadingOrders(false);
      }
    }
    fetchOrders();
    return () => controller.abort();
  }, [pendingOrdersPage, pageSize]);

  useEffect(() => {
    if (!dashboardReady.current || refreshGuard.current) return;
    const controller = new AbortController();
    async function fetchBalances() {
      setLoadingBalances(true);
      try {
        const payload = await apiRequest(
          buildSectionUrl("balances", balancesPage, pageSize),
          { signal: controller.signal },
        );
        setBalances(payload.customers || []);
        setPagination((prev) => ({ ...prev, balances: payload.pagination }));
        setSectionErrors((prev) => {
          const copy = { ...prev };
          delete copy.balances;
          return copy;
        });
      } catch (err) {
        if (err.name === "AbortError") return;
        setSectionErrors((prev) => ({ ...prev, balances: err.message }));
        setBalances([]);
      } finally {
        if (!controller.signal.aborted) setLoadingBalances(false);
      }
    }
    fetchBalances();
    return () => controller.abort();
  }, [balancesPage, pageSize]);

  useEffect(() => {
    if (!dashboardReady.current || refreshGuard.current) return;
    const controller = new AbortController();
    async function fetchDeliveries() {
      setLoadingDeliveries(true);
      try {
        const payload = await apiRequest(
          buildSectionUrl("deliveries", deliveriesPage, pageSize),
          { signal: controller.signal },
        );
        setDeliveries(payload.deliveries || []);
        setPagination((prev) => ({ ...prev, deliveries: payload.pagination }));
        setSectionErrors((prev) => {
          const copy = { ...prev };
          delete copy.deliveries;
          return copy;
        });
      } catch (err) {
        if (err.name === "AbortError") return;
        setSectionErrors((prev) => ({ ...prev, deliveries: err.message }));
        setDeliveries([]);
      } finally {
        if (!controller.signal.aborted) setLoadingDeliveries(false);
      }
    }
    fetchDeliveries();
    return () => controller.abort();
  }, [deliveriesPage, pageSize]);

  useEffect(() => {
    if (!dashboardReady.current || refreshGuard.current) return;
    const controller = new AbortController();
    async function fetchReturns() {
      setLoadingReturns(true);
      try {
        const payload = await apiRequest(
          buildSectionUrl("returns", returnsPage, pageSize),
          { signal: controller.signal },
        );
        setRecentReturns(payload.returns || []);
        setPagination((prev) => ({ ...prev, returns: payload.pagination }));
        setSectionErrors((prev) => {
          const copy = { ...prev };
          delete copy.returns;
          return copy;
        });
      } catch (err) {
        if (err.name === "AbortError") return;
        setSectionErrors((prev) => ({ ...prev, returns: err.message }));
        setRecentReturns([]);
      } finally {
        if (!controller.signal.aborted) setLoadingReturns(false);
      }
    }
    fetchReturns();
    return () => controller.abort();
  }, [returnsPage, pageSize]);

  useEffect(() => {
    if (!dashboardReady.current || refreshGuard.current) return;
    const controller = new AbortController();
    async function fetchForecasts() {
      setLoadingForecasts(true);
      try {
        const payload = await apiRequest(
          buildSectionUrl("forecasts", forecastsPage, pageSize),
          { signal: controller.signal },
        );
        setForecasts(payload.forecasts || []);
        setPagination((prev) => ({ ...prev, forecasts: payload.pagination }));
        setSectionErrors((prev) => {
          const copy = { ...prev };
          delete copy.forecasts;
          return copy;
        });
      } catch (err) {
        if (err.name === "AbortError") return;
        setSectionErrors((prev) => ({ ...prev, forecasts: err.message }));
        setForecasts([]);
      } finally {
        if (!controller.signal.aborted) setLoadingForecasts(false);
      }
    }
    fetchForecasts();
    return () => controller.abort();
  }, [forecastsPage, pageSize]);

  useEffect(() => {
    if (!data) return undefined;
    const charts = [];

    if (data.stockByStatus.length > 0 && statusChartRef.current) charts.push(new Chart(statusChartRef.current, {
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
    }));

    if (data.stockByWarehouse.length > 0 && warehouseChartRef.current) charts.push(new Chart(warehouseChartRef.current, {
      type: "bar",
      data: {
        labels: data.stockByWarehouse.map((row) => row.warehouseName),
        datasets: [
          {
            label: "Inventory records",
            data: data.stockByWarehouse.map((row) =>
              Number(row.inventoryRecords),
            ),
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
    }));

    return () => charts.forEach((chart) => chart.destroy());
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
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          tooltip: {
            callbacks: {
              label: (ctx) =>
                `${ctx.dataset.label}: ${Math.round(ctx.parsed.y)} MMK`,
            },
          },
        },
        scales: {
          x: { stacked: true },
          y: {
            beginAtZero: true,
            stacked: true,
            ticks: { callback: (v) => `${v} MMK` },
          },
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
        description={
          data ? (
            <>
              Live overview of Tun Pipe Shop operations.
              <br />
              Today (
              <time dateTime={summary?.todayDate}>
                {summary?.todayDate || "—"}
              </time>
              ) in Yangon (UTC+6:30).
            </>
          ) : (
            "Live overview of Tun Pipe Shop operations."
          )
        }
      >
        <RefreshButton
          onRefresh={() => {
            refreshGuard.current = true;
            setLowStockPage(1);
            setPendingOrdersPage(1);
            setBalancesPage(1);
            setDeliveriesPage(1);
            setReturnsPage(1);
            setForecastsPage(1);
            setRefreshKey((k) => k + 1);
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
          <div className="mt-6 grid gap-4 xl:grid-cols-4">
            <article className="relative rounded-xl bg-white p-6 shadow xl:col-span-2">
              <div className="h-2 w-12 rounded bg-green-600" />
              <p className="mt-4 text-sm text-slate-500">Today's Takings</p>
              <p className="mt-1 text-4xl font-extrabold text-slate-800">
                {formatCurrency(summary.todaysTakings)}
              </p>
              <p className="mt-3 text-xs text-slate-400">
                Retail sales + wholesale payments received
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <SummarySubCard
                  label="Retail sales"
                  value={formatCurrency(summary.todayRetailSalesTotal)}
                  tone="bg-green-500"
                />
                <SummarySubCard
                  label="Wholesale payments"
                  value={formatCurrency(summary.todayPaymentsReceived)}
                  tone="bg-cyan-500"
                />
              </div>
            </article>
            <article className="rounded-xl bg-white p-6 shadow xl:col-span-2">
              <div className="h-2 w-12 rounded bg-green-400" />
              <p className="mt-4 text-sm text-slate-500">
                Today's Wholesale Sales
              </p>
              <p className="mt-1 text-4xl font-extrabold text-slate-800">
                {formatCurrency(summary.todayWholesaleSalesTotal)}
              </p>
              <p className="mt-3 text-xs text-slate-400">
                New wholesale voucher value (incl. credit sales)
              </p>
            </article>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <SummaryCard
              label="Today's Wholesale Orders"
              value={summary.todayOrdersCount}
              tone="bg-blue-600"
            />
            <SummaryCard
              label="Today's Deliveries"
              value={summary.todayDeliveriesCount}
              tone="bg-amber-600"
            />
            <SummaryCard
              label="Today's Sales Returns"
              value={formatCurrency(summary.todaySalesReturnsTotal)}
              tone="bg-red-600"
            />
            <SummaryCard
              label="Today's Goods Received"
              value={summary.todayGoodsReceivedCount}
              tone="bg-indigo-600"
            />
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <SummaryCard
              label="Pending Orders"
              value={summary.pendingOrders}
              tone="bg-blue-500"
            />
            <SummaryCard
              label="Outstanding Balance"
              value={formatCurrency(summary.outstandingBalance)}
              tone="bg-red-500"
            />
            <SummaryCard
              label="Pending Deliveries"
              value={summary.pendingDeliveries}
              tone="bg-amber-400"
            />
            <SummaryCard
              label="Low / Out of Stock"
              value={lowStockCount}
              tone="bg-orange-500"
            />
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <SummaryCard
              label="Replenishment Needed"
              value={summary?.replenishmentNeeded || 0}
              tone="bg-amber-300"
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
              {data.stockByStatus.length > 0 ? (
                <div className="mt-4 h-64">
                  <canvas ref={statusChartRef} aria-label="Stock status chart" />
                </div>
              ) : <EmptyState title="No stock status data" description="Inventory records will appear here when stock is available." />}
            </article>
            <article className="rounded-xl bg-white p-6 shadow">
              <h3 className="text-lg font-semibold text-slate-800">
                Stock by warehouse
              </h3>
              {data.stockByWarehouse.length > 0 ? (
                <div className="mt-4 h-64">
                  <canvas ref={warehouseChartRef} aria-label="Stock by warehouse chart" />
                </div>
              ) : <EmptyState title="No warehouse data" description="Warehouse inventory records will appear here when stock is recorded." />}
            </article>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <article className="rounded-xl bg-white p-6 shadow">
              <h3 className="text-lg font-semibold text-slate-800">
                Sales by month (last 12 months)
              </h3>
              {monthlySales.length > 0 ? (
                <div className="mt-4 h-64"><canvas ref={salesChartRef} aria-label="Sales by month chart" /></div>
              ) : <EmptyState title="No sales data" description="Completed sales will appear here by month." />}
            </article>
            <article className="rounded-xl bg-white p-6 shadow">
              <h3 className="text-lg font-semibold text-slate-800">
                Top selling products by value
              </h3>
              {topProducts.length > 0 ? (
                <div className="mt-4 h-64"><canvas ref={productChartRef} aria-label="Top products chart" /></div>
              ) : <EmptyState title="No product sales data" description="Product sales will appear here after completed sales." />}
            </article>
          </div>

          <div className="mt-6 rounded-xl bg-white p-6 shadow">
            <h3 className="text-lg font-semibold text-slate-800 mb-4">
              Operational alerts
            </h3>
            <div className="space-y-3">
              {lowStockCount > 0 && (
                <Alert type="warning">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <span aria-hidden="true" className="text-amber-600">
                        ⚠
                      </span>
                      <span>
                        {lowStockCount} product{lowStockCount > 1 ? "s are" : " is"}{" "}
                        low or out of stock.
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate("/inventory")}
                      className="text-sm font-medium text-blue-600 hover:text-blue-800 underline"
                    >
                      Review inventory →
                    </button>
                  </div>
                </Alert>
              )}
              {Number(summary?.replenishmentNeeded) > 0 && (
                <Alert type="info">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <span aria-hidden="true" className="text-amber-400">
                        ⚊
                      </span>
                      <span>
                        {summary.replenishmentNeeded} product
                        {summary.replenishmentNeeded > 1 ? "s need" : " needs"} main
                        shop replenishment.
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate("/inventory")}
                      className="text-sm font-medium text-blue-600 hover:text-blue-800 underline"
                    >
                      Transfer from warehouse →
                    </button>
                  </div>
                </Alert>
              )}
              {Number(summary.pendingOrders) > 0 && (
                <Alert type="info">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <span aria-hidden="true" className="text-blue-500">
                        📋
                      </span>
                      <span>
                        {summary.pendingOrders} pending order
                        {summary.pendingOrders > 1 ? "s need" : " needs"} attention.
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate("/sales/wholesale")}
                      className="text-sm font-medium text-blue-600 hover:text-blue-800 underline"
                    >
                      Review orders →
                    </button>
                  </div>
                </Alert>
              )}
              {Number(summary.pendingDeliveries) > 0 && (
                <Alert type="info">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <span aria-hidden="true" className="text-blue-600">
                        🚚
                      </span>
                      <span>
                        {summary.pendingDeliveries} deliver
                        {summary.pendingDeliveries > 1 ? "ies" : "y"} pending.
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate("/deliveries")}
                      className="text-sm font-medium text-blue-600 hover:text-blue-800 underline"
                    >
                      Track deliveries →
                    </button>
                  </div>
                </Alert>
              )}
              {Number(summary.openMaterialIssues) > 0 && (
                <Alert type="info">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <span aria-hidden="true" className="text-cyan-600">
                        📄
                      </span>
                      <span>
                        {summary.openMaterialIssues} open material issue
                        {summary.openMaterialIssues > 1 ? "s" : ""}.
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate("/material-issues")}
                      className="text-sm font-medium text-blue-600 hover:text-blue-800 underline"
                    >
                      Open issues →
                    </button>
                  </div>
                </Alert>
              )}
              {Number(summary.pendingProcurement) > 0 && (
                <Alert type="info">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <span aria-hidden="true" className="text-rose-600">
                        🛒
                      </span>
                      <span>
                        {summary.pendingProcurement} procurement request
                        {summary.pendingProcurement > 1 ? "s are" : " is"} pending
                        approval.
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate("/external-procurements")}
                      className="text-sm font-medium text-blue-600 hover:text-blue-800 underline"
                    >
                      Review procurements →
                    </button>
                  </div>
                </Alert>
              )}
              {lowStockCount === 0 &&
                Number(summary?.replenishmentNeeded) === 0 &&
                Number(summary.pendingOrders) === 0 &&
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

          <div className="mt-6">
            <CollapsibleSection title="Recent low or out-of-stock items">
              {sectionErrors.lowStock && (
                <Alert type="error" className="mb-3">
                  {sectionErrors.lowStock}
                </Alert>
              )}
              <Table
                columns={lowStockColumns}
                data={lowStock}
                rowKey="inventoryId"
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
                emptyMessage="No low or out-of-stock items"
              />
            </CollapsibleSection>
          </div>

          <div className="mt-2">
            <CollapsibleSection title="Pending orders">
              {sectionErrors.orders && (
                <Alert type="error" className="mb-3">
                  {sectionErrors.orders}
                </Alert>
              )}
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
            </CollapsibleSection>
          </div>

          <div className="mt-2">
            <CollapsibleSection title="Outstanding balances">
              {sectionErrors.balances && (
                <Alert type="error" className="mb-3">
                  {sectionErrors.balances}
                </Alert>
              )}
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
            </CollapsibleSection>
          </div>

          <div className="mt-2">
            <CollapsibleSection title="Pending deliveries">
              {sectionErrors.deliveries && (
                <Alert type="error" className="mb-3">
                  {sectionErrors.deliveries}
                </Alert>
              )}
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
            </CollapsibleSection>
          </div>

          <div className="mt-2">
            <CollapsibleSection title="Recent returns" defaultOpen={false}>
              {sectionErrors.returns && (
                <Alert type="error" className="mb-3">
                  {sectionErrors.returns}
                </Alert>
              )}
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
            </CollapsibleSection>
          </div>

          <div className="mt-2">
            <CollapsibleSection title="Forecast summary" defaultOpen={false}>
              {sectionErrors.forecasts && (
                <Alert type="error" className="mb-3">
                  {sectionErrors.forecasts}
                </Alert>
              )}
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
            </CollapsibleSection>
          </div>

          <div className="mt-2">
            <CollapsibleSection
              title="Open material issues"
              defaultOpen={false}
            >
              <Table
                columns={materialIssuesColumns}
                data={materialIssues}
                rowKey="issueId"
                striped
                emptyMessage="No open material issues"
              />
            </CollapsibleSection>
          </div>
        </>
      )}
    </section>
  );
}
