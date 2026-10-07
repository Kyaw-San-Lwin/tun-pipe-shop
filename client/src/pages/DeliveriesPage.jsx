import { useEffect, useState } from "react";
import { apiRequest } from "../api/client";
import { Button, Modal, StatusBadge, Alert, LoadingState, EmptyState, Input, Select, PageHeader } from "../components";

const validStatuses = ["Pending", "In Transit", "Delivered", "Failed"];

function DeliveryModal({ sale, onClose, onSave }) {
  const [formData, setFormData] = useState({
    deliveryAddress: "",
    deliveredQuantity: "",
    vehicleType: "",
    deliverBy: "",
    status: "Pending",
    notes: "",
  });

  if (!sale) return null;

  const saleTotalQuantity = sale.items?.reduce((sum, item) => sum + Number(item.quantity), 0) || 0;

  function submit(event) {
    event.preventDefault();
    onSave({
      saleId: sale.saleId,
      deliveryAddress: formData.deliveryAddress,
      deliveredQuantity: Number(formData.deliveredQuantity) || 0,
      status: formData.status,
      vehicleType: formData.vehicleType || null,
      deliverBy: formData.deliverBy || null,
      notes: formData.notes || null,
    });
  }

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="Create Delivery"
      size="md"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" form="delivery-form">Create Delivery</Button>
        </>
      }
    >
      <form id="delivery-form" onSubmit={submit} className="space-y-4">
        <div className="rounded-lg bg-slate-50 p-4">
          <p className="text-sm">
            <span className="font-medium">Sale #{sale.saleId}</span>
            &nbsp;|&nbsp; Customer: {sale.customerName || "Walk-in"}
            &nbsp;|&nbsp; Total: {Number(sale.totalAmount).toLocaleString("en-MM")} MMK
          </p>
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
          <Input
            label="Delivered quantity"
            type="number"
            min="0"
            step="0.001"
            max={saleTotalQuantity}
            value={formData.deliveredQuantity}
            onChange={(event) => setFormData({ ...formData, deliveredQuantity: event.target.value })}
            required
            containerClassName="mb-0"
          />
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
          value={formData.deliverBy}
          onChange={(event) => setFormData({ ...formData, deliverBy: event.target.value })}
          placeholder="Delivery person or company"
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
                  <th className="px-4 py-2">Date</th>
                  <th className="px-4 py-2">Total</th>
                  <th className="px-4 py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-700">
                {filtered.map((sale) => (
                  <tr key={sale.saleId}>
                    <td className="px-4 py-2">{sale.customerName || "Walk-in"}</td>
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
      .then((data) => { if (active) setSales(data.sales); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoadingSales(false); });
    return () => { active = false; };
  }, []);

  async function handleSelectSale(sale) {
    try {
      const data = await apiRequest(`/sales/${sale.saleId}`);
      setDeliverySale(data.sale);
      setShowSaleSelector(false);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function createDelivery(payload) {
    try {
      const data = await apiRequest("/deliveries", { method: "POST", body: JSON.stringify(payload) });
      setMessage(`Delivery #${data.delivery.deliveryId} created for sale #${payload.saleId}.`);
      setDeliverySale(null);
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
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
        <Button variant="secondary" size="sm" onClick={load} className="h-fit self-end">Refresh</Button>
        <div className="text-sm text-slate-500 self-center">{sales.length} completed sales available</div>
      </div>

      <div className="mt-6 overflow-x-auto rounded-xl bg-white shadow">
        {loading && <LoadingState text="Loading deliveries..." />}
        {!loading && deliveries.length === 0 && <EmptyState title="No deliveries found" description="No deliveries have been recorded yet." />}
        {!loading && deliveries.length > 0 && (
          <table className="w-full min-w-[900px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr>
                <th className="px-6 py-4">Customer</th>
                <th className="px-6 py-4">Address</th>
                <th className="px-6 py-4">Date</th>
                <th className="px-6 py-4">Qty</th>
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
                  <td className="px-6 py-4">{delivery.deliveredQuantity}</td>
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
          onClose={() => setDeliverySale(null)}
          onSave={createDelivery}
        />
      )}
    </section>
  );
}
