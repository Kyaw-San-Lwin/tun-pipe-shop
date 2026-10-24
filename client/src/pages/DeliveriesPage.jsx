import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { apiRequest } from "../api/client";
import { Button, Modal, StatusBadge, Alert, LoadingState, EmptyState, Input, Select, PageHeader } from "../components";
import useAsyncSubmit from "../hooks/useAsyncSubmit";
import { checkoutIdempotencyKey, clearCheckoutIdempotencyKey } from "../utils/idempotency";

const validStatuses = ["Pending", "In Transit", "Delivered", "Failed"];
const DELIVERY_LINE_PAGE_SIZE = 50;

function DeliveryModal({ sale, onClose, onSave }) {
  const { pending, error, run } = useAsyncSubmit();
  const [formData, setFormData] = useState({
    deliveryAddress: "",
    vehicleType: "",
    deliverBy: "",
    status: "Pending",
    notes: "",
  });
  const [quantities, setQuantities] = useState(() => Object.fromEntries(
    (sale.deliveryLines || []).map((line) => [line.saleItemId, ""]),
  ));
  const [packagingDetails, setPackagingDetails] = useState({});
  const [lineSearch, setLineSearch] = useState("");
  const [linePage, setLinePage] = useState(1);
  const allLines = sale.deliveryLines || [];
  const normalizedLineSearch = lineSearch.trim().toLocaleLowerCase();
  const filteredLines = normalizedLineSearch
    ? allLines.filter((line) => `${line.productName || ""} ${line.unit || ""} ${line.saleItemId}`.toLocaleLowerCase().includes(normalizedLineSearch))
    : allLines;
  const linePageCount = Math.max(1, Math.ceil(filteredLines.length / DELIVERY_LINE_PAGE_SIZE));
  const currentLinePage = Math.min(linePage, linePageCount);
  const visibleLines = filteredLines.slice(
    (currentLinePage - 1) * DELIVERY_LINE_PAGE_SIZE,
    currentLinePage * DELIVERY_LINE_PAGE_SIZE,
  );

  if (!sale) return null;

  function submit(event) {
    event.preventDefault();
    const items = (sale.deliveryLines || []).map((line) => ({
      saleItemId: Number(line.saleItemId),
      quantity: Number(quantities[line.saleItemId] || 0),
      packagingDetails: packagingDetails[line.saleItemId] || "",
    })).filter((item) => item.quantity > 0);
    run(() => onSave({
      saleId: sale.saleId,
      deliveryAddress: formData.deliveryAddress,
      items,
      status: formData.status,
      vehicleType: formData.vehicleType || null,
      deliverBy: formData.deliverBy || null,
      notes: formData.notes || null,
    }));
  }

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      closeDisabled={pending}
      title="Create Delivery"
      size="4xl"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" form="delivery-form" loading={pending}>{pending ? "Creating..." : "Create Delivery"}</Button>
        </>
      }
    >
      <form id="delivery-form" onSubmit={submit} className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        <div className="rounded-lg bg-slate-50 p-4">
          <p className="text-sm">
            <span className="font-medium">Sale #{sale.saleId}</span>
            &nbsp;|&nbsp; Customer: {sale.customerName || "Walk-in"}
            &nbsp;|&nbsp; Total: {Number(sale.totalAmount).toLocaleString("en-MM")} MMK
          </p>
        </div>

        {Number(sale.legacyUnallocatedQuantity || 0) > 0 && (
          <Alert type="warning">
            This order has {sale.legacyUnallocatedQuantity} unallocated legacy delivery quantity. Review its historical paperwork before recording line-level deliveries.
          </Alert>
        )}

        <div className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-800">Delivery quantities by sale line</h3>
              <p className="mt-1 text-sm text-slate-500">{filteredLines.length} of {allLines.length} sale lines · showing up to {DELIVERY_LINE_PAGE_SIZE} at a time</p>
            </div>
            <Input
              aria-label="Search sale lines"
              name="delivery-line-search"
              placeholder="Search products or units"
              value={lineSearch}
              onChange={(event) => { setLineSearch(event.target.value); setLinePage(1); }}
              containerClassName="mb-0 w-full sm:w-72"
            />
          </div>
          <div className="max-h-[42vh] space-y-2 overflow-y-auto pr-1">
          {visibleLines.map((line) => (
            <div key={line.saleItemId} className="grid gap-2 rounded-lg border border-slate-200 p-2 sm:grid-cols-[minmax(0,1fr)_10rem_16rem] sm:items-center">
              <div className="text-sm">
                <p className="font-medium">{line.productName} <span className="text-slate-500">({line.unit})</span></p>
                <p className="text-slate-600">Ordered {line.orderedQuantity} · delivered {line.deliveredQuantity} · reserved {Number(line.reservedQuantity) - Number(line.deliveredQuantity)} · remaining {line.remainingQuantity} {line.unit}</p>
              </div>
              <Input
                label={`Quantity (${line.unit})`}
                type="number"
                min="0"
                max={line.remainingQuantity}
                step="0.001"
                value={quantities[line.saleItemId]}
                disabled={Number(sale.legacyUnallocatedQuantity || 0) > 0 || Number(line.remainingQuantity) <= 0}
                onChange={(event) => setQuantities((current) => ({ ...current, [line.saleItemId]: event.target.value }))}
                containerClassName="mb-0"
              />
              <Input
                label="Packaging (optional)"
                name={`packaging-${line.saleItemId}`}
                placeholder="e.g. 4 bundles of 10; 1 carton"
                maxLength={255}
                value={packagingDetails[line.saleItemId] || ""}
                onChange={(event) => setPackagingDetails((current) => ({ ...current, [line.saleItemId]: event.target.value }))}
                containerClassName="mb-0"
              />
            </div>
          ))}
          </div>
          {allLines.length === 0 && <p className="text-sm text-slate-500">This sale has no delivery lines.</p>}
          {allLines.length > 0 && filteredLines.length === 0 && <p className="text-sm text-slate-500">No sale lines match “{lineSearch}”.</p>}
          {filteredLines.length > DELIVERY_LINE_PAGE_SIZE && (
            <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-3">
              <span className="text-sm text-slate-600">
                Showing {(currentLinePage - 1) * DELIVERY_LINE_PAGE_SIZE + 1}–{Math.min(currentLinePage * DELIVERY_LINE_PAGE_SIZE, filteredLines.length)} of {filteredLines.length}
              </span>
              <div className="flex gap-2">
                <Button type="button" variant="secondary" size="sm" disabled={currentLinePage <= 1} onClick={() => setLinePage((page) => Math.max(1, page - 1))}>Previous</Button>
                <Button type="button" variant="secondary" size="sm" disabled={currentLinePage >= linePageCount} onClick={() => setLinePage((page) => Math.min(linePageCount, page + 1))}>Next</Button>
              </div>
            </div>
          )}
        </div>

        <label className="block text-sm font-medium text-slate-700">
          Delivery address
          <textarea
            value={formData.deliveryAddress}
            onChange={(event) => setFormData({ ...formData, deliveryAddress: event.target.value })}
            className="input mt-1"
            rows="2"
            required
          />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Status"
            value={formData.status}
            onChange={(event) => setFormData({ ...formData, status: event.target.value })}
            options={validStatuses.map((status) => ({ value: status, label: status }))}
            containerClassName="mb-0"
          />
        </div>

        <Input
          label="Vehicle type"
          value={formData.vehicleType}
          onChange={(event) => setFormData({ ...formData, vehicleType: event.target.value })}
          placeholder="e.g. Motorbike, Truck, Van"
          containerClassName="mb-0"
        />

        <Input
          label="Deliver by"
          type="datetime-local"
          value={formData.deliverBy}
          onChange={(event) => setFormData({ ...formData, deliverBy: event.target.value })}
          containerClassName="mb-0"
        />

        <label className="block text-sm font-medium text-slate-700">
          Notes
          <textarea
            value={formData.notes}
            onChange={(event) => setFormData({ ...formData, notes: event.target.value })}
            className="input mt-1"
            rows="2"
            placeholder="Optional notes"
          />
        </label>
      </form>
    </Modal>
  );
}

function SaleSelector({ sales, onSelect, onCancel, loadingSales }) {
  const [search, setSearch] = useState("");

  const filtered = sales.filter((sale) => {
    const term = search.toLowerCase();
    return (
      String(sale.saleId).toLowerCase().includes(term) ||
      (sale.customerName || "").toLowerCase().includes(term)
    );
  });

  return (
    <Modal
      isOpen={true}
      onClose={onCancel}
      title="Select a Sale for Delivery"
      size="3xl"
      actions={<Button variant="secondary" size="sm" onClick={onCancel}>Cancel</Button>}
    >
      {loadingSales ? (
        <LoadingState text="Loading sales..." />
      ) : (
        <>
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by sale # or customer"
            containerClassName="mt-2 mb-0"
          />
          {filtered.length === 0 ? (
            <EmptyState
              title="No matching sales found"
              description={search ? `No results for "${search}". Try a different search term.` : "No completed sales available yet."}
              className="mt-4"
            />
          ) : (
            <table className="mt-4 w-full text-left">
              <thead className="bg-slate-50 text-sm text-slate-600">
                <tr>
                  <th className="px-4 py-2">Customer</th>
                  <th className="px-4 py-2">Sale type</th>
                  <th className="px-4 py-2">Date</th>
                  <th className="px-4 py-2">Total</th>
                  <th className="px-4 py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-700">
                {filtered.map((sale) => (
                  <tr key={sale.saleId}>
                    <td className="px-4 py-2">{sale.customerName || "Walk-in"}</td>
                    <td className="px-4 py-2">{sale.saleType}</td>
                    <td className="px-4 py-2">{new Date(sale.saleDate).toLocaleDateString()}</td>
                    <td className="px-4 py-2">{Number(sale.totalAmount).toLocaleString("en-MM")} MMK</td>
                    <td className="px-4 py-2">
                      <Button variant="primary" size="sm" onClick={() => onSelect(sale)}>
                        Select
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </Modal>
  );
}

export default function DeliveriesPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const deliveryKeyRef = useRef(null);
  const initialSaleHandledRef = useRef(false);
  const [deliveries, setDeliveries] = useState([]);
  const [sales, setSales] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingSales, setLoadingSales] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [showSaleSelector, setShowSaleSelector] = useState(false);
  const [deliverySale, setDeliverySale] = useState(null);
  const hasDeliveryFilters = Boolean(search.trim() || statusFilter);

  async function load() {
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (search) params.set("search", search);
    try {
      const data = await apiRequest(`/deliveries?${params.toString()}`);
      setDeliveries(data.deliveries);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  const handleSelectSale = useCallback(async (sale) => {
    try {
      const [saleData, deliveryData] = await Promise.all([
        apiRequest(`/sales/${sale.saleId}`),
        apiRequest(`/deliveries/sales/${sale.saleId}/lines`),
      ]);
      setDeliverySale({
        ...saleData.sale,
        ...deliveryData,
        deliveryLines: deliveryData.lines || [],
      });
      setShowSaleSelector(false);
    } catch (requestError) {
      setError(requestError.message);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (search) params.set("search", search);
    apiRequest(`/deliveries?${params.toString()}`)
      .then((data) => { if (active) setDeliveries(data.deliveries); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [statusFilter, search]);

  useEffect(() => {
    let active = true;
    apiRequest("/sales?status=Completed")
      .then((data) => {
        if (!active) return;
        setSales(data.sales);
        const targetSaleId = Number(location.state?.selectSaleId);
        if (!targetSaleId || initialSaleHandledRef.current) return;
        initialSaleHandledRef.current = true;
        navigate(location.pathname, { replace: true, state: null });
        const sale = data.sales.find((candidate) => Number(candidate.saleId) === targetSaleId);
        if (sale) {
          handleSelectSale(sale);
        } else {
          setError("That completed sale is not available for delivery.");
        }
      })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoadingSales(false); });
    return () => { active = false; };
  }, [handleSelectSale, location.pathname, location.state, navigate]);

  async function createDelivery(payload) {
    const scope = `delivery-create-${payload.saleId}`;
    const idempotencyKey = checkoutIdempotencyKey(deliveryKeyRef, payload, scope);
    const data = await apiRequest("/deliveries", {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(payload),
    });
    clearCheckoutIdempotencyKey(deliveryKeyRef, scope);
    setMessage(`Delivery #${data.delivery.deliveryId} created for sale #${payload.saleId}.`);
    setDeliverySale(null);
    await load();
  }

  function closeDeliveryModal() {
    if (deliverySale) clearCheckoutIdempotencyKey(deliveryKeyRef, `delivery-create-${deliverySale.saleId}`);
    setDeliverySale(null);
  }

  async function updateStatus(deliveryId, newStatus) {
    try {
      await apiRequest(`/deliveries/${deliveryId}/status`, { method: "PATCH", body: JSON.stringify({ status: newStatus }) });
      setMessage("Delivery status updated.");
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return (
    <section>
      <PageHeader
        title="Deliveries"
        description="Track deliveries and update delivery status."
      >
        <Button type="button" variant="primary" onClick={() => setShowSaleSelector(true)}>
          + New Delivery
        </Button>
      </PageHeader>

      {message && <Alert type="success" dismissible onDismiss={() => setMessage("")} className="mt-4">{message}</Alert>}
      {error && <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">{error}</Alert>}

      <div className="mt-6 grid gap-3 rounded-xl bg-white p-4 shadow md:grid-cols-4">
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search customer"
          containerClassName="mb-0"
        />
        <Select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          options={validStatuses.map((status) => ({ value: status, label: status }))}
          placeholder="All statuses"
          containerClassName="mb-0"
        />
        <Button variant="secondary" size="sm" onClick={load} className="h-11 self-end">Refresh</Button>
        <div className="text-sm text-slate-500 self-center">{sales.length} completed sales available</div>
      </div>

      <div className="mt-6 overflow-x-auto rounded-xl bg-white shadow">
        {loading && <LoadingState text="Loading deliveries..." />}
        {!loading && deliveries.length === 0 && (
          <EmptyState
            title={hasDeliveryFilters ? "No matching deliveries" : "No deliveries recorded yet"}
            description={hasDeliveryFilters
              ? "Try a different customer search or status, or clear the filters to see all deliveries."
              : "Completed sales do not appear here until a delivery is created. Select + New Delivery to record the first shipment."}
          >
            {hasDeliveryFilters && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="mt-4"
                onClick={() => { setSearch(""); setStatusFilter(""); }}
              >
                Clear filters
              </Button>
            )}
          </EmptyState>
        )}
        {!loading && deliveries.length > 0 && (
          <table className="w-full min-w-[900px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr>
                <th className="px-6 py-4">Customer</th>
                <th className="px-6 py-4">Address</th>
                <th className="px-6 py-4">Date</th>
                <th className="px-6 py-4">Products and quantities</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-700">
              {deliveries.map((delivery) => (
                <tr key={delivery.deliveryId}>
                  <td className="px-6 py-4 font-medium">{delivery.customerName || "Walk-in"}</td>
                  <td className="px-6 py-4">{delivery.deliveryAddress}</td>
                  <td className="px-6 py-4">{new Date(delivery.deliveryDate).toLocaleDateString()}</td>
                  <td className="px-6 py-4">
                    {delivery.legacyUnallocated ? (
                      <span className="text-amber-700">Unallocated legacy quantity: {delivery.deliveredQuantity} (unit and product unknown)</span>
                    ) : delivery.lineItems.map((item) => (
                      <div key={item.deliveryItemId}>
                        {item.productName}: {item.quantity} {item.unit}
                        {item.packagingDetails && <span className="text-slate-500"> · {item.packagingDetails}</span>}
                      </div>
                    ))}
                  </td>
                  <td className="px-6 py-4"><StatusBadge status={delivery.status} /></td>
                  <td className="px-6 py-4">
                    {delivery.status !== "Delivered" && delivery.status !== "Failed" && (
                      <select
                        value=""
                        onChange={(event) => {
                          if (event.target.value) {
                            updateStatus(delivery.deliveryId, event.target.value);
                            event.target.value = "";
                          }
                        }}
                        className="rounded-lg border border-slate-300 px-2 py-1 text-sm"
                      >
                        <option value="">Update status</option>
                        {validStatuses.filter((s) => s !== delivery.status).map((status) => (
                          <option key={status} value={status}>{status}</option>
                        ))}
                      </select>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showSaleSelector && (
        <SaleSelector
          sales={sales}
          onSelect={handleSelectSale}
          onCancel={() => setShowSaleSelector(false)}
          loadingSales={loadingSales}
        />
      )}

      {deliverySale && (
        <DeliveryModal
          sale={deliverySale}
          onClose={closeDeliveryModal}
          onSave={createDelivery}
        />
      )}
    </section>
  );
}
