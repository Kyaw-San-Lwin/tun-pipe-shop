import { useEffect, useMemo, useRef, useState } from "react";
import Chart from "chart.js/auto";
import { apiRequest } from "../api/client";
import {
  Alert,
  Button,
  Combobox,
  EmptyState,
  Input,
  LoadingState,
  PageHeader,
  Select,
  StatusBadge,
  Table,
} from "../components";
import {
  formatCurrency,
  formatDate,
  formatNumber,
} from "../utils/salesHelpers";
import { getReportChartSeries } from "../utils/reportChartData";
import { reportSearchConfig, reportSearchHelperText } from "../utils/reportSearchConfig";
import { buildReportFilterParams } from "../utils/reportFilterParams";

const reportConfig = {
  sales: {
    group: "SALES",
    label: "Sales Summary",
    description: "All sales transactions within the selected period.",
    endpoint: "sales",
    dataKey: "sales",
    summaryKeys: ["totalCount", "totalAmount"],
    filters: ["startDate", "endDate", "saleType", "status", "search"],
  },
  "product-sales": {
    group: "SALES",
    label: "Product Sales",
    description: "Quantities and gross line values per product unit, before order-level discounts.",
    endpoint: "product-sales",
    dataKey: "products",
    summaryKeys: ["productCount", "totalValue"],
    filters: ["startDate", "endDate", "productId", "search"],
  },
  "retail-sales": {
    group: "SALES",
    label: "Retail Sales",
    description: "All retail sales transactions within the selected period.",
    endpoint: "retail-sales",
    dataKey: "sales",
    summaryKeys: ["totalCount", "totalAmount"],
    filters: ["startDate", "endDate", "customerId", "status", "search"],
  },
  "wholesale-sales": {
    group: "SALES",
    label: "Wholesale Sales",
    description: "All wholesale sales transactions with outstanding balances.",
    endpoint: "wholesale-sales",
    dataKey: "sales",
    summaryKeys: ["totalCount", "totalAmount"],
    filters: ["startDate", "endDate", "customerId", "status", "search"],
  },
  inventory: {
    group: "INVENTORY",
    label: "Inventory Status",
    description: "All inventory records with stock status.",
    endpoint: "inventory",
    dataKey: "inventory",
    summaryKeys: [],
    filters: ["warehouseId", "productId", "stockStatus", "search"],
  },
  "warehouse-stock": {
    group: "INVENTORY",
    label: "Warehouse Stock",
    description: "Stock levels grouped by warehouse and product.",
    endpoint: "warehouse-stock",
    dataKey: "stock",
    summaryKeys: [],
    filters: [],
  },
  "low-stock": {
    group: "INVENTORY",
    label: "Low Stock",
    description: "Products at or below their reorder level.",
    endpoint: "low-stock",
    dataKey: "lowStock",
    summaryKeys: ["itemCount"],
    filters: ["warehouseId", "productId", "categoryId", "search"],
  },
  "out-of-stock": {
    group: "INVENTORY",
    label: "Out of Stock",
    description: "Products with zero stock.",
    endpoint: "out-of-stock",
    dataKey: "outOfStock",
    summaryKeys: ["itemCount"],
    filters: ["warehouseId", "productId", "categoryId", "search"],
  },
  "stock-movements": {
    group: "INVENTORY",
    label: "Stock Movement History",
    description: "All inventory movements with timestamps and reasons.",
    endpoint: "stock-movements",
    dataKey: "movements",
    summaryKeys: ["totalCount", "totalQuantity"],
    filters: ["startDate", "endDate", "movementType", "productId", "warehouseId", "search"],
  },
  "customer-payments": {
    group: "CUSTOMERS",
    label: "Customer Payment History",
    description: "Recorded customer payments within the selected period.",
    endpoint: "customer-payments",
    dataKey: "payments",
    summaryKeys: ["totalCount", "totalAmount"],
    filters: [
      "startDate",
      "endDate",
      "customerId",
      "paymentMethod",
      "status",
      "search",
    ],
  },
  "outstanding-balances": {
    group: "CUSTOMERS",
    label: "Outstanding Balances",
    description: "Customers with outstanding sales balances.",
    endpoint: "outstanding-balances",
    dataKey: "customers",
    summaryKeys: [],
    filters: ["search"],
  },
  "goods-receiving": {
    group: "OPERATIONS",
    label: "Goods Receiving",
    description: "Goods received from suppliers.",
    endpoint: "goods-receiving",
    dataKey: "receipts",
    summaryKeys: [],
    filters: ["startDate", "endDate", "status", "search"],
  },
  "sales-returns": {
    group: "OPERATIONS",
    label: "Sales Returns",
    description: "Customer product returns.",
    endpoint: "sales-returns",
    dataKey: "returns",
    summaryKeys: [],
    filters: ["startDate", "endDate", "status", "search"],
  },
  deliveries: {
    group: "OPERATIONS",
    label: "Deliveries",
    description: "Delivery records and status.",
    endpoint: "deliveries",
    dataKey: "deliveries",
    summaryKeys: [],
    filters: ["startDate", "endDate", "status", "search"],
  },
  "material-issues": {
    group: "OPERATIONS",
    label: "Material Issues",
    description: "Materials temporarily issued to customers.",
    endpoint: "material-issues",
    dataKey: "issues",
    summaryKeys: [],
    filters: ["startDate", "endDate", "status", "search"],
  },
  "external-procurements": {
    group: "OPERATIONS",
    label: "External Procurement",
    description: "Items requested from external sources.",
    endpoint: "external-procurements",
    dataKey: "procurements",
    summaryKeys: [],
    filters: ["startDate", "endDate", "status", "search"],
  },
  "forecast-results": {
    group: "FORECASTING",
    label: "Forecast Results",
    description: "Stored forecast results from the forecasting models.",
    endpoint: "forecast-results",
    dataKey: "forecasts",
    summaryKeys: [],
    filters: ["productId", "startDate", "endDate", "status"],
  },
};

const reportGroups = {
  SALES: ["sales", "product-sales", "retail-sales", "wholesale-sales"],
  INVENTORY: ["inventory", "warehouse-stock", "low-stock", "out-of-stock", "stock-movements"],
  CUSTOMERS: ["customer-payments", "outstanding-balances"],
  OPERATIONS: [
    "goods-receiving",
    "sales-returns",
    "deliveries",
    "material-issues",
    "external-procurements",
  ],
  FORECASTING: ["forecast-results"],
};

const saleTypeOptions = [
  { value: "Retail", label: "Retail" },
  { value: "Wholesale", label: "Wholesale" },
];
const stockStatusOptions = [
  { value: "Available", label: "Available" },
  { value: "Low Stock", label: "Low Stock" },
  { value: "Out of Stock", label: "Out of Stock" },
];
const movementTypeOptions = [
  { value: "Initial Stock", label: "Initial Stock" },
  { value: "Purchase", label: "Purchase" },
  { value: "Sale", label: "Sale" },
  { value: "Adjustment", label: "Adjustment" },
  { value: "Transfer In", label: "Transfer In" },
  { value: "Transfer Out", label: "Transfer Out" },
  { value: "Return", label: "Return" },
  { value: "Correction", label: "Correction" },
];
const paymentMethodOptions = [
  { value: "Cash", label: "Cash" },
  { value: "Bank Transfer", label: "Bank Transfer" },
  { value: "Cheque", label: "Cheque" },
  { value: "Other", label: "Other" },
];
const saleStatusOptions = [
  { value: "Draft", label: "Draft" },
  { value: "Completed", label: "Completed" },
  { value: "Cancelled", label: "Cancelled" },
];
const procStatusOptions = [
  { value: "Requested", label: "Requested" },
  { value: "Approved", label: "Approved" },
  { value: "Fulfilled", label: "Fulfilled" },
  { value: "Rejected", label: "Rejected" },
  { value: "Cancelled", label: "Cancelled" },
];
const forecastStatusOptions = [
  { value: "Completed", label: "Completed" },
  { value: "Insufficient Data", label: "Insufficient Data" },
  { value: "Failed", label: "Failed" },
];

const filterLabels = {
  startDate: "Date From",
  endDate: "Date To",
  saleType: "Sale Type",
  status: "Status",
  customerId: "Customer",
  productId: "Product",
  warehouseId: "Warehouse",
  categoryId: "Category",
  stockStatus: "Stock Status",
  movementType: "Movement Type",
  paymentMethod: "Payment Method",
  procurementType: "Procurement Type",
};

const entityFilterConfig = {
  customerId: { endpoint: "customers", dataKey: "customers", nameKey: "customerName", search: true, detailKey: "phone" },
  productId: { endpoint: "products", dataKey: "products", nameKey: "productName", search: true, detailKey: "categoryName" },
  warehouseId: { endpoint: "warehouses", dataKey: "warehouses", nameKey: "warehouseName", detailKey: "location" },
  categoryId: { endpoint: "categories", dataKey: "categories", nameKey: "categoryName" },
};

function ReportEntityFilter({ filterKey, value, onChange, label }) {
  const config = entityFilterConfig[filterKey];
  const [inputState, setInputState] = useState({ selectedValue: "", selectedLabel: "", query: "" });
  const query = inputState.query;
  const inputValue = value
    ? (inputState.selectedValue === String(value) ? inputState.selectedLabel : "")
    : (inputState.selectedValue ? "" : inputState.query);
  const [options, setOptions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const requestRef = useRef(0);

  useEffect(() => {
    const requestId = ++requestRef.current;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams();
        if (config.search && query.trim()) params.set("search", query.trim());
        if (filterKey === "productId" || filterKey === "customerId") {
          params.set("page", "1");
          params.set("pageSize", "100");
        }
        const data = await apiRequest(`/${config.endpoint}?${params.toString()}`);
        if (requestId !== requestRef.current) return;
        const records = Array.isArray(data?.[config.dataKey]) ? data[config.dataKey] : [];
        const normalizedQuery = query.trim().toLocaleLowerCase();
        const matchingRecords = config.search || !normalizedQuery
          ? records
          : records.filter((record) => [record[config.nameKey], record[config.detailKey]]
            .filter(Boolean).some((part) => String(part).toLocaleLowerCase().includes(normalizedQuery)));
        setOptions(matchingRecords.map((record) => ({
          value: String(record[filterKey]),
          label: String(record[config.nameKey] || "Unnamed"),
          detail: config.detailKey ? record[config.detailKey] : "",
        })).map((option) => ({ ...option, label: option.detail ? `${option.label} · ${option.detail}` : option.label })));
      } catch (requestError) {
        if (requestId === requestRef.current) setError(requestError.message || `Could not load ${label.toLowerCase()} options.`);
      } finally {
        if (requestId === requestRef.current) setLoading(false);
      }
    }, config.search && query.trim() ? 250 : 0);
    return () => clearTimeout(timer);
  }, [config, filterKey, label, query]);

  return (
    <div className="relative" key={filterKey}>
      <Combobox
        label={label}
        value={value}
        inputValue={inputValue}
        onInputChange={(nextQuery) => {
          setInputState({ selectedValue: "", selectedLabel: "", query: nextQuery });
          if (value) onChange("");
        }}
        onChange={(event) => {
          const selected = options.find((option) => option.value === String(event.target.value));
          onChange(event.target.value);
          setInputState({ selectedValue: String(event.target.value), selectedLabel: selected?.label || "", query: "" });
        }}
        options={options}
        loading={loading}
        errorMessage={error}
        emptyMessage={query.trim() ? `No ${label.toLowerCase()} matches this search.` : `No ${label.toLowerCase()} options available.`}
        placeholder={`Search ${label.toLowerCase()} or choose All`}
        containerClassName="mb-0"
        clearable
        onClear={() => {
          setInputState({ selectedValue: "", selectedLabel: "", query: "" });
          onChange("");
        }}
      />
    </div>
  );
}

function getFilterOptions(filterKey, reportId) {
  if (filterKey === "saleType" && reportId === "sales") return saleTypeOptions;
  if (filterKey === "saleType") return saleTypeOptions;
  if (filterKey === "stockStatus") return stockStatusOptions;
  if (filterKey === "movementType") return movementTypeOptions;
  if (filterKey === "paymentMethod") return paymentMethodOptions;
  if (filterKey === "procurementType") {
    return [
      { value: "Customer Order", label: "Customer Order" },
      { value: "Stock Replenishment", label: "Stock Replenishment" },
    ];
  }
  switch (reportId) {
    case "sales":
    case "retail-sales":
    case "wholesale-sales":
      if (filterKey === "status") return saleStatusOptions;
      break;
    case "customer-payments":
      if (filterKey === "status")
        return [
          { value: "Pending", label: "Pending" },
          { value: "Completed", label: "Completed" },
          { value: "Failed", label: "Failed" },
          { value: "Cancelled", label: "Cancelled" },
        ];
      break;
    case "deliveries":
      if (filterKey === "status")
        return [
          { value: "Pending", label: "Pending" },
          { value: "In Transit", label: "In Transit" },
          { value: "Delivered", label: "Delivered" },
          { value: "Failed", label: "Failed" },
        ];
      break;
    case "sales-returns":
      if (filterKey === "status") return saleStatusOptions;
      break;
    case "material-issues":
      if (filterKey === "status")
        return [
          { value: "Pending", label: "Pending" },
          { value: "Issued", label: "Issued" },
          { value: "Partially Returned", label: "Partially Returned" },
          { value: "Returned", label: "Returned" },
          { value: "Completed", label: "Completed / Consumed" },
          { value: "Cancelled", label: "Cancelled" },
        ];
      break;
    case "external-procurements":
      if (filterKey === "status") return procStatusOptions;
      break;
    case "goods-receiving":
      if (filterKey === "status")
        return [
          { value: "Received", label: "Received" },
          { value: "Allocated", label: "Allocated" },
          { value: "Cancelled", label: "Cancelled" },
        ];
      break;
    case "forecast-results":
      if (filterKey === "status") return forecastStatusOptions;
      break;
  }
  return null;
}

function formatSummaryLabel(key, reportId) {
  if (reportId === "customer-payments" && key === "totalAmount") return "Completed Collections";
  const labels = {
    totalCount: "Records",
    totalAmount: "Total Amount",
    totalQuantity: "Total Quantity",
    productCount: "Products",
    itemCount: "Items",
  };
  return labels[key] || key.charAt(0).toUpperCase() + key.slice(1);
}

function formatSummaryValue(key, value) {
  if (key === "totalAmount") return formatCurrency(value);
  if (key === "totalQuantity") return formatNumber(value);
  return value;
}

const rowKeyMap = {
  sales: "saleId",
  "product-sales": (row) => `${row.productId}:${row.unit}`,
  "retail-sales": "saleId",
  "wholesale-sales": "saleId",
  inventory: "inventoryId",
  "warehouse-stock": (row) => `${row.warehouseId}:${row.productId}:${row.unit}`,
  "low-stock": "inventoryId",
    "out-of-stock": "inventoryId",
    "stock-movements": "movementId",
  "customer-payments": "paymentId",
  "outstanding-balances": "customerId",
  "goods-receiving": "receiptId",
  "sales-returns": (row) => row.returnItemId ?? row.returnId,
  deliveries: "deliveryId",
  "material-issues": "issueId",
  "external-procurements": "procurementId",
  "forecast-results": "forecastId",
};

const columnsMap = {
    sales: [
      { key: "saleDate", header: "Date", render: (v) => formatDate(v) },
    { key: "customerName", header: "Customer" },
    { key: "saleType", header: "Type" },
    { key: "totalAmount", header: "Total", render: (v) => formatCurrency(v) },
    { key: "discount", header: "Discount", render: (v) => formatCurrency(v) },
    {
      key: "status",
      header: "Status",
      render: (v) => <StatusBadge status={v} />,
    },
    { key: "createdBy", header: "Created By" },
  ],
    "product-sales": [
      { key: "productName", header: "Product" },
    { key: "unit", header: "Unit" },
    {
      key: "totalQuantity",
      header: "Qty Sold",
      render: (v) => formatNumber(v),
    },
    {
      key: "totalValue",
      header: "Total Value",
      render: (v) => formatCurrency(v),
    },
  ],
    "retail-sales": [
      { key: "saleDate", header: "Date", render: (v) => formatDate(v) },
    { key: "customerName", header: "Customer" },
    { key: "totalAmount", header: "Total", render: (v) => formatCurrency(v) },
    { key: "discount", header: "Discount", render: (v) => formatCurrency(v) },
    {
      key: "status",
      header: "Status",
      render: (v) => <StatusBadge status={v} />,
    },
    { key: "createdBy", header: "Created By" },
  ],
    "wholesale-sales": [
      { key: "saleDate", header: "Date", render: (v) => formatDate(v) },
    { key: "customerName", header: "Customer" },
    { key: "totalAmount", header: "Total", render: (v) => formatCurrency(v) },
    { key: "totalPaid", header: "Paid", render: (v) => formatCurrency(v) },
    {
      key: "outstandingBalance",
      header: "Outstanding",
      render: (v) => formatCurrency(v),
    },
    {
      key: "status",
      header: "Status",
      render: (v) => <StatusBadge status={v} />,
    },
  ],
    inventory: [
      { key: "productName", header: "Product" },
    { key: "warehouseName", header: "Warehouse" },
    { key: "unit", header: "Unit" },
    { key: "quantity", header: "Quantity", render: (v) => formatNumber(v) },
    {
      key: "reorderLevel",
      header: "Reorder Level",
      render: (v) => formatNumber(v),
    },
    {
      key: "stockStatus",
      header: "Status",
      render: (v) => <StatusBadge status={v} type="availability" />,
    },
    { key: "updatedAt", header: "Updated", render: (v) => formatDate(v) },
  ],
  "warehouse-stock": [
    { key: "warehouseName", header: "Warehouse" },
    { key: "productName", header: "Product" },
    { key: "unit", header: "Unit" },
    { key: "quantity", header: "Quantity", render: (v) => formatNumber(v) },
    {
      key: "stockStatus",
      header: "Status",
      render: (v) => <StatusBadge status={v} type="availability" />,
    },
  ],
    "low-stock": [
      { key: "productName", header: "Product" },
    { key: "warehouseName", header: "Warehouse" },
    { key: "unit", header: "Unit" },
    { key: "quantity", header: "Current Qty", render: (v) => formatNumber(v) },
    {
      key: "reorderLevel",
      header: "Reorder Level",
      render: (v) => formatNumber(v),
    },
    {
      key: "stockStatus",
      header: "Status",
      render: (v) => <StatusBadge status={v} type="availability" />,
    },
  ],
    "out-of-stock": [
      { key: "productName", header: "Product" },
      { key: "warehouseName", header: "Warehouse" },
      { key: "unit", header: "Unit" },
      { key: "quantity", header: "Current Qty", render: (v) => formatNumber(v) },
      {
        key: "reorderLevel",
        header: "Reorder Level",
        render: (v) => formatNumber(v),
      },
      {
        key: "stockStatus",
        header: "Status",
        render: (v) => <StatusBadge status={v} type="availability" />,
      },
    ],
    "stock-movements": [
      { key: "createdAt", header: "Date", render: (v) => formatDate(v) },
      { key: "productName", header: "Product" },
      { key: "warehouseName", header: "Warehouse" },
      { key: "unit", header: "Unit" },
      { key: "quantityDelta", header: "Change", render: (v) => formatNumber(v) },
      { key: "quantityAfter", header: "After", render: (v) => formatNumber(v) },
      { key: "movementType", header: "Type" },
      { key: "reason", header: "Reason" },
      { key: "createdByName", header: "User" },
    ],
    "customer-payments": [
      { key: "customerName", header: "Customer" },
    { key: "paymentDate", header: "Date", render: (v) => formatDate(v) },
    { key: "amount", header: "Amount", render: (v) => formatCurrency(v) },
    { key: "paymentMethod", header: "Method" },
    { key: "referenceNo", header: "Reference" },
    {
      key: "status",
      header: "Status",
      render: (v) => <StatusBadge status={v} type="payment" />,
    },
  ],
    "outstanding-balances": [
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
  ],
    "goods-receiving": [
      { key: "receiptReference", header: "Receipt" },
      { key: "supplierName", header: "Supplier" },
      { key: "productName", header: "Product" },
      { key: "cargoGateName", header: "Cargo Gate" },
      { key: "transportationMethod", header: "Transport Method" },
      { key: "expectedQuantity", header: "Expected Qty", render: (v) => formatNumber(v) },
      { key: "quantity", header: "Shop Received Qty", render: (v) => formatNumber(v) },
      { key: "unitCost", header: "Unit Cost", render: (v) => formatCurrency(v) },
      { key: "lineSubtotal", header: "Received Subtotal", render: (v) => formatCurrency(v) },
      { key: "transportationCost", header: "Transport Cost", render: (v) => v == null ? "—" : formatCurrency(v) },
      { key: "cargoArrivalDate", header: "Cargo Arrival", render: (v) => formatDate(v) },
      { key: "shopArrivalDate", header: "Shop Arrival", render: (v) => formatDate(v) },
      { key: "receivingStatus", header: "Receiving Status", render: (v) => <StatusBadge status={v} /> },
      { key: "status", header: "Allocation Status", render: (v) => <StatusBadge status={v} /> },
      { key: "receivedByName", header: "Recorded By" },
    ],
    "sales-returns": [
      { key: "saleId", header: "Sale #" },
    { key: "customerName", header: "Customer" },
    { key: "productName", header: "Product" },
    { key: "quantity", header: "Qty", render: (v) => formatNumber(v) },
    {
      key: "returnAmount",
      header: "Unit Price",
      render: (v) => formatCurrency(v),
    },
    { key: "totalAmount", header: "Total", render: (v) => formatCurrency(v) },
    { key: "reason", header: "Reason" },
    { key: "returnDate", header: "Date", render: (v) => formatDate(v) },
    {
      key: "status",
      header: "Status",
      render: (v) => <StatusBadge status={v} />,
    },
  ],
    deliveries: [
      { key: "saleId", header: "Sale #" },
    { key: "deliveryDate", header: "Date", render: (v) => formatDate(v) },
    { key: "customerName", header: "Customer" },
    { key: "vehicleType", header: "Vehicle" },
    { key: "deliverBy", header: "Deliver By", render: (v) => formatDate(v) },
    {
      key: "deliveredQuantity",
      header: "Delivered Qty",
      render: (v) => formatNumber(v),
    },
    {
      key: "status",
      header: "Status",
      render: (v) => <StatusBadge status={v} type="delivery" />,
    },
    { key: "assignedTo", header: "Assigned" },
  ],
    "material-issues": [
      { key: "customerName", header: "Customer" },
    { key: "issueDate", header: "Date", render: (v) => formatDate(v) },
    { key: "balance", header: "Balance", render: (v) => formatCurrency(v) },
    {
      key: "status",
      header: "Status",
      render: (v) => <StatusBadge status={v} type="material" />,
    },
    { key: "createdByName", header: "Created By" },
  ],
    "external-procurements": [
      { key: "customerName", header: "Customer" },
    { key: "productName", header: "Product" },
    { key: "procurementType", header: "Type" },
    { key: "quantity", header: "Qty", render: (v) => formatNumber(v) },
    { key: "externalSource", header: "Source" },
    { key: "purchaseCost", header: "Cost", render: (v) => formatCurrency(v) },
    {
      key: "sellingPrice",
      header: "Sell Price",
      render: (v) => formatCurrency(v),
    },
    { key: "requestDate", header: "Date", render: (v) => formatDate(v) },
    {
      key: "status",
      header: "Status",
      render: (v) => <StatusBadge status={v} />,
    },
  ],
    "forecast-results": [
      { key: "productName", header: "Product" },
    { key: "forecastPeriod", header: "Period" },
    { key: "modelName", header: "Model" },
    {
      key: "predictedValue",
      header: "Predicted",
      render: (v) => formatNumber(v, 3),
    },
    {
      key: "mae",
      header: "MAE",
      render: (v) => (v ? formatNumber(v, 3) : "\u2014"),
    },
    {
      key: "rmse",
      header: "RMSE",
      render: (v) => (v ? formatNumber(v, 3) : "\u2014"),
    },
    {
      key: "forecastStatus",
      header: "Status",
      render: (v) => <StatusBadge status={v} />,
    },
    { key: "forecastDate", header: "Generated", render: (v) => formatDate(v) },
  ],
};

function getColumns(reportId) {
  return columnsMap[reportId] || [{ key: "id", header: "ID" }];
}

function getRowKey(reportId) {
  return rowKeyMap[reportId] || "id";
}

function buildChartConfig(reportId, data) {
  if (!data || data.length === 0) return null;

  const formatDateShort = (value) => formatDate(value);
  const series = getReportChartSeries(reportId, data, formatDateShort);
  if (!series) return null;

  switch (reportId) {
    case "sales":
    case "retail-sales":
    case "wholesale-sales": {
      return {
        type: "bar",
        data: {
          labels: series.labels,
          datasets: [
            {
              label: "Sales (MMK)",
              data: series.values,
              backgroundColor: "#3b82f6",
              borderRadius: 4,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: { beginAtZero: true, ticks: { callback: (v) => `${v} MMK` } },
          },
        },
      };
    }
    case "product-sales": {
      return {
        type: "bar",
        data: {
          labels: series.labels,
          datasets: [
            {
              label: "Gross Line Value (MMK)",
              data: series.values,
              backgroundColor: "#f59e0b",
              borderRadius: 4,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          indexAxis: "y",
          scales: { x: { beginAtZero: true } },
        },
      };
    }
    case "low-stock":
    case "out-of-stock": {
      return {
        type: "bar",
        data: {
          labels: series.labels,
          datasets: [
            {
              label: "Current Quantity",
              data: series.values,
              backgroundColor: "#dc2626",
              borderRadius: 4,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: { y: { beginAtZero: true } },
        },
      };
    }
    case "inventory": {
      return {
        type: "doughnut",
        data: {
          labels: series.labels,
          datasets: [
            {
              data: series.values,
              backgroundColor: ["#16a34a", "#f59e0b", "#dc2626", "#64748b"],
              borderWidth: 0,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: "bottom" } },
        },
      };
    }
    case "customer-payments": {
      return {
        type: "bar",
        data: {
          labels: series.labels,
          datasets: [
            {
              label: "Completed Collections (MMK)",
              data: series.values,
              backgroundColor: "#10b981",
              borderRadius: 4,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: { beginAtZero: true, ticks: { callback: (v) => `${v} MMK` } },
          },
        },
      };
    }
    case "outstanding-balances": {
      return {
        type: "bar",
        data: {
          labels: series.labels,
          datasets: [
            {
              label: "Outstanding (MMK)",
              data: series.values,
              backgroundColor: "#ef4444",
              borderRadius: 4,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          indexAxis: "y",
          scales: { x: { beginAtZero: true } },
        },
      };
    }
    case "stock-movements": {
      return {
        type: "bar",
        data: {
          labels: series.labels,
          datasets: [
            {
              label: "Movements",
              data: series.values,
              backgroundColor: "#3b82f6",
              borderRadius: 4,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: { y: { beginAtZero: true } },
        },
      };
    }
    case "forecast-results": {
      return {
        type: "bar",
        data: {
          labels: series.labels,
          datasets: [
            {
              label: "Predicted Value",
              data: series.values,
              backgroundColor: "#8b5cf6",
              borderRadius: 4,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: { y: { beginAtZero: true } },
        },
      };
    }
    case "goods-receiving": {
      return {
        type: "bar",
        data: {
          labels: series.labels,
          datasets: [
            {
              label: "Goods Receipts",
              data: series.values,
              backgroundColor: "#0ea5e9",
              borderRadius: 4,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
        },
      };
    }
    default:
      return null;
  }
}

function ReportTypeSelector({
  selectedReport,
  onSelect,
  searchQuery,
  onSearchChange,
}) {
  const filteredGroups = Object.entries(reportGroups)
    .map(([groupName, reportIds]) => {
      const filteredIds = reportIds.filter((id) => {
        const config = reportConfig[id];
        if (!config) return false;
        const query = (searchQuery || "").toLowerCase();
        return (
          config.label.toLowerCase().includes(query) ||
          config.group.toLowerCase().includes(query)
        );
      });
      return filteredIds.length > 0 ? [groupName, filteredIds] : null;
    })
    .filter(Boolean);

  return (
    <div className="mb-6">
      <Input
        id="report-search"
        label="Search reports"
        placeholder="Search by report name or group..."
        value={searchQuery || ""}
        onChange={(event) => onSearchChange(event.target.value)}
        containerClassName="mb-4"
      />
      <div className="space-y-6">
        {filteredGroups.length === 0 ? (
          <EmptyState
            title="No matching reports"
            description="Try adjusting your search terms."
          />
        ) : (
          filteredGroups.map(([groupName, reportIds]) => (
            <div key={groupName}>
              <p className="px-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                {groupName}
              </p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {reportIds.map((reportId) => {
                  const config = reportConfig[reportId];
                  const isSelected = selectedReport === reportId;
                  return (
                    <button
                      type="button"
                      key={reportId}
                      onClick={() => onSelect(reportId)}
                      className={`
                        rounded-lg border p-4 text-left transition-all
                        ${
                          isSelected
                            ? "border-blue-600 bg-blue-50"
                            : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                        }
                      `}
                    >
                      <h4
                        className={`text-sm font-semibold ${isSelected ? "text-blue-800" : "text-slate-800"}`}
                      >
                        {config.label}
                      </h4>
                      <p className="mt-1 text-xs text-slate-500">
                        {config.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function ReportFilters({
  reportId,
  filters,
  onChange,
  onGenerate,
  generating,
  canGenerate,
  onClear,
  filterResetKey,
}) {
  const config = reportConfig[reportId];
  if (!config) return null;

  const visibleFilters = config.filters;

  function renderFilter(key) {
    const value = filters[key] || "";
    const label =
      filterLabels[key] || key.charAt(0).toUpperCase() + key.slice(1);
    const opts = getFilterOptions(key, reportId);

    if (key === "search") {
      const searchConfig = reportSearchConfig[reportId];
      return (
        <div key={key} className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <Input
              label={searchConfig.label}
              placeholder={searchConfig.placeholder}
              value={value}
              onChange={(event) => onChange(key, event.target.value)}
              helperText={reportSearchHelperText}
              containerClassName="mb-0"
            />
          </div>
          {value && (
            <button
              type="button"
              aria-label="Clear search"
              title="Clear search"
              onClick={() => onChange(key, "")}
              className="mt-[27px] inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <span aria-hidden="true">×</span>
            </button>
          )}
        </div>
      );
    }

    if (key === "startDate" || key === "endDate") {
      return (
        <div key={key}>
          <Input
            label={label}
            type="date"
            value={value}
            onChange={(event) => onChange(key, event.target.value)}
            containerClassName="mb-0"
          />
        </div>
      );
    }

    if (opts) {
      return (
        <div key={key}>
          <Select
            label={label}
            value={value}
            onChange={(event) => onChange(key, event.target.value)}
            options={opts}
            placeholder="All"
            containerClassName="mb-0"
          />
        </div>
      );
    }

    if (entityFilterConfig[key]) {
      return (
        <ReportEntityFilter
          key={`${key}-${filterResetKey}`}
          filterKey={key}
          value={value}
          label={label}
          onChange={(nextValue) => onChange(key, nextValue)}
        />
      );
    }

    const placeholder = key.replace(/([A-Z])/g, " $1").toLowerCase();
    return (
      <div key={key}>
        <Input
          label={label}
          type="number"
          min="1"
          value={value}
          onChange={(event) => onChange(key, event.target.value)}
          placeholder={`All ${placeholder}`}
          containerClassName="mb-0"
        />
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-white p-6 shadow">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {visibleFilters.map((key) => renderFilter(key))}
      </div>
      <div className="mt-4 flex items-center gap-2">
        <Button
          variant="primary"
          size="md"
          onClick={onGenerate}
          disabled={!canGenerate || generating}
        >
          {generating ? "Generating..." : "Generate Report"}
        </Button>
        <Button variant="secondary" size="sm" onClick={onClear}>
          Clear Filters
        </Button>
      </div>
    </div>
  );
}

function ReportResults({ reportId, result, onExport, onPageChange, onPageSizeChange }) {
  const config = reportConfig[reportId];
  const dataKey = config?.dataKey;
  const fullData = useMemo(() => result?.[dataKey] || [], [result, dataKey]);
  const [localPage, setLocalPage] = useState(1);
  const [localPageSize, setLocalPageSize] = useState(25);
  const summary = result?.summary || null;
  const reportFilters = result?.filters || {};
  const generatedAt = result?.generatedAt;
  const columns = getColumns(reportId);
  const rowKey = getRowKey(reportId);

  const serverPagination = ["sales", "stock-movements"].includes(reportId)
    ? result?.pagination
    : null;
  const currentPage = serverPagination?.currentPage ?? localPage;
  const pageSize = serverPagination?.pageSize ?? localPageSize;
  const totalItems = serverPagination?.totalItems ?? fullData.length;
  const totalPages = serverPagination?.totalPages ?? Math.max(1, Math.ceil(totalItems / pageSize));
  const paginatedData = serverPagination ? fullData : fullData.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const chartData = reportId === "sales" && result?.dailyTotals?.length
    ? result.dailyTotals
    : reportId === "customer-payments" && Array.isArray(result?.dailyTotals)
      ? result.dailyTotals
    : reportId === "stock-movements" && result?.movementTypeTotals
      ? result.movementTypeTotals
      : fullData;
  const chartConfig = useMemo(() => buildChartConfig(reportId, chartData), [reportId, chartData]);

  const chartRef = useRef(null);

  useEffect(() => {
    if (!chartRef.current || !chartConfig) return;
    const chart = new Chart(chartRef.current, chartConfig);
    return () => chart.destroy();
  }, [chartConfig]);

  if (!config) return null;

  const dateLabel =
    reportFilters.startDate || reportFilters.endDate
      ? `Period: ${reportFilters.startDate || "\u2014"} to ${reportFilters.endDate || "\u2014"}`
      : null;

  return (
    <div className="mt-6 rounded-xl bg-white p-6 shadow">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-lg font-semibold text-slate-800">{config.label}</h3>
        {totalItems > 0 && (
          <Button variant="secondary" size="sm" onClick={onExport}>
            Export CSV
          </Button>
        )}
      </div>

      {(dateLabel || generatedAt) && (
        <div className="mb-4 space-y-1 text-sm text-slate-600">
          {dateLabel && <p>{dateLabel}</p>}
          {generatedAt && (
            <p>
              Generated:{" "}
              {formatDate(generatedAt, {
                day: "2-digit",
                month: "short",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </p>
          )}
        </div>
      )}

      {summary && Object.keys(summary).length > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Object.entries(summary).map(([key, value]) => (
            <div key={key} className="rounded-lg bg-slate-50 p-3 text-center">
              <p className="text-xs text-slate-500">
                {formatSummaryLabel(key, reportId)}
              </p>
              <p className="text-lg font-semibold text-slate-800">
                {formatSummaryValue(key, value)}
              </p>
            </div>
          ))}
        </div>
      )}

      {chartConfig && (
        <div className="mb-6 h-64 w-full">
          <canvas ref={chartRef} aria-label={`${config.label} chart`} />
        </div>
      )}

      {fullData.length === 0 ? (
        <EmptyState
          title="No records found"
          description={reportFilters.search
            ? `No records matched “${reportFilters.search}” and the selected filters. Clear the search or adjust the filters, then click Generate Report.`
            : "No data matched the selected filters. Try clearing or adjusting the filters."}
        />
      ) : (
        <Table
          columns={columns}
          data={paginatedData}
          rowKey={rowKey}
          striped
          pagination={{
            currentPage,
            totalPages,
            totalItems,
            pageSize,
            pageSizeOptions: [10, 25, 50],
            onPageChange: onPageChange || setLocalPage,
            onPageSizeChange: onPageSizeChange || ((size) => { setLocalPageSize(size); setLocalPage(1); }),
          }}
        />
      )}
    </div>
  );
}

export default function ReportsPage() {
  const reportRequestId = useRef(0);
  const [selectedReport, setSelectedReport] = useState(null);
  const [filters, setFilters] = useState({});
  const [result, setResult] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [salesPageSize, setSalesPageSize] = useState(25);
  const [filterResetKey, setFilterResetKey] = useState(0);

  const canGenerate = selectedReport !== null;

  function invalidateReportRequest() {
    reportRequestId.current += 1;
    setGenerating(false);
  }

  function selectReport(reportId) {
    invalidateReportRequest();
    setSelectedReport(reportId);
    setResult(null);
    setError("");
  }

  function changeFilter(key, value) {
    invalidateReportRequest();
    setResult(null);
    setError("");
    setFilters((prev) => ({ ...prev, [key]: value }));
  }

  async function generateReport(requestedPage = 1, requestedPageSize = salesPageSize) {
    if (!selectedReport) return;
    const requestId = ++reportRequestId.current;
    const reportId = selectedReport;
    const requestFilters = { ...filters };
    setGenerating(true);
    setError("");
    setResult(null);

    const params = buildReportFilterParams(requestFilters);
    if (selectedReport === "sales") {
      params.set("page", String(requestedPage));
      params.set("pageSize", String(requestedPageSize));
    } else if (selectedReport === "stock-movements") {
      params.set("limit", String(requestedPageSize));
      params.set("offset", String((requestedPage - 1) * requestedPageSize));
    }

    try {
      const response = await apiRequest(
        `/reports/${reportId}?${params.toString()}`,
      );
      if (requestId !== reportRequestId.current) return;
      const dataKey = reportConfig[reportId].dataKey;
      if (!Array.isArray(response?.[dataKey])) {
        throw new Error(`The ${reportConfig[reportId].label} response did not include a valid ${dataKey} list.`);
      }
      setResult({
        [dataKey]: response[dataKey],
        summary: response.summary || null,
        pagination: response.pagination || null,
        dailyTotals: response.dailyTotals || null,
        movementTypeTotals: response.movementTypeTotals || null,
        filters: requestFilters,
        generatedAt: new Date().toISOString(),
      });
      if (reportId === "sales") {
        setSalesPageSize(response.pagination?.pageSize ?? requestedPageSize);
      }
    } catch (requestError) {
      if (requestId === reportRequestId.current) setError(requestError.message);
    } finally {
      if (requestId === reportRequestId.current) setGenerating(false);
    }
  }

  function clearFilters() {
    invalidateReportRequest();
    setResult(null);
    setError("");
    setFilters({});
    setFilterResetKey((key) => key + 1);
  }

  async function handleExport() {
    if (!result || !selectedReport) return;
    const dataKey = reportConfig[selectedReport].dataKey;
    let data = result[dataKey] || [];
    if (selectedReport === "sales" && result.pagination) {
      const params = buildReportFilterParams(result.filters);
      try {
        const response = await apiRequest(`/reports/sales?${params.toString()}`);
        if (!Array.isArray(response?.sales)) throw new Error("The sales export response is incomplete.");
        data = response.sales || [];
      } catch (requestError) {
        setError(requestError.message);
        return;
      }
    } else if (selectedReport === "stock-movements" && result.pagination) {
      const params = buildReportFilterParams(result.filters);
      const exportPageSize = 100;
      try {
        const exportPages = Math.ceil(result.pagination.totalItems / exportPageSize);
        data = [];
        for (let pageIndex = 0; pageIndex < exportPages; pageIndex += 1) {
          const pageParams = new URLSearchParams(params);
          pageParams.set("limit", String(exportPageSize));
          pageParams.set("offset", String(pageIndex * exportPageSize));
          const page = await apiRequest(`/reports/stock-movements?${pageParams.toString()}`);
          if (!Array.isArray(page?.movements)) {
            throw new Error("The stock movement export response is incomplete.");
          }
          data.push(...page.movements);
        }
      } catch (requestError) {
        setError(requestError.message);
        return;
      }
    }
    const columns = getColumns(selectedReport);
    const headers = columns.map((c) => c.header);
    const rows = data.map((row) =>
      columns
        .map((c) => {
          const cell =
            row[c.key] !== undefined && row[c.key] !== null ? row[c.key] : "";
          const str = String(cell);
          return `"${str.replace(/"/g, '""')}"`;
        })
        .join(","),
    );

    const csvContent = [headers.join(","), ...rows].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${reportConfig[selectedReport].label.replace(/\s+/g, "_")}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return (
    <section>
      <PageHeader
        title="Reports"
        description="Generate reports from sales, inventory and operational records."
      />

      {!selectedReport && (
        <ReportTypeSelector
          selectedReport={selectedReport}
          onSelect={selectReport}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
        />
      )}

      {selectedReport && (
        <>
          <div className="mt-4">
            <button
              type="button"
              onClick={() => {
                selectReport(null);
                setFilters({});
                setResult(null);
                setError("");
              }}
              className="text-sm text-blue-600 hover:text-blue-800 hover:underline"
            >
              &larr; Back to report selection
            </button>
            <h2 className="mt-1 text-xl font-bold text-slate-800">
              {reportConfig[selectedReport]?.label}
            </h2>
            <p className="text-sm text-slate-600">
              {reportConfig[selectedReport]?.description}
            </p>
          </div>

          <ReportFilters
            reportId={selectedReport}
            filters={filters}
            onChange={changeFilter}
            onGenerate={() => generateReport(1)}
            generating={generating}
            canGenerate={canGenerate}
            onClear={clearFilters}
            filterResetKey={filterResetKey}
          />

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

          {generating && (
            <LoadingState text="Generating report..." className="mt-6" />
          )}

          {!generating && result && (
            <ReportResults
              key={result.generatedAt}
              reportId={selectedReport}
              result={result}
              onExport={handleExport}
              onPageChange={["sales", "stock-movements"].includes(selectedReport) ? (page) => generateReport(page, salesPageSize) : undefined}
              onPageSizeChange={["sales", "stock-movements"].includes(selectedReport) ? (size) => { setSalesPageSize(size); generateReport(1, size); } : undefined}
            />
          )}

          {!generating && !result && !error && selectedReport && (
            <EmptyState
              title="No report generated"
              description="Set your filters and click 'Generate Report' to view results."
              className="mt-6"
            />
          )}
        </>
      )}
    </section>
  );
}
