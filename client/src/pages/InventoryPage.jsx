import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiRequest } from "../api/client";
import { formatDate, formatNumber } from "../utils/salesHelpers";
import {
  Alert,
  Button,
  EmptyState,
  Input,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  Table,
} from "../components";
import StockAdjustmentModal from "../components/inventory/StockAdjustmentModal";

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];
const DEFAULT_PAGE_SIZE = 25;

const statusFilterOptions = [
  { value: "", label: "All stock statuses" },
  { value: "Out of Stock", label: "Out of stock" },
  { value: "Low Stock", label: "Low stock" },
  { value: "Reorder Not Configured", label: "Reorder not configured" },
  { value: "In Stock", label: "In stock" },
];

function getCurrentUser() {
  try {
    return JSON.parse(localStorage.getItem("authUser") || "null");
  } catch {
    return null;
  }
}

function SummaryCard({ label, value, tone }) {
  return (
    <article className="text-center">
      <div className={`h-2 w-12 rounded ${tone} mx-auto`} />
      <p className="mt-4 text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-3xl font-bold text-slate-800">{value}</p>
    </article>
  );
}

function HistoryModal({ inventory, movements, onClose }) {
  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="Stock movement history"
      size="4xl"
      actions={
        <Button variant="secondary" size="sm" onClick={onClose}>
          Close
        </Button>
      }
    >
      <p className="text-sm text-slate-600">
        {inventory.productName} · {inventory.unit}
      </p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[700px] text-left">
          <thead className="bg-slate-50 text-sm text-slate-600">
            <tr>
              <th className="px-4 py-2">Date</th>
              <th className="px-4 py-2">Type</th>
              <th className="px-4 py-2">Change</th>
              <th className="px-4 py-2">After</th>
              <th className="px-4 py-2">Location</th>
              <th className="px-4 py-2">Reason</th>
              <th className="px-4 py-2">User</th>
            </tr>
          </thead>
          <tbody>
            {!movements.length && (
              <tr>
                <td
                  colSpan="7"
                  className="px-4 py-6 text-center text-slate-500"
                >
                  No movements recorded yet.
                </td>
              </tr>
            )}
            {movements.map((movement) => (
              <tr key={movement.movementId}>
                <td className="px-4 py-2 whitespace-nowrap">
                  {formatDate(movement.createdAt)}
                </td>
                <td className="px-4 py-2">{movement.movementType}</td>
                <td className="px-4 py-2 font-medium">
                  {Number(movement.quantityDelta) > 0 ? "+" : ""}
                  {formatNumber(movement.quantityDelta)}
                </td>
                <td className="px-4 py-2">
                  {formatNumber(movement.quantityAfter)}
                </td>
                <td className="px-4 py-2">{movement.warehouseName || "—"}</td>
                <td className="px-4 py-2">{movement.reason || "—"}</td>
                <td className="px-4 py-2">{movement.createdByName || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

function ReorderDisplay({ value, unit }) {
  if (!value || Number(value) === 0) {
    return <span className="text-slate-400">Not configured</span>;
  }
  return (
    <span className="font-medium text-slate-800">
      {formatNumber(value)} {unit}
    </span>
  );
}

function QuantityCell({ value, unit }) {
  return (
    <span className="font-semibold text-slate-800">
      {formatNumber(value)} {unit}
    </span>
  );
}

function UnitStockSummary({ units = [], locationsByUnit = {}, onShowLocations, onHistory }) {
  return (
    <div className="space-y-2">
      {units.map((unit) => (
        <div key={unit.productUnitId} className="border-b border-slate-100 pb-2 last:border-0 last:pb-0">
          <p className="font-semibold text-slate-800">{unit.unit}</p>
          <p className="text-sm text-slate-600">
            Total: {unit.totalStock == null ? <span className="text-slate-500">No stock record</span> : <QuantityCell value={unit.totalStock} unit={unit.unit} />}
            {" · "}Reorder: <ReorderDisplay value={unit.totalReorderLevel} unit={unit.unit} />
          </p>
          <p className="text-xs text-slate-500">
            Main Shop: {unit.mainShopStock == null ? "No record" : `${formatNumber(unit.mainShopStock)} ${unit.unit}`}
            {" · "}Other warehouses: {unit.warehouseStock == null ? "No records" : `${formatNumber(unit.warehouseStock)} ${unit.unit}`}
          </p>
          <p className="mt-1 text-sm">
            <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${unit.totalStock == null ? "bg-slate-100 text-slate-700" : Number(unit.totalStock) === 0 ? "bg-red-50 text-red-700" : Number(unit.totalReorderLevel) > 0 && Number(unit.totalStock) <= Number(unit.totalReorderLevel) ? "bg-amber-50 text-amber-800" : Number(unit.totalReorderLevel) > 0 ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-700"}`}>
              {unit.totalStock == null ? "No stock record" : Number(unit.totalStock) === 0 ? "Out of stock" : Number(unit.totalReorderLevel) > 0 && Number(unit.totalStock) <= Number(unit.totalReorderLevel) ? "Low stock" : Number(unit.totalReorderLevel) > 0 ? "In stock" : "Reorder not configured"}
            </span>
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => onShowLocations(unit)} aria-expanded={Boolean(locationsByUnit[unit.productUnitId])}>
              {locationsByUnit[unit.productUnitId] ? "Hide locations" : "View warehouse quantities"}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => onHistory(unit)}>Stock history</Button>
          </div>
          {locationsByUnit[unit.productUnitId] && (
            <ul className="mt-2 space-y-1 rounded-lg bg-slate-50 p-3 text-sm" aria-label={`${unit.unit} stock by warehouse`}>
              {locationsByUnit[unit.productUnitId].map((location) => (
                <li key={location.inventoryId} className="flex flex-wrap justify-between gap-x-4">
                  <span>{location.warehouseName}</span>
                  <span className="font-medium">{formatNumber(location.quantity)} {unit.unit}</span>
                </li>
              ))}
              {!locationsByUnit[unit.productUnitId].length && <li className="text-slate-500">No inventory record exists for this unit.</li>}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

export default function InventoryPage() {
  const navigate = useNavigate();
  const [inventory, setInventory] = useState([]);
  const [pagination, setPagination] = useState({
    currentPage: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    totalItems: 0,
    totalPages: 1,
  });
  const [categories, setCategories] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedInventory, setSelectedInventory] = useState(null);
  const [adjustmentOpen, setAdjustmentOpen] = useState(false);
  const [historyItem, setHistoryItem] = useState(null);
  const [movements, setMovements] = useState([]);
  const [locationsByUnit, setLocationsByUnit] = useState({});

  const currentUser = getCurrentUser();
  const canAdjust = currentUser?.role === "Owner";

  const buildParams = useCallback(() => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (categoryFilter) params.set("categoryId", categoryFilter);
    if (warehouseFilter) params.set("warehouseId", warehouseFilter);
    if (statusFilter) params.set("stockStatus", statusFilter);
    params.set("page", pagination.currentPage);
    params.set("limit", pagination.pageSize);
    return params.toString();
  }, [
    search,
    categoryFilter,
    warehouseFilter,
    statusFilter,
    pagination.currentPage,
    pagination.pageSize,
  ]);

  async function fetchInventory() {
    setLoading(true);
    setError("");
    try {
      const data = await apiRequest(`/inventory/overview?${buildParams()}`);
      setInventory(data.inventory || []);
      if (data.pagination) {
        setPagination((prev) => ({ ...prev, ...data.pagination }));
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  async function fetchSummary() {
    setLoadingSummary(true);
    try {
      const data = await apiRequest("/inventory/summary");
      setSummary({
        summary: data.summary,
        lowStockItems: data.lowStockItems || [],
        outOfStockItems: data.outOfStockItems || [],
        recentMovements: data.recentMovements || [],
      });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoadingSummary(false);
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest("/categories?status=Active"),
      apiRequest("/warehouses?status=Active"),
    ])
      .then(([categoryData, warehouseData]) => {
        if (!active) return;
        setCategories(categoryData.categories || []);
        setWarehouses(warehouseData.warehouses || []);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void active;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchInventory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    search,
    categoryFilter,
    warehouseFilter,
    statusFilter,
    pagination.currentPage,
    pagination.pageSize,
  ]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchSummary();
  }, []);

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      if (searchInput.trim() !== search) {
        setSearch(searchInput.trim());
        setPagination((prev) => ({ ...prev, currentPage: 1 }));
      }
    }, 300);
    return () => clearTimeout(timeoutId);
  }, [searchInput, search]);

  const activeFilters = useMemo(() => {
    const filters = [];
    if (search) filters.push({ label: "Search", value: search });
    if (categoryFilter) {
      const cat = categories.find(
        (c) => String(c.categoryId) === String(categoryFilter),
      );
      if (cat) filters.push({ label: "Category", value: cat.categoryName });
    }
    if (warehouseFilter) {
      const warehouse = warehouses.find((item) => String(item.warehouseId) === String(warehouseFilter));
      if (warehouse) filters.push({ label: "Warehouse", value: warehouse.warehouseName });
    }
    if (statusFilter) filters.push({ label: "Status", value: statusFilter });
    return filters;
  }, [search, categoryFilter, warehouseFilter, statusFilter, categories, warehouses]);

  function clearAllFilters() {
    setSearchInput("");
    setSearch("");
    setCategoryFilter("");
    setWarehouseFilter("");
    setStatusFilter("");
    setPagination((prev) => ({ ...prev, currentPage: 1 }));
  }

  function handlePageChange(page) {
    setPagination((prev) => ({ ...prev, currentPage: page }));
  }

  function handlePageSizeChange(size) {
    setPagination({
      currentPage: 1,
      pageSize: size,
      totalItems: 0,
      totalPages: 1,
    });
  }

  async function handleAdjustmentSave(inventoryId, adjustmentData) {
    try {
      await apiRequest(`/inventory/${inventoryId}/adjust`, {
        method: "POST",
        body: JSON.stringify(adjustmentData),
      });
      setMessage("Stock adjusted successfully.");
      setAdjustmentOpen(false);
      setSelectedInventory(null);
      await Promise.all([fetchInventory(), fetchSummary()]);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function handleHistory(item) {
    setHistoryItem(item);
    try {
      const data = await apiRequest(
        `/inventory/product/${item.productId}/movements?productUnitId=${item.productUnitId}`,
      );
      setMovements(data.movements || []);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function showWarehouseLocations(unit) {
    if (locationsByUnit[unit.productUnitId]) {
      setLocationsByUnit((current) => ({ ...current, [unit.productUnitId]: null }));
      return;
    }
    try {
      const params = new URLSearchParams({ productId: String(unit.productId), productUnitId: String(unit.productUnitId), limit: "100" });
      const data = await apiRequest(`/inventory?${params}`);
      setLocationsByUnit((current) => ({ ...current, [unit.productUnitId]: data.inventory || [] }));
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  const inventoryColumns = [
      {
        key: "productName",
        header: "Product",
        render: (value, row) => (
          <button
            type="button"
            onClick={() => navigate(`/inventory/product/${row.productId}`)}
            className="font-medium text-blue-600 hover:text-blue-800 hover:underline"
          >
            {value}
          </button>
        ),
      },
      {
        key: "stockByUnit",
        header: "Stock by unit and location",
        render: (_value, row) => <UnitStockSummary units={row.units} locationsByUnit={locationsByUnit} onShowLocations={showWarehouseLocations} onHistory={(unit) => handleHistory({ ...row, ...unit })} />,
      },
      {
        key: "updatedAt",
        header: "Last updated",
        render: (value) => formatDate(value),
      },
      {
        header: "Actions",
        render: (_value, row) => (
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate(`/inventory/product/${row.productId}`)}
            >
              View
            </Button>
          </div>
        ),
      },
  ];

  return (
    <section>
      <PageHeader
        title="Inventory Management"
        description="View stock quantities, warehouse locations, and replenishment needs. Quantities stay separate for each unit."
      >
        {canAdjust && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => navigate(`/inventory/product/`)}
          >
            View Product Units
          </Button>
        )}
      </PageHeader>

      {message && (
        <Alert
          type="success"
          dismissible
          onDismiss={() => setMessage("")}
          className="mt-4"
        >
          {message}
        </Alert>
      )}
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

      {summary && !loadingSummary && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <SummaryCard
            label="Total Products"
            value={summary.summary?.totalActiveProducts || 0}
            tone="bg-blue-600"
          />
          <SummaryCard
            label="Product units low on stock"
            value={summary.summary?.lowStockCount || 0}
            tone="bg-amber-600"
          />
          <SummaryCard
            label="Product units out of stock"
            value={summary.summary?.outOfStockCount || 0}
            tone="bg-red-600"
          />
          <SummaryCard
            label="Product units without reorder level"
            value={summary.summary?.reorderNotConfiguredCount || 0}
            tone="bg-slate-500"
          />
        </div>
      )}

      <div className="mt-6 grid gap-3 rounded-xl bg-white p-4 shadow sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2">
          <Input
            id="inventory-search"
            label="Search products"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search by product name..."
            containerClassName="mb-0"
          />
        </div>
        <Select
          label="Category"
          value={categoryFilter}
          onChange={(event) => {
            setCategoryFilter(event.target.value);
            setPagination((prev) => ({ ...prev, currentPage: 1 }));
          }}
          options={categories.map((c) => ({
            value: c.categoryId,
            label: c.categoryName,
          }))}
          placeholder="All categories"
          containerClassName="mb-0"
        />
        <Select
          label="Stock Status"
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value);
            setPagination((prev) => ({ ...prev, currentPage: 1 }));
          }}
          options={statusFilterOptions}
          placeholder="All statuses"
          containerClassName="mb-0"
        />
        <Select
          label="Warehouse"
          value={warehouseFilter}
          onChange={(event) => { setWarehouseFilter(event.target.value); setPagination((prev) => ({ ...prev, currentPage: 1 })); }}
          options={warehouses.map((warehouse) => ({ value: warehouse.warehouseId, label: warehouse.warehouseName }))}
          placeholder="All warehouses"
          containerClassName="mb-0"
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-white px-4 py-3 shadow sm:mt-2">
        <div className="ml-auto flex items-center gap-3">
          {activeFilters.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
              {activeFilters.map((f) => (
                <span
                  key={f.label}
                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs"
                >
                  <span className="font-medium">{f.label}:</span>
                  <span>{f.value}</span>
                </span>
              ))}
            </div>
          )}
          <Button variant="secondary" size="sm" onClick={clearAllFilters}>
            Clear Filters
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void fetchInventory();
              void fetchSummary();
            }}
          >
            Refresh
          </Button>
        </div>
      </div>

      {!loading && inventory.length === 0 && activeFilters.length > 0 && (
        <EmptyState
          title="No stock matches the selected filters"
          description="Try another search term or clear the filters."
          className="mt-6"
        >
          <Button variant="secondary" size="sm" onClick={clearAllFilters}>
            Clear Filters
          </Button>
        </EmptyState>
      )}

      {!loading && inventory.length === 0 && activeFilters.length === 0 && (
        <EmptyState
          title="No inventory records found"
          description="No stock has been added to inventory yet. Stock is created when goods are received and allocated to a warehouse."
          className="mt-6"
        />
      )}

      {loading && <LoadingState text="Loading inventory..." className="mt-6" />}

      {!loading && inventory.length > 0 && (
        <div className="mt-6">
          <Table
            columns={inventoryColumns}
            data={inventory}
            rowKey="productId"
            loading={false}
            striped
            emptyMessage="No inventory records"
            pagination={{
              currentPage: pagination.currentPage,
              totalPages: pagination.totalPages,
              totalItems: pagination.totalItems,
              pageSize: pagination.pageSize,
              pageSizeOptions: PAGE_SIZE_OPTIONS,
              onPageChange: handlePageChange,
              onPageSizeChange: handlePageSizeChange,
            }}
          />
        </div>
      )}

      {!loading && inventory.length > 0 && (
        <p className="mt-3 text-sm text-slate-500">
          Showing{" "}
          {Math.min(
            (pagination.currentPage - 1) * pagination.pageSize + 1,
            pagination.totalItems,
          )}
          –
          {Math.min(
            pagination.currentPage * pagination.pageSize,
            pagination.totalItems,
          )}{" "}
          of {pagination.totalItems} products
        </p>
      )}

      {adjustmentOpen && selectedInventory && (
        <StockAdjustmentModal
          inventory={{
            ...selectedInventory,
            unit: selectedInventory.unit,
          }}
          isOpen={adjustmentOpen}
          onClose={() => {
            setAdjustmentOpen(false);
            setSelectedInventory(null);
          }}
          onSave={handleAdjustmentSave}
        />
      )}

      {historyItem && (
        <HistoryModal
          inventory={historyItem}
          movements={movements}
          onClose={() => {
            setHistoryItem(null);
            setMovements([]);
          }}
        />
      )}
    </section>
  );
}
