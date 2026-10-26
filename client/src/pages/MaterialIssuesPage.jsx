import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../api/client";
import { Button, Modal, StatusBadge, Alert, LoadingState, EmptyState, Input, Select, PageHeader } from "../components";

const validStatuses = ["Pending", "Issued", "Partially Returned", "Returned"];

function IssueModal({ onClose, onSave, products, customers, warehouses, unitsByProduct, loadUnits }) {
  const [customerId, setCustomerId] = useState("");
  const [items, setItems] = useState([{ productId: "", issuedQuantity: "", productUnitId: "", warehouseId: "" }]);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [prices, setPrices] = useState({});
  const [idempotencyKey, setIdempotencyKey] = useState(() => globalThis.crypto?.randomUUID?.() || ("issue-" + Date.now() + "-" + Math.random().toString(36).slice(2)));

  function regenerateKey() {
    setIdempotencyKey(globalThis.crypto?.randomUUID?.() || ("issue-" + Date.now() + "-" + Math.random().toString(36).slice(2)));
  }

  function updateItem(index, field, value) {
    setItems((current) =>
      current.map((item, i) => (i === index ? { ...item, [field]: value } : item)),
    );
  }

  function addItem() {
    setItems((current) => [...current, { productId: "", issuedQuantity: "", productUnitId: "", warehouseId: "" }]);
  }

  function removeItem(index) {
    if (items.length === 1) return;
    setItems((current) => current.filter((_, i) => i !== index));
    setPrices((current) => { const next = { ...current }; delete next[index]; return next; });
  }

  async function fetchPrice(index) {
    const item = items[index];
    if (!item.productId || !item.productUnitId || !customerId) return;
    try {
      const data = await apiRequest(`/material-issues/price-preview?productId=${item.productId}&productUnitId=${item.productUnitId}&customerId=${customerId}`);
      setPrices((current) => ({ ...current, [index]: data.unitPrice }));
    } catch {
      setPrices((current) => ({ ...current, [index]: null }));
    }
  }

  function submit(event) {
    event.preventDefault();
    const incomplete = items.some((item) => !item.productId || !(Number(item.issuedQuantity) > 0) || !Number.isInteger(Number(item.issuedQuantity)) || !item.productUnitId || !item.warehouseId);
    if (incomplete) {
      setError("Complete every product line with a product, positive whole quantity, unit, and source warehouse.");
      return;
    }
    if (!customerId) {
      setError("A customer is required.");
      return;
    }
    setError("");
    setSubmitting(true);
    onSave({
      customerId: Number(customerId),
      idempotencyKey,
      items: items.map((item) => ({
        productId: Number(item.productId),
        issuedQuantity: Number(item.issuedQuantity),
        productUnitId: item.productUnitId,
        warehouseId: Number(item.warehouseId),
      })),
    })
      .catch((submitError) => {
        regenerateKey();
        setError(submitError.message || "Failed to create issue.");
      })
      .finally(() => setSubmitting(false));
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
          <Button type="submit" variant="primary" size="sm" form="issue-form" disabled={submitting}>Create Issue</Button>
        </>
      }
    >
      <form id="issue-form" onSubmit={submit}>
         {error && <Alert type="error" className="mb-4">{error}</Alert>}

        <Select
          label="Customer"
          value={customerId}
          onChange={(event) => {
            setCustomerId(event.target.value);
            items.forEach((_, index) => fetchPrice(index));
          }}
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
                <th className="px-4 py-3">Unit price</th>
                <th className="px-4 py-3">Line total</th>
                <th className="px-4 py-3">Source warehouse</th>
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
                          fetchPrice(index);
                        }}
                        className="select !mt-0 h-11"
                        required
                        aria-label={`Product for issue line ${index + 1}`}
                      >
                        <option value="">Select product</option>
                        {products.map((product) => (
                          <option key={product.productId} value={product.productId}>{product.productName}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-2">
                      <select value={item.productUnitId} onChange={(event) => {
                          updateItem(index, "productUnitId", event.target.value);
                          fetchPrice(index);
                        }}
                          className="select !mt-0 h-11 w-32"
                          required
                          disabled={!item.productId}
                          aria-label={`Unit for issue line ${index + 1}`}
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
                        min="1"
                        step="1"
                        value={item.issuedQuantity}
                        onChange={(event) => updateItem(index, "issuedQuantity", event.target.value)}
                        className="input !mt-0 h-11 w-24"
                        required
                        aria-label={`Issued quantity for issue line ${index + 1}`}
                      />
                    </td>
                    <td className="px-4 py-2 text-right">
                      {prices[index] == null ? "—" : Number(prices[index]).toLocaleString("en-MM", { style: "currency", currency: "MMK" })}
                    </td>
                    <td className="px-4 py-2 text-right">
                      {prices[index] != null && item.issuedQuantity
                        ? Number(prices[index]) * Number(item.issuedQuantity)
                        : "—"}
                    </td>
                    <td className="px-4 py-2">
                      <select value={item.warehouseId} onChange={(event) => updateItem(index, "warehouseId", event.target.value)} className="select !mt-0 h-11" required aria-label={`Source warehouse for issue line ${index + 1}`}>
                        <option value="">Select warehouse</option>
                        {warehouses.map((warehouse) => <option key={warehouse.warehouseId} value={warehouse.warehouseId}>{warehouse.warehouseName}</option>)}
                      </select>
                    </td>
                    <td className="px-4 py-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => removeItem(index)}
                        aria-label="Remove line"
                        className="h-11 w-11 text-red-600"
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

        <div className="mt-4 flex justify-end">
          <span className="text-sm font-medium text-slate-700">
            Issue total: {items.reduce((sum, item, index) => {
              const price = prices[index];
              if (price != null && item.issuedQuantity) {
                return sum + Number(price) * Number(item.issuedQuantity);
              }
              return sum;
            }, 0).toLocaleString("en-MM", { style: "currency", currency: "MMK" })}
          </span>
        </div>
      </form>
    </Modal>
  );
}

function IssueDetailsModal({ issue, warehouses, busy, onClose, onConfirm, onCancel, onEditCustomer, onQuantityChange, onPayment, editingIssueId, editCustomerId, customers, setEditCustomerId, setEditingIssueId }) {
  const [quantities, setQuantities] = useState({});
  const [payment, setPayment] = useState({ amount: "", paymentMethod: "Cash", referenceNo: "" });
  const [targets, setTargets] = useState({});
  const [error, setError] = useState("");

  function submitQuantity(item, operation) {
    const quantity = Number(quantities[item.itemId]);
    const warehouseId = Number(targets[item.itemId] || item.warehouseId);
    if (!Number.isInteger(quantity) || quantity <= 0 || !warehouseId) {
      setError("Enter a positive whole quantity and select a warehouse.");
      return;
    }
    setError("");
    onQuantityChange(item, operation, quantity, warehouseId);
  }

  function printVoucher() {
    const printWindow = window.open("", "_blank");
    const lineItems = issue.items.map((item) => `<tr><td>${item.productName}</td><td>${item.unit}</td><td>${item.warehouseName || "-"}</td><td>${item.issuedQuantity}</td><td>${item.returnedQuantity}</td><td>${item.balanceQuantity}</td><td>${item.unitPrice != null ? Number(item.unitPrice).toLocaleString("en-MM", { style: "currency", currency: "MMK" }) : "-"}</td></tr>`).join("");
    const paymentsHtml = issue.payments?.length > 0
      ? `<table><thead><tr><th>Date</th><th>Method</th><th>Reference</th><th>Amount</th></tr></thead><tbody>
      ${issue.payments.map((p) => `<tr><td>${new Date(p.paymentDate).toLocaleDateString()}</td><td>${p.paymentMethod}</td><td>${p.referenceNo || "-"}</td><td>${Number(p.amount).toLocaleString("en-MM", { style: "currency", currency: "MMK" })}</td></tr>`).join("")}
      </tbody></table>`
      : "<p>No payments recorded.</p>";
    const transactionsHtml = issue.transactions?.length > 0
      ? `<table><thead><tr><th>Date</th><th>Type</th><th>Quantity</th><th>Unit Price</th><th>Warehouse</th><th>By</th></tr></thead><tbody>
      ${issue.transactions.map((t) => `<tr><td>${new Date(t.createdAt).toLocaleDateString()}</td><td>${t.transactionType}</td><td>${t.quantity}</td><td>${t.unitPrice != null ? Number(t.unitPrice).toLocaleString("en-MM", { style: "currency", currency: "MMK" }) : "-"}</td><td>${t.warehouseName || "-"}</td><td>${t.createdByName || "-"}</td></tr>`).join("")}
      </tbody></table>`
      : "<p>No transaction history.</p>";
    printWindow.document.write(`
      <html><head><title>Material Issue #${issue.issueId}</title>
      <style>body{font-family:sans-serif;padding:20px}h1{font-size:20px}table{width:100%;border-collapse:collapse;margin-top:20px}th,td{border:1px solid #ccc;padding:8px;text-align:left}th{background:#f4f4f4}.total{font-weight:bold}h2{font-size:16px;margin-top:24px}</style></head><body>
      <h1>Material Issue Voucher #${issue.issueId}</h1>
      <p><strong>Customer:</strong> ${issue.customerName}</p>
      <p><strong>Date:</strong> ${new Date(issue.issueDate).toLocaleDateString()}</p>
      <p><strong>Status:</strong> ${issue.status}</p>
      <p><strong>Outstanding:</strong> ${Number(issue.balance).toLocaleString("en-MM", { style: "currency", currency: "MMK" })}</p>
      <h2>Items</h2>
      <table><thead><tr><th>Product</th><th>Unit</th><th>Warehouse</th><th>Issued</th><th>Returned</th><th>Outstanding</th><th>Price</th></tr></thead><tbody>
      ${lineItems}
      </tbody></table>
      <h2>Payments</h2>${paymentsHtml}
      <h2>Transaction History</h2>${transactionsHtml}
      <p class="total">Total outstanding: ${Number(issue.balance).toLocaleString("en-MM", { style: "currency", currency: "MMK" })}</p>
      <button onclick="window.print()">Print</button></body></html>`);
    printWindow.document.close();
    printWindow.print();
  }

  return (
    <Modal isOpen title={`Material Issue #${issue.issueId} — ${issue.customerName}`} size="5xl"
      onClose={onClose} actions={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>Close</Button>
          {issue.status === "Pending" && onCancel && <Button variant="ghost" size="sm" onClick={() => onCancel(issue.issueId)}>Cancel issue</Button>}
          {issue.status === "Pending" && onEditCustomer && <Button variant="secondary" size="sm" onClick={() => onEditCustomer(issue.issueId)}>Edit customer</Button>}
          <Button variant="secondary" size="sm" onClick={printVoucher}>Print voucher</Button>
        </>
      }>
      {error && <Alert type="error" className="mb-3">{error}</Alert>}
      <div className="mb-4 flex flex-wrap items-center gap-4 text-sm">
        <span className="flex items-center gap-1.5">
          Status: <StatusBadge status={issue.status} />
          {issue.dataCompleteness === "legacy-read-only" && (
            <span className="badge badge-amber">Legacy · Read only</span>
          )}
        </span>
        <span>Outstanding quantity: {issue.outstandingQuantity}</span>
        {issue.dataCompleteness === "legacy-read-only"
          ? <span>Recorded legacy balance: {issue.balance} (pricing and payment history unavailable)</span>
          : <span>Outstanding amount: {Number(issue.balance).toLocaleString("en-MM", { style: "currency", currency: "MMK" })}</span>}
        {issue.status === "Pending" && issue.dataCompleteness !== "legacy-read-only" && <Button size="sm" disabled={busy} onClick={() => onConfirm(issue.issueId)}>Confirm issue and deduct stock</Button>}
      </div>
      {editingIssueId === issue.issueId && (
        <div className="mt-4 p-4 rounded-lg bg-amber-50 border border-amber-200">
          <label className="block text-sm font-medium text-slate-700 mb-2">Change customer</label>
          <Select
            value={editCustomerId || issue.customerId}
            onChange={(event) => setEditCustomerId(event.target.value)}
            options={customers.map((customer) => ({ value: customer.customerId, label: customer.customerName }))}
            placeholder="Select customer"
            containerClassName="mb-2"
          />
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => { setEditingIssueId(null); setEditCustomerId(""); }}>Cancel</Button>
            <Button size="sm" variant="primary" onClick={() => onEditCustomer(issue.issueId)}>Save customer</Button>
          </div>
        </div>
      )}
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="bg-slate-50 text-slate-600"><tr>
            <th className="p-3">Product / Unit</th><th className="p-3">Source</th><th className="p-3">Issued</th>
            <th className="p-3">Returned</th><th className="p-3">Outstanding</th><th className="p-3">Price / unit</th><th className="p-3">Operation</th>
          </tr></thead>
          <tbody className="divide-y">
            {issue.items.map((item) => (
              <tr key={item.itemId}>
                <td className="p-3">{item.productName} · {item.unit}</td>
                <td className="p-3">{item.warehouseName || "Legacy: unknown"}</td>
                <td className="p-3">{item.issuedQuantity}</td><td className="p-3">{item.returnedQuantity}</td>
                <td className="p-3">{item.balanceQuantity}</td>
                <td className="p-3">{item.unitPrice == null ? "Unavailable (legacy)" : Number(item.unitPrice).toLocaleString("en-MM", { style: "currency", currency: "MMK" })}</td>
                <td className="p-3">
                  {issue.dataCompleteness === "legacy-read-only"
                    ? <span className="text-slate-500">History only; reconciliation required</span>
                    : issue.status !== "Pending" && issue.status !== "Returned" && <div className="flex flex-wrap items-center gap-2">
                    <input aria-label={`Quantity for ${item.productName}`} type="number" min="1" step="1" className="input !mt-0 h-11 w-20" value={quantities[item.itemId] || ""} onChange={(event) => setQuantities((current) => ({ ...current, [item.itemId]: event.target.value }))} />
                    <select aria-label={`Warehouse for ${item.productName}`} className="select !mt-0 h-11 w-auto min-w-40" value={targets[item.itemId] || item.warehouseId || ""} onChange={(event) => setTargets((current) => ({ ...current, [item.itemId]: event.target.value }))}>
                      <option value="">Choose warehouse</option>{warehouses.map((warehouse) => <option key={warehouse.warehouseId} value={warehouse.warehouseId}>{warehouse.warehouseName}</option>)}
                    </select>
                    <Button size="sm" variant="secondary" className="h-11" disabled={busy} onClick={() => submitQuantity(item, "collections")}>Collect</Button>
                    <Button size="sm" variant="ghost" className="h-11" disabled={busy || item.balanceQuantity <= 0} onClick={() => submitQuantity(item, "returns")}>Return</Button>
                  </div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {issue.dataCompleteness !== "legacy-read-only" && issue.balance > 0 && issue.status !== "Pending" && (
        <form className="mt-5 flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); onPayment(payment); }}>
          <Input label="Payment amount" type="number" min="0.01" step="0.01" value={payment.amount} onChange={(event) => setPayment({ ...payment, amount: event.target.value })} required containerClassName="mb-0" />
          <Select label="Method" value={payment.paymentMethod} onChange={(event) => setPayment({ ...payment, paymentMethod: event.target.value })} options={["Cash", "Bank Transfer", "Cheque", "Other"].map((value) => ({ value, label: value }))} containerClassName="mb-0" />
          <Input label="Reference" value={payment.referenceNo} onChange={(event) => setPayment({ ...payment, referenceNo: event.target.value })} containerClassName="mb-0" />
          <Button type="submit" disabled={busy} className="h-11">Record payment</Button>
        </form>
      )}
      {issue.payments?.length > 0 && (
        <div className="mt-5">
          <h3 className="mb-2 text-sm font-semibold text-slate-700">Payments received</h3>
          <ul className="divide-y rounded-lg border text-sm">
            {issue.payments.map((entry) => <li key={entry.paymentId} className="flex justify-between gap-3 p-3">
              <span>{new Date(entry.paymentDate).toLocaleDateString()} · {entry.paymentMethod}{entry.referenceNo ? ` · ${entry.referenceNo}` : ""}</span>
              <span>{Number(entry.amount).toLocaleString("en-MM", { style: "currency", currency: "MMK" })}</span>
            </li>)}
          </ul>
        </div>
      )}
    </Modal>
  );
}

export default function MaterialIssuesPage() {
  const [issues, setIssues] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [products, setProducts] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [unitsByProduct, setUnitsByProduct] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sortBy, setSortBy] = useState("issueDate");
  const [sortDir, setSortDir] = useState("desc");
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedIssue, setSelectedIssue] = useState(null);
  const [issueDetails, setIssueDetails] = useState(null);
  const [editingIssueId, setEditingIssueId] = useState(null);
  const [editCustomerId, setEditCustomerId] = useState("");
  const [operationBusy, setOperationBusy] = useState(false);
  const operationKeys = useRef(new Map());

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest("/customers?status=Active"),
      apiRequest("/products?status=Active"),
      apiRequest("/warehouses?status=Active"),
    ])
      .then(([customerData, productData, warehouseData]) => {
        if (!active) return;
        setCustomers(customerData.customers);
        setProducts(productData.products);
        setWarehouses(warehouseData.warehouses);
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
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    params.set("sortBy", sortBy);
    params.set("sortDir", sortDir);
    try {
      const data = await apiRequest(`/material-issues?${params.toString()}`);
      setIssues(data.issues);
    } catch (requestError) {
      setError(requestError.message);
      throw requestError;
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (search) params.set("search", search);
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    params.set("sortBy", sortBy);
    params.set("sortDir", sortDir);
    apiRequest(`/material-issues?${params.toString()}`)
      .then((data) => { if (active) setIssues(data.issues); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [statusFilter, search, dateFrom, dateTo, sortBy, sortDir]);

  async function loadUnits(productId) {
    if (unitsByProduct[productId]) return;
    try {
      const data = await apiRequest(`/products/${productId}/units?status=Active`);
      setUnitsByProduct((prev) => ({ ...prev, [productId]: data.units }));
    } catch (requestError) {
      setError(requestError.message);
      throw requestError;
    }
  }
  const loadUnitsCallback = (productId) => loadUnits(productId);

  async function createIssue(payload) {
    try {
      const { idempotencyKey, ...requestBody } = payload;
      const data = await apiRequest("/material-issues", { method: "POST", headers: { "Idempotency-Key": idempotencyKey }, body: JSON.stringify(requestBody) });
      setMessage(`Material issue #${data.issue.issueId} created.`);
      setModalOpen(false);
      await load();
    } catch (requestError) {
      setError(requestError.message);
      throw requestError;
    }
  }

  async function openIssue(issueId) {
    try {
      const data = await apiRequest(`/material-issues/${issueId}`);
      setSelectedIssue(issueId);
      setIssueDetails(data.issue);
    } catch (requestError) { setError(requestError.message); }
  }

  async function submitIssueOperation(path, body, successMessage) {
    const signature = `${path}:${JSON.stringify(body)}`;
    const key = operationKeys.current.get(signature)
      || globalThis.crypto?.randomUUID?.()
      || `issue-op-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    operationKeys.current.set(signature, key);
    setOperationBusy(true);
    setError("");
    try {
      await apiRequest(path, { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(body) });
      operationKeys.current.delete(signature);
      setMessage(successMessage);
      await Promise.all([load(), openIssue(selectedIssue)]);
    } catch (requestError) { setError(requestError.message); }
    finally { setOperationBusy(false); }
  }

  async function confirmIssue(issueId) {
    const key = globalThis.crypto?.randomUUID?.() || `issue-confirm-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setOperationBusy(true);
    try {
      await apiRequest(`/material-issues/${issueId}/status`, { method: "PATCH", headers: { "Idempotency-Key": key }, body: JSON.stringify({ status: "Issued" }) });
      setMessage(`Material issue #${issueId} confirmed and stock deducted.`);
      await Promise.all([load(), openIssue(issueId)]);
    } catch (requestError) { setError(requestError.message); }
    finally { setOperationBusy(false); }
  }

  async function cancelIssue(issueId) {
    if (!window.confirm("Cancel this pending material issue? This cannot be undone.")) return;
    const key = globalThis.crypto?.randomUUID?.() || `issue-cancel-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setOperationBusy(true);
    try {
      await apiRequest(`/material-issues/${issueId}`, { method: "DELETE", headers: { "Idempotency-Key": key } });
      setMessage(`Material issue #${issueId} cancelled.`);
      setIssueDetails(null);
      setSelectedIssue(null);
      await load();
    } catch (requestError) { setError(requestError.message); }
    finally { setOperationBusy(false); }
  }

  async function saveEditedCustomer(issueId) {
    if (!editCustomerId) {
      setError("A customer is required.");
      return;
    }
    setOperationBusy(true);
    try {
      const data = await apiRequest(`/material-issues/${issueId}`, { method: "PUT", body: JSON.stringify({ customerId: Number(editCustomerId) }) });
      setMessage(`Customer updated for material issue #${issueId}.`);
      setEditingIssueId(null);
      setEditCustomerId("");
      await Promise.all([load(), openIssue(issueId)]);
      setIssueDetails(data.issue);
    } catch (requestError) { setError(requestError.message); }
    finally { setOperationBusy(false); }
  }

  function changeIssueQuantity(item, operation, quantity, warehouseId) {
    const path = `/material-issues/${selectedIssue}/items/${item.itemId}/${operation}`;
    const body = { quantity, warehouseId };
    submitIssueOperation(path, body, operation === "returns" ? "Unused materials returned to stock." : "Additional material collection recorded.");
  }

  function payIssue(payment) {
    const body = { amount: Number(payment.amount), paymentMethod: payment.paymentMethod, referenceNo: payment.referenceNo || null };
    submitIssueOperation(`/material-issues/${selectedIssue}/payments`, body, "Material issue payment recorded.");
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

      <div className="mt-6 grid gap-3 rounded-xl bg-white p-4 shadow md:grid-cols-5">
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search customer"
          containerClassName="mb-0"
        />
        <Input
          type="date"
          value={dateFrom}
          onChange={(event) => setDateFrom(event.target.value)}
          placeholder="From"
          containerClassName="mb-0"
        />
        <Input
          type="date"
          value={dateTo}
          onChange={(event) => setDateTo(event.target.value)}
          placeholder="To"
          containerClassName="mb-0"
        />
        <Select
          value={sortBy}
          onChange={(event) => setSortBy(event.target.value)}
          options={[
            { value: "issueDate", label: "Date" },
            { value: "customerName", label: "Customer" },
            { value: "status", label: "Status" },
            { value: "balance", label: "Outstanding amount" },
          ]}
          containerClassName="mb-0"
        />
        <Select
          value={sortDir}
          onChange={(event) => setSortDir(event.target.value)}
          options={[
            { value: "desc", label: "Newest first" },
            { value: "asc", label: "Oldest first" },
          ]}
          containerClassName="mb-0"
        />
        <Select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          options={validStatuses.map((status) => ({ value: status, label: status }))}
          placeholder="All statuses"
          containerClassName="mb-0"
        />
        <div className="flex items-end gap-2">
          <Button variant="secondary" size="sm" onClick={load} className="h-11">Refresh</Button>
          <Button variant="outline" size="sm" onClick={() => { setDateFrom(""); setDateTo(""); load(); }} className="h-11">Clear dates</Button>
        </div>
        <div className="text-sm text-slate-500 self-center">{issues.filter((i) => i.status !== "Returned").length} open issues</div>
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
                <th className="px-6 py-4">Outstanding quantity</th>
                <th className="px-6 py-4">Outstanding amount</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Created by</th>
                <th className="px-6 py-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-700">
              {issues.map((issue) => (
                <tr key={issue.issueId}>
                  <td className="px-6 py-4 font-medium">{issue.customerName}</td>
                  <td className="px-6 py-4">{new Date(issue.issueDate).toLocaleDateString()}</td>
              <td className="px-6 py-4">{issue.outstandingQuantity ?? "Unknown"}{issue.dataCompleteness === "legacy-read-only" && <span className="ml-2 text-xs text-amber-700">Legacy · read only</span>}</td>
                  <td className="px-6 py-4">
                    {issue.dataCompleteness === "legacy-read-only"
                      ? <span className="text-slate-400 text-xs">Unavailable (legacy)</span>
                      : Number(issue.balance).toLocaleString("en-MM", { style: "currency", currency: "MMK" })}
                  </td>
                  <td className="px-6 py-4"><StatusBadge status={issue.status} /></td>
                  <td className="px-6 py-4">{issue.createdByName}</td>
                  <td className="px-6 py-4"><Button variant="ghost" size="sm" onClick={() => openIssue(issue.issueId)}>Open</Button></td>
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
          warehouses={warehouses}
          unitsByProduct={unitsByProduct}
          loadUnits={loadUnitsCallback}
        />
      )}
      {issueDetails && selectedIssue && (
        <IssueDetailsModal
          issue={issueDetails}
          warehouses={warehouses}
          busy={operationBusy}
          editingIssueId={editingIssueId}
          editCustomerId={editCustomerId}
          customers={customers}
          setEditCustomerId={setEditCustomerId}
          setEditingIssueId={setEditingIssueId}
          onClose={() => { setIssueDetails(null); setSelectedIssue(null); setEditingIssueId(null); }}
          onConfirm={confirmIssue}
          onCancel={cancelIssue}
          onEditCustomer={(issueId) => saveEditedCustomer(issueId)}
          onQuantityChange={changeIssueQuantity}
          onPayment={payIssue}
        />
      )}
    </section>
  );
}
