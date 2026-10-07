import { useEffect, useState } from "react";
import { apiRequest } from "../api/client";
import { Button, Modal, StatusBadge, Alert, LoadingState, EmptyState, Input, Select, PageHeader } from "../components";

const validStatuses = ["Pending", "Issued", "Returned", "Cancelled"];

function IssueModal({ onClose, onSave, products, customers, unitsByProduct, loadUnits }) {
  const [customerId, setCustomerId] = useState("");
  const [items, setItems] = useState([{ productId: "", issuedQuantity: "", productUnitId: "", returnedQuantity: "", reason: "" }]);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");

  function updateItem(index, field, value) {
    setItems((current) =>
      current.map((item, i) => (i === index ? { ...item, [field]: value } : item)),
    );
  }

  function addItem() {
    setItems((current) => [...current, { productId: "", issuedQuantity: "", productUnitId: "", returnedQuantity: "", reason: "" }]);
  }

  function removeItem(index) {
    if (items.length === 1) return;
    setItems((current) => current.filter((_, i) => i !== index));
  }

  function submit(event) {
    event.preventDefault();
    const incomplete = items.some((item) => !item.productId || !(Number(item.issuedQuantity) >= 0) || !item.productUnitId);
    if (incomplete) {
      setError("Complete every product line with a product, quantity, and unit.");
      return;
    }
    if (!customerId) {
      setError("A customer is required.");
      return;
    }
    setError("");
      onSave({
       customerId: Number(customerId),
       items: items.map((item) => ({
         productId: Number(item.productId),
         issuedQuantity: Number(item.issuedQuantity),
         productUnitId: item.productUnitId,
         returnedQuantity: Number(item.returnedQuantity) || 0,
       })),
      notes: notes.trim() || null,
    });
  }

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="Issue Materials to Customer"
      size="4xl"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" form="issue-form">Create Issue</Button>
        </>
      }
    >
      <form id="issue-form" onSubmit={submit}>
         {error && <Alert type="error" className="mb-4">{error}</Alert>}

        <Select
          label="Customer"
          value={customerId}
          onChange={(event) => setCustomerId(event.target.value)}
          options={customers.map((customer) => ({ value: customer.customerId, label: customer.customerName }))}
          placeholder="Select a customer"
          required
          containerClassName="mb-0"
        />

        <div className="mt-4 overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[700px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Unit</th>
                <th className="px-4 py-3">Issued Qty</th>
                <th className="px-4 py-3">Returned Qty</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, index) => {
                const productUnits = item.productId ? (unitsByProduct[Number(item.productId)] || []).filter((u) => u.isSalesUnit) : [];
                return (
                  <tr key={index}>
                    <td className="px-4 py-2">
                      <select
                        value={item.productId}
                        onChange={(event) => {
                          const productId = event.target.value;
                          updateItem(index, "productId", productId);
                          if (productId && !unitsByProduct[Number(productId)]) {
                            loadUnits(Number(productId));
                          }
                        }}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2"
                        required
                      >
                        <option value="">Select product</option>
                        {products.map((product) => (
                          <option key={product.productId} value={product.productId}>{product.productName}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-2">
                       <select
                         value={item.productUnitId}
                         onChange={(event) => updateItem(index, "productUnitId", event.target.value)}
                         className="w-32 rounded-lg border border-slate-300 px-3 py-2"
                         required
                         disabled={!item.productId}
                       >
                         <option value="">Unit</option>
                         {productUnits.map((unit) => (
                           <option key={unit.productUnitId} value={unit.productUnitId}>{unit.unitName}</option>
                         ))}
                       </select>
                    </td>
                    <td className="px-4 py-2">
                      <input
                        type="number"
                        min="0"
                        step="0.001"
                        value={item.issuedQuantity}
                        onChange={(event) => updateItem(index, "issuedQuantity", event.target.value)}
                        className="w-24 rounded-lg border border-slate-300 px-3 py-2"
                        required
                      />
                    </td>
                    <td className="px-4 py-2">
                      <input
                        type="number"
                        min="0"
                        step="0.001"
                        value={item.returnedQuantity || ""}
                        onChange={(event) => updateItem(index, "returnedQuantity", event.target.value)}
                        className="w-24 rounded-lg border border-slate-300 px-3 py-2"
                      />
                    </td>
                    <td className="px-4 py-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => removeItem(index)}
                        aria-label="Remove line"
                        className="text-red-600"
                      >
                        ×
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <Button type="button" variant="secondary" onClick={addItem} className="mt-2">
          + Add product line
        </Button>

        <label className="mt-4 block text-sm font-medium text-slate-700">
          Notes
          <textarea value={notes} onChange={(event) => setNotes(event.target.value)} className="input mt-1" rows="2" placeholder="Optional notes" />
        </label>
      </form>
    </Modal>
  );
}

export default function MaterialIssuesPage() {
  const [issues, setIssues] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [products, setProducts] = useState([]);
  const [unitsByProduct, setUnitsByProduct] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [modalOpen, setModalOpen] = useState(false);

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
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function load() {
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (search) params.set("search", search);
    try {
      const data = await apiRequest(`/material-issues?${params.toString()}`);
      setIssues(data.issues);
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
    apiRequest(`/material-issues?${params.toString()}`)
      .then((data) => { if (active) setIssues(data.issues); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [statusFilter, search]);

  async function loadUnits(productId) {
    if (unitsByProduct[productId]) return;
    try {
      const data = await apiRequest(`/products/${productId}/units?status=Active`);
      setUnitsByProduct((prev) => ({ ...prev, [productId]: data.units }));
    } catch (requestError) {
      setError(requestError.message);
    }
  }
  const loadUnitsCallback = (productId) => loadUnits(productId);

  async function createIssue(payload) {
    try {
      const data = await apiRequest("/material-issues", { method: "POST", body: JSON.stringify(payload) });
      setMessage(`Material issue #${data.issue.issueId} created.`);
      setModalOpen(false);
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return (
    <section>
      <PageHeader
        title="Material Issues"
        description="Issue temporary materials to customers for installation or maintenance."
      >
        <Button type="button" variant="primary" onClick={() => setModalOpen(true)}>
          + Issue Materials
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
        <div className="text-sm text-slate-500 self-center">{issues.filter((i) => i.status === "Returned" || i.balance > 0).length} open issues</div>
      </div>

      <div className="mt-6 overflow-x-auto rounded-xl bg-white shadow">
        {loading && <LoadingState text="Loading issues..." />}
        {!loading && issues.length === 0 && <EmptyState title="No material issues found" description="No material issues have been recorded yet." />}
        {!loading && issues.length > 0 && (
          <table className="w-full min-w-[800px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr>
                <th className="px-6 py-4">Customer</th>
                <th className="px-6 py-4">Date</th>
                <th className="px-6 py-4">Balance</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Created by</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-700">
              {issues.map((issue) => (
                <tr key={issue.issueId}>
                  <td className="px-6 py-4 font-medium">{issue.customerName}</td>
                  <td className="px-6 py-4">{new Date(issue.issueDate).toLocaleDateString()}</td>
                  <td className="px-6 py-4">{issue.balance}</td>
                  <td className="px-6 py-4"><StatusBadge status={issue.status} /></td>
                  <td className="px-6 py-4">{issue.createdByName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {modalOpen && (
        <IssueModal
          onClose={() => setModalOpen(false)}
          onSave={createIssue}
          products={products}
          customers={customers}
          unitsByProduct={unitsByProduct}
          loadUnits={loadUnitsCallback}
        />
      )}
    </section>
  );
}
