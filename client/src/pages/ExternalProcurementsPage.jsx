import { useEffect, useState } from "react";
import { apiRequest } from "../api/client";
import { Button, Modal, StatusBadge, Alert, LoadingState, EmptyState, Input, Select, PageHeader } from "../components";

const validProcurementTypes = ["Customer Order", "Stock Replenishment"];
const validStatuses = ["Requested", "Approved", "Rejected", "Fulfilled", "Cancelled"];
const procurementStatusTransitions = {
  Requested: ["Approved", "Rejected", "Cancelled"],
  Approved: ["Fulfilled", "Cancelled"],
  Rejected: [],
  Fulfilled: [],
  Cancelled: [],
};

function ProcurementModal({ onClose, onSave, customers, products }) {
  const [formData, setFormData] = useState({
    procurementType: "Customer Order",
    customerId: "",
    productId: "",
    quantity: "",
    externalSource: "",
    purchaseCost: "",
    sellingPrice: "",
    notes: "",
  });

  function submit(event) {
    event.preventDefault();
    onSave({
      procurementType: formData.procurementType,
      customerId: formData.customerId || null,
      productId: formData.productId || null,
      quantity: Number(formData.quantity),
      externalSource: formData.externalSource || null,
      purchaseCost: formData.purchaseCost ? Number(formData.purchaseCost) : null,
      sellingPrice: formData.sellingPrice ? Number(formData.sellingPrice) : null,
      notes: formData.notes || null,
    });
  }

  const requiresCustomer = formData.procurementType === "Customer Order";
  const requiresProduct = formData.procurementType === "Customer Order";

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="New External Procurement"
      size="md"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" form="procurement-form">Submit Request</Button>
        </>
      }
    >
      <form id="procurement-form" onSubmit={submit} className="space-y-4">
        <Select
          label="Procurement type"
          value={formData.procurementType}
          onChange={(event) => setFormData({ ...formData, procurementType: event.target.value, customerId: "", productId: "" })}
          options={validProcurementTypes.map((type) => ({ value: type, label: type }))}
          required
          containerClassName="mb-0"
        />

        {requiresCustomer && (
          <Select
            label="Customer"
            value={formData.customerId}
            onChange={(event) => setFormData({ ...formData, customerId: event.target.value })}
            options={customers.map((customer) => ({ value: customer.customerId, label: customer.customerName }))}
            placeholder="Select a customer"
            required
            containerClassName="mb-0"
          />
        )}

        <Select
          label="Product"
          value={formData.productId}
          onChange={(event) => setFormData({ ...formData, productId: event.target.value })}
          options={products.map((product) => ({ value: product.productId, label: product.productName }))}
          placeholder={requiresProduct ? "Select a product" : "Optional product"}
          required={requiresProduct}
          containerClassName="mb-0"
        />

        <Input
          label="Quantity"
          type="number"
          min="0.001"
          step="0.001"
          value={formData.quantity}
          onChange={(event) => setFormData({ ...formData, quantity: event.target.value })}
          required
          containerClassName="mb-0"
        />

        <Input
          label="External source"
          value={formData.externalSource}
          onChange={(event) => setFormData({ ...formData, externalSource: event.target.value })}
          placeholder="Supplier name or source"
          containerClassName="mb-0"
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Purchase cost (MMK)"
            type="number"
            min="0"
            step="0.01"
            value={formData.purchaseCost}
            onChange={(event) => setFormData({ ...formData, purchaseCost: event.target.value })}
            containerClassName="mb-0"
          />
          <Input
            label="Selling price (MMK)"
            type="number"
            min="0"
            step="0.01"
            value={formData.sellingPrice}
            onChange={(event) => setFormData({ ...formData, sellingPrice: event.target.value })}
            containerClassName="mb-0"
          />
        </div>

        <label className="block text-sm font-medium text-slate-700">
          Notes
          <textarea value={formData.notes} onChange={(event) => setFormData({ ...formData, notes: event.target.value })} className="input mt-1" rows="2" placeholder="Optional notes" />
        </label>
      </form>
    </Modal>
  );
}

export default function ExternalProcurementsPage() {
  const [procurements, setProcurements] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [statusDrafts, setStatusDrafts] = useState({});
  const [updatingStatusId, setUpdatingStatusId] = useState(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest("/customers?status=Active"),
      apiRequest("/products?status=Active"),
    ])
      .then(([customerData, productData]) => {
        if (!active) return;
        setCustomers(customerData.customers);
        setProducts(productData.products);
      })
      .catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, []);

  async function load() {
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (typeFilter) params.set("procurementType", typeFilter);
    if (search) params.set("search", search);
    try {
      const data = await apiRequest(`/external-procurements?${params.toString()}`);
      setProcurements(data.procurements);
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
    if (typeFilter) params.set("procurementType", typeFilter);
    if (search) params.set("search", search);
    apiRequest(`/external-procurements?${params.toString()}`)
      .then((data) => { if (active) setProcurements(data.procurements); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [statusFilter, typeFilter, search]);

  async function createProcurement(payload) {
    try {
      const data = await apiRequest("/external-procurements", { method: "POST", body: JSON.stringify(payload) });
      setMessage(`External procurement #${data.procurementId} submitted.`);
      setModalOpen(false);
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function updateStatus(procurement, status) {
    setUpdatingStatusId(procurement.procurementId);
    setError("");
    try {
      await apiRequest(`/external-procurements/${procurement.procurementId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      setProcurements((current) => current.map((item) => (
        item.procurementId === procurement.procurementId ? { ...item, status } : item
      )));
      setStatusDrafts((current) => {
        const next = { ...current };
        delete next[procurement.procurementId];
        return next;
      });
      setMessage(`Procurement #${procurement.procurementId} status updated to ${status}.`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setUpdatingStatusId(null);
    }
  }

  return (
    <section>
      <PageHeader
        title="External Procurement"
        description="Request external procurement: customer orders or stock replenishment."
      >
        <Button type="button" variant="primary" onClick={() => setModalOpen(true)}>
          + New Request
        </Button>
      </PageHeader>

      {message && <Alert type="success" dismissible onDismiss={() => setMessage("")} className="mt-4">{message}</Alert>}
      {error && <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">{error}</Alert>}

      <div className="mt-6 grid gap-3 rounded-xl bg-white p-4 shadow md:grid-cols-5">
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search customer or product"
          containerClassName="mb-0"
        />
        <Select
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value)}
          options={validProcurementTypes.map((type) => ({ value: type, label: type }))}
          placeholder="All types"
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
        <div className="text-sm text-slate-500 self-center">
          {procurements.filter((p) => p.status === "Requested" || p.status === "Approved").length} pending/approved
        </div>
      </div>

      <div className="mt-6 overflow-x-auto rounded-xl bg-white shadow">
        {loading && <LoadingState text="Loading procurements..." />}
        {!loading && procurements.length === 0 && <EmptyState title="No procurements found" description="No procurement requests have been made yet." />}
        {!loading && procurements.length > 0 && (
          <table className="w-full min-w-[900px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr>
                <th className="px-6 py-4">Type</th>
                <th className="px-6 py-4">Customer</th>
                <th className="px-6 py-4">Product</th>
                <th className="px-6 py-4">Qty</th>
                <th className="px-6 py-4">Source</th>
                <th className="px-6 py-4">Cost</th>
                <th className="px-6 py-4">Price</th>
                <th className="px-6 py-4">Date</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Update status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-700">
              {procurements.map((procurement) => (
                <tr key={procurement.procurementId}>
                  <td className="px-6 py-4">{procurement.procurementType}</td>
                  <td className="px-6 py-4">{procurement.customerName || "-"}</td>
                  <td className="px-6 py-4">{procurement.productName || "-"}</td>
                  <td className="px-6 py-4">{procurement.quantity}</td>
                  <td className="px-6 py-4">{procurement.externalSource || "-"}</td>
                  <td className="px-6 py-4">{procurement.purchaseCost ? `${Number(procurement.purchaseCost).toLocaleString("en-MM")} MMK` : "-"}</td>
                  <td className="px-6 py-4">{procurement.sellingPrice ? `${Number(procurement.sellingPrice).toLocaleString("en-MM")} MMK` : "-"}</td>
                  <td className="px-6 py-4">{new Date(procurement.requestDate).toLocaleDateString()}</td>
                  <td className="px-6 py-4"><StatusBadge status={procurement.status} /></td>
                  <td className="px-6 py-4">
                    {procurementStatusTransitions[procurement.status]?.length ? (
                      <div className="flex min-w-64 items-end gap-2">
                        <Select
                          aria-label={`New status for procurement ${procurement.procurementId}`}
                          value={statusDrafts[procurement.procurementId] || ""}
                          onChange={(event) => setStatusDrafts((current) => ({ ...current, [procurement.procurementId]: event.target.value }))}
                          options={procurementStatusTransitions[procurement.status].map((status) => ({ value: status, label: status }))}
                          placeholder="Choose status"
                          containerClassName="mb-0 min-w-40 flex-1"
                          disabled={updatingStatusId === procurement.procurementId}
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={!statusDrafts[procurement.procurementId] || updatingStatusId === procurement.procurementId}
                          loading={updatingStatusId === procurement.procurementId}
                          onClick={() => updateStatus(procurement, statusDrafts[procurement.procurementId])}
                        >
                          Update
                        </Button>
                      </div>
                    ) : <span className="text-sm text-slate-500">Final status</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {modalOpen && (
        <ProcurementModal
          onClose={() => setModalOpen(false)}
          onSave={createProcurement}
          customers={customers}
          products={products}
        />
      )}
    </section>
  );
}
