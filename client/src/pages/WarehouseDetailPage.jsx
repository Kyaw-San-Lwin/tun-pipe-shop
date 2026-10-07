import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { apiRequest } from "../api/client";
import { formatNumber } from "../utils/salesHelpers";
import { Alert, Button, EmptyState, LoadingState, PageHeader, StatusBadge, Table } from "../components";

export default function WarehouseDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [warehouse, setWarehouse] = useState(null);
  const [inventory, setInventory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError("");

    apiRequest(`/warehouses/${id}/inventory`)
      .then((data) => {
        if (!active) return;
        setWarehouse(data.warehouse || null);
        setInventory(data.inventory || []);
        setLoading(false);
      })
      .catch((requestError) => {
        if (active) {
          setError(requestError.message);
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [id]);

  const stockSummary = useMemo(() => {
    if (!inventory.length) return { totalItems: 0, totalQuantity: 0 };
    const totalQuantity = inventory.reduce(
      (sum, item) => sum + parseInt(item.quantity || 0, 10),
      0,
    );
    return {
      totalItems: inventory.length,
      totalQuantity,
    };
  }, [inventory]);

  const inventoryColumns = useMemo(
    () => [
      {
        key: "productName",
        header: "Product",
        render: (value, row) => (
          <button
            type="button"
            onClick={() => navigate(`/products/${row.productId}`)}
            className="font-medium text-blue-600 hover:text-blue-800 hover:underline"
          >
            {value}
          </button>
        ),
      },
      {
        key: "unit",
        header: "Unit",
        render: (value) => value,
      },
      {
        key: "quantity",
        header: "Stock",
        render: (value, row) => (
          <span className="font-semibold text-slate-800">
            {formatNumber(value)} {row.unit}
          </span>
        ),
      },
      {
        key: "reorderLevel",
        header: "Reorder Level",
        render: (value, row) => {
          if (!value || Number(value) === 0) {
            return <span className="text-slate-400">Not configured</span>;
          }
          return (
            <span className="font-medium text-slate-800">
              {formatNumber(value)} {row.unit}
            </span>
          );
        },
      },
      {
        key: "stockStatus",
        header: "Status",
        render: (value) => <StatusBadge status={value} type="availability" />,
      },
    ],
    [navigate],
  );

  if (loading) {
    return (
      <section>
        <LoadingState text="Loading warehouse..." className="mt-6" />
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

  if (!warehouse) {
    return (
      <section>
        <PageHeader title="Warehouse not found" description="The requested warehouse does not exist." />
        <div className="mt-6">
          <Button variant="secondary" size="sm" onClick={() => navigate("/warehouses")}>
            Back to Warehouses
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section>
      <PageHeader
        title={warehouse.warehouseName}
        description={warehouse.location || "No location set"}
      >
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => navigate("/warehouses")}>
            Back to Warehouses
          </Button>
          <Button variant="outline" size="sm" onClick={() => navigate(`/warehouses/${id}/inventory`)}>
            View Inventory
          </Button>
        </div>
      </PageHeader>

      <div className="mt-6 grid gap-6 rounded-xl bg-white p-6 shadow sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-sm text-slate-500">Type</dt>
          <dd className="mt-1 font-medium text-slate-800">{warehouse.warehouseType}</dd>
        </div>
        <div>
          <dt className="text-sm text-slate-500">Status</dt>
          <dd className="mt-1">
            <StatusBadge status={warehouse.status} />
          </dd>
        </div>
        <div>
          <dt className="text-sm text-slate-500">Stock records</dt>
          <dd className="mt-1 font-medium text-slate-800">{stockSummary.totalItems}</dd>
        </div>
        <div>
          <dt className="text-sm text-slate-500">Total quantity</dt>
          <dd className="mt-1 font-medium text-slate-800">
            {formatNumber(stockSummary.totalQuantity)}
          </dd>
        </div>
      </div>

      {warehouse.description && (
        <div className="mt-6 rounded-xl bg-white p-6 shadow">
          <h3 className="text-lg font-semibold text-slate-800">Description</h3>
          <p className="mt-2 text-slate-600">{warehouse.description}</p>
        </div>
      )}

      <div className="mt-6 rounded-xl bg-white p-6 shadow">
        <h3 className="text-lg font-semibold text-slate-800">Stock summary</h3>
        <p className="mt-2 text-sm text-slate-500">
          {stockSummary.totalItems} product{stockSummary.totalItems !== 1 ? "s" : ""} with stock records in this warehouse.
        </p>
      </div>

      {inventory.length === 0 && (
        <EmptyState
          title="No stock records"
          description="This warehouse has no inventory records."
          className="mt-6"
        >
          <Button variant="secondary" size="sm" onClick={() => navigate("/inventory")}>
            Browse All Inventory
          </Button>
        </EmptyState>
      )}

      {inventory.length > 0 && (
        <div className="mt-6 rounded-xl bg-white p-6 shadow">
          <Table
            columns={inventoryColumns}
            data={inventory}
            rowKey="inventoryId"
            striped
            emptyMessage="No stock records"
          />
        </div>
      )}
    </section>
  );
}
