import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { apiRequest } from "../api/client";
import { calculateTwoLevelStatus } from "../utils/stockStatus";
import { formatDate, formatDateTime, formatNumber } from "../utils/salesHelpers";
import { Alert, Button, EmptyState, LoadingState, PageHeader, StatusBadge } from "../components";
import StockAdjustmentModal from "../components/inventory/StockAdjustmentModal";
import StockTransferModal from "../components/inventory/StockTransferModal";

function getCurrentUser() {
  try {
    return JSON.parse(localStorage.getItem("authUser") || "null");
  } catch {
    return null;
  }
}

export default function InventoryDetailPage() {
  const { productId } = useParams();
  const navigate = useNavigate();
  const [product, setProduct] = useState(null);
  const [inventory, setInventory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedInventory, setSelectedInventory] = useState(null);
  const [adjustmentOpen, setAdjustmentOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferItem, setTransferItem] = useState(null);
  const [warehouses, setWarehouses] = useState([]);
  const [message, setMessage] = useState("");
  const [movementsByUnit, setMovementsByUnit] = useState({});
  const [reconciliation, setReconciliation] = useState(null);

  const currentUser = getCurrentUser();
  const canAdjust = currentUser?.role === "Owner";

  useEffect(() => {
    let active = true;

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setError("");

    apiRequest(`/products/${productId}`)
      .then((data) => {
        if (!active) return;
        setProduct(data.product);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      });

    apiRequest(`/products/${productId}/inventory`)
      .then((data) => {
        if (!active) return;
        setInventory(data.inventory || []);
        setLoading(false);
      })
      .catch((requestError) => {
        if (active) {
          setError(requestError.message);
          setLoading(false);
        }
      });

    apiRequest(`/warehouses?status=Active`)
      .then((data) => {
        if (active) setWarehouses(data.warehouses || []);
      })
      .catch(() => {});

    apiRequest(`/inventory/product/${productId}/reconcile`)
      .then((data) => {
        if (active) setReconciliation(data);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [productId]);

  async function fetchMovements(inventoryId, productUnitId) {
    if (!productUnitId) return;
    try {
      const data = await apiRequest(`/inventory/${inventoryId}/movements`);
      setMovementsByUnit((prev) => ({ ...prev, [inventoryId]: data.movements || [] }));
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function handleAdjustmentSave(inventoryId, adjustmentData) {
    try {
      await apiRequest(`/inventory/${inventoryId}/adjust`, {
        method: "POST",
        body: JSON.stringify(adjustmentData),
      });
      setSelectedInventory(null);
      setAdjustmentOpen(false);
      const data = await apiRequest(`/products/${productId}/inventory`);
      setInventory(data.inventory || []);
      await apiRequest(`/inventory/product/${productId}/reconcile`)
        .then((res) => setReconciliation(res))
        .catch(() => {});
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function handleTransferSave(inventoryId, transferData) {
    const sourceItem = inventory.find((item) => item.inventoryId === inventoryId);
    if (!sourceItem) return;
    try {
      await apiRequest(`/inventory/transfer`, {
        method: "POST",
        body: JSON.stringify({
          productId: Number(productId),
          productUnitId: sourceItem.productUnitId,
          fromWarehouseId: transferData.fromWarehouseId,
          toWarehouseId: transferData.toWarehouseId,
          quantity: transferData.quantity,
          reason: transferData.note,
        }),
      });
      setMessage("Stock transferred successfully.");
      setTransferOpen(false);
      setTransferItem(null);
      const data = await apiRequest(`/products/${productId}/inventory`);
      setInventory(data.inventory || []);
      await apiRequest(`/inventory/product/${productId}/reconcile`)
        .then((res) => setReconciliation(res))
        .catch(() => {});
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  const { totalQuantity, totalUnit, canAggregate } = useMemo(() => {
    if (inventory.length === 0) return { totalQuantity: 0, totalUnit: null, canAggregate: false };
    const baseUnit = inventory[0].unit;
    const allSameUnit = inventory.every((item) => item.unit === baseUnit);
    if (!allSameUnit) return { totalQuantity: null, totalUnit: null, canAggregate: false };
    const total = inventory.reduce((sum, item) => sum + parseInt(item.quantity, 10), 0);
    return { totalQuantity: total, totalUnit: baseUnit, canAggregate: true };
  }, [inventory]);

  const { stockOverview, combinedStatus } = useMemo(() => {
    if (inventory.length === 0) {
      return { stockOverview: null, combinedStatus: null };
    }

    const baseUnit = inventory[0].unit;
    const allSameUnit = inventory.every((item) => item.unit === baseUnit);
    if (!allSameUnit) {
      return { stockOverview: null, combinedStatus: null };
    }

    const mainShopWarehouseIds = warehouses
      .filter((w) => w.warehouseType === "Main Shop")
      .map((w) => String(w.warehouseId));

    const mainShopStock = inventory
      .filter((item) => mainShopWarehouseIds.includes(String(item.warehouseId)))
      .reduce((sum, item) => sum + parseInt(item.quantity, 10), 0);

    const total = inventory.reduce((sum, item) => sum + parseInt(item.quantity, 10), 0);
    const warehouseStock = total - mainShopStock;

    const maxReorder = Math.max(
      ...inventory.map((item) => Number(item.reorderLevel) || 0),
    );
    const maxMainShopReorder = Math.max(
      ...inventory.map((item) => Number(item.reorderLevel) || 0),
    );

    const statuses = calculateTwoLevelStatus(
      total,
      maxReorder,
      mainShopStock,
      maxMainShopReorder,
      warehouseStock,
    );

    return {
      stockOverview: {
        productName: inventory[0].productName,
        unit: baseUnit,
        totalStock: total,
        totalReorderLevel: maxReorder,
        mainShopStock,
        mainShopReorderLevel: maxMainShopReorder,
        warehouseStock,
      },
      combinedStatus: statuses,
    };
  }, [inventory, warehouses]);

  const getReorderDisplay = (item) => {
    if (!item.reorderLevel || Number(item.reorderLevel) === 0) {
      return <span className="text-slate-400">Not configured</span>;
    }
    return (
      <span className="font-medium text-slate-800">
        {formatNumber(item.reorderLevel)} {item.unit}
      </span>
    );
  };

  if (loading) {
    return (
      <section>
        <LoadingState text="Loading inventory..." className="mt-6" />
      </section>
    );
  }

  if (error) {
    return (
      <section>
        <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">
          {error}
        </Alert>
      </section>
    );
  }

  if (!product && !loading) {
    return (
      <section>
        <EmptyState
          title="Product not found"
          description="The requested product does not exist or has been deactivated."
        >
          <Button variant="secondary" size="sm" onClick={() => navigate("/inventory")}>
            Back to Inventory
          </Button>
        </EmptyState>
      </section>
    );
  }

  return (
    <section>
      <PageHeader
        title={product?.productName || "Product Inventory"}
        description={
          product?.description ||
          (product?.categoryName ? `Category: ${product.categoryName}` : "View stock by warehouse for this product.")
        }
      >
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => navigate("/inventory")}>
            Back to Inventory
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate(`/products/${productId}`)}
          >
            View Product Details
          </Button>
        </div>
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

      {product && (
        <p className="mt-2 text-sm text-slate-500">
          Category: {product.categoryName || "—"} · <StatusBadge status={product.status} />
        </p>
      )}

      {inventory.length === 0 && !loading && (
        <EmptyState
          title="No stock records for this product"
          description="This product has no inventory records in any warehouse."
          className="mt-6"
        >
          <Button variant="secondary" size="sm" onClick={() => navigate("/inventory")}>
            Browse All Inventory
          </Button>
        </EmptyState>
      )}

      {stockOverview && combinedStatus && (
        <article className="mt-6 rounded-xl bg-white p-6 shadow">
          <h3 className="text-lg font-semibold text-slate-800 mb-4">
            Stock Overview
          </h3>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <dt className="text-xs text-slate-500">Total Stock</dt>
              <dd className="mt-1 font-semibold text-slate-800">
                {formatNumber(stockOverview.totalStock)} {stockOverview.unit}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Main Shop Stock</dt>
              <dd className="mt-1 font-semibold text-slate-800">
                {formatNumber(stockOverview.mainShopStock)} {stockOverview.unit}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Warehouse Stock</dt>
              <dd className="mt-1 font-semibold text-slate-800">
                {formatNumber(stockOverview.warehouseStock)} {stockOverview.unit}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Status</dt>
              <dd className="mt-1">
                <StatusBadge status={combinedStatus.combinedStatus} type="availability" />
              </dd>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-200 pt-4 sm:grid-cols-4">
            <div>
              <dt className="text-xs text-slate-500">Total Reorder Level</dt>
              <dd className="mt-1 font-medium text-slate-800">
                {stockOverview.totalReorderLevel > 0
                  ? `${formatNumber(stockOverview.totalReorderLevel)} ${stockOverview.unit}`
                  : "Not configured"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Main Shop Reorder</dt>
              <dd className="mt-1 font-medium text-slate-800">
                {stockOverview.mainShopReorderLevel > 0
                  ? `${formatNumber(stockOverview.mainShopReorderLevel)} ${stockOverview.unit}`
                  : "Not configured"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Total Status</dt>
              <dd className="mt-1">
                <StatusBadge status={combinedStatus.totalStatus} type="availability" />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Main Shop Status</dt>
              <dd className="mt-1">
                <StatusBadge status={combinedStatus.mainShopStatus} type="availability" />
              </dd>
            </div>
          </div>
        </article>
      )}

      {inventory.length > 0 && (
        <>
          <article className="mt-6 rounded-xl bg-white p-6 shadow">
            <h3 className="text-lg font-semibold text-slate-800 mb-4">
              Stock by warehouse
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left">
                <thead className="bg-slate-50 text-sm text-slate-600">
                  <tr>
                    <th className="px-6 py-4">Warehouse</th>
                    <th className="px-6 py-4">Location</th>
                    <th className="px-6 py-4">Unit</th>
                    <th className="px-6 py-4">Quantity</th>
                    <th className="px-6 py-4">Reorder Level</th>
                    <th className="px-6 py-4">Status</th>
                    <th className="px-6 py-4">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-slate-700">
                  {inventory.map((item) => (
                    <tr key={item.inventoryId}>
                      <td className="px-6 py-4">
                        <button
                          type="button"
                          onClick={() => navigate(`/warehouses/${item.warehouseId}`)}
                          className="font-medium text-blue-600 hover:text-blue-800 hover:underline"
                        >
                          {item.warehouseName}
                        </button>
                      </td>
                      <td className="px-6 py-4 text-slate-500">{item.location || "—"}</td>
                      <td className="px-6 py-4">{item.unit}</td>
                      <td className="px-6 py-4 font-semibold">
                        {formatNumber(item.quantity)}
                      </td>
                      <td className="px-6 py-4">{getReorderDisplay(item)}</td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <StatusBadge status={item.stockStatus} type="availability" />
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => navigate(`/warehouses/${item.warehouseId}`)}
                            className="text-sm font-medium text-blue-600 hover:text-blue-800"
                          >
                            View Warehouse
                          </button>
                          {canAdjust && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setSelectedInventory(item);
                                setAdjustmentOpen(true);
                              }}
                            >
                              Adjust
                            </Button>
                          )}
                          {canAdjust && inventory.length > 1 && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setTransferItem(item);
                                setTransferOpen(true);
                              }}
                            >
                              Transfer
                            </Button>
                          )}
                          <button
                            type="button"
                            onClick={() => fetchMovements(item.inventoryId, item.productUnitId)}
                            className="text-sm font-medium text-blue-600 hover:text-blue-800 hover:underline"
                          >
                            History
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 border-t border-slate-200 pt-4">
              <div className="flex items-baseline justify-between">
                {canAggregate ? (
                  <p className="text-lg font-semibold text-slate-800">
                    Total: {formatNumber(totalQuantity)} {totalUnit}
                  </p>
                ) : (
                  <p className="text-sm text-amber-700">
                    Total stock cannot be calculated automatically because this product is
                    stored in different incompatible units across warehouses.
                  </p>
                )}
                <p className="text-sm text-slate-500">
                  Last updated:{" "}
                  {inventory.length > 0
                    ? formatDate(
                        inventory.reduce((latest, item) =>
                          new Date(item.updatedAt) > new Date(latest) ? item.updatedAt : latest,
                        ),
                      )
                    : "—"}
                </p>
              </div>
            </div>
          </article>

          <article className="mt-6 rounded-xl bg-white p-6 shadow">
            <h3 className="mb-4 text-md font-semibold text-slate-800">
              Product information
            </h3>
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">Product name</dt>
                <dd className="font-medium text-slate-800">{product?.productName}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Category</dt>
                <dd className="font-medium text-slate-800">{product?.categoryName || "—"}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Status</dt>
                <dd>
                  <StatusBadge status={product?.status} />
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Stock records</dt>
                <dd className="font-medium text-slate-800">{inventory.length} warehouse{inventory.length !== 1 ? "s" : ""}</dd>
              </div>
             </dl>
           </article>

           {reconciliation && reconciliation.discrepancies && (
            <article className="mt-6 rounded-xl bg-white p-6 shadow">
              <h3 className="mb-4 text-md font-semibold text-slate-800">
                Stock Reconciliation
              </h3>
              {reconciliation.discrepancies.length === 0 ? (
                <p className="text-sm text-green-600">
                  All stock records are reconciled. Inventory quantities match the sum of
                  movement records across all warehouses.
                </p>
              ) : (
                <div className="space-y-2">
                  <p className="text-sm text-red-600">
                    {reconciliation.discrepancies.length} warehouse(s) have discrepancies between
                    inventory quantity and movement records.
                  </p>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[600px] text-left">
                      <thead className="bg-slate-50 text-sm text-slate-600">
                        <tr>
                          <th className="px-4 py-2">Warehouse</th>
                          <th className="px-4 py-2">Actual Qty</th>
                          <th className="px-4 py-2">Calculated Qty</th>
                          <th className="px-4 py-2">Discrepancy</th>
                          <th className="px-4 py-2">Unit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-sm">
                        {reconciliation.discrepancies.map((d, idx) => (
                          <tr key={idx} className="text-slate-700">
                            <td className="px-4 py-2">{d.warehouseName}</td>
                            <td className="px-4 py-2">{formatNumber(d.actualQuantity)}</td>
                            <td className="px-4 py-2">{formatNumber(d.calculatedQuantity)}</td>
                            <td className={`px-4 py-2 font-medium ${d.discrepancy > 0 ? "text-amber-600" : "text-red-600"}`}>
                              {d.discrepancy > 0 ? "+" : ""}{formatNumber(d.discrepancy)}
                            </td>
                            <td className="px-4 py-2">{d.unit || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </article>
          )}

          {movementsByUnit && Object.keys(movementsByUnit).length > 0 && (
            <article className="mt-6 rounded-xl bg-white p-6 shadow">
              <h3 className="mb-4 text-md font-semibold text-slate-800">
                Stock Movement History
              </h3>
              {Object.entries(movementsByUnit).map(([invId, movements]) => {
                const item = inventory.find((i) => String(i.inventoryId) === String(invId));
                return (
                  <div key={invId} className="mb-4 last:mb-0">
                    <p className="mb-2 text-sm text-slate-600">
                      {item?.warehouseName || "Warehouse"} · {item?.unit || "Unit"}
                    </p>
                    {movements.length === 0 ? (
                      <p className="text-sm text-slate-500">No movements recorded.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[700px] text-left">
                          <thead className="bg-slate-50 text-sm text-slate-600">
                            <tr>
                              <th className="px-4 py-2">Date</th>
                              <th className="px-4 py-2">Type</th>
                              <th className="px-4 py-2">Change</th>
                              <th className="px-4 py-2">After</th>
                              <th className="px-4 py-2">Reason</th>
                              <th className="px-4 py-2">User</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 text-sm">
                            {movements.map((movement) => (
                              <tr key={movement.movementId}>
                                <td className="px-4 py-2 whitespace-nowrap">
                                  {formatDateTime(movement.createdAt)}
                                </td>
                                <td className="px-4 py-2">{movement.movementType}</td>
                                <td className="px-4 py-2 font-medium">
                                  {Number(movement.quantityDelta) > 0 ? "+" : ""}
                                  {formatNumber(movement.quantityDelta)}
                                </td>
                                <td className="px-4 py-2">
                                  {formatNumber(movement.quantityAfter)}
                                </td>
                                <td className="px-4 py-2">{movement.reason || "—"}</td>
                                <td className="px-4 py-2">{movement.createdByName || "—"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}
            </article>
          )}
        </>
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

      {transferOpen && transferItem && (
        <StockTransferModal
          open={transferOpen}
          onClose={() => {
            setTransferOpen(false);
            setTransferItem(null);
          }}
          onSave={(transferData) => handleTransferSave(transferItem.inventoryId, transferData)}
          warehouses={warehouses}
          product={product}
        />
      )}
    </section>
  );
}
