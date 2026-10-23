import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../api/client";
import { Button, Modal, StatusBadge, Alert, LoadingState, EmptyState, Input, Select, PageHeader } from "../components";
import { checkoutIdempotencyKey, clearCheckoutIdempotencyKey } from "../utils/idempotency";

function SalesReturnModal({ sale, onClose, onSave, products }) {
  const [items, setItems] = useState(sale ? sale.items.map((item) => ({
    productId: item.productId,
    quantity: item.quantity,
    productUnitId: item.productUnitId,
    unitName: item.unit,
    unitPrice: item.unitPrice,
    reason: "",
  })) : [{ productId: "", quantity: "", productUnitId: "", unitName: "", unitPrice: "", reason: "" }]);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  const totalAmount = items.reduce(
    (sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0),
    0,
  );

  if (!sale) return null;

  function updateItem(index, field, value) {
    setItems((current) =>
      current.map((item, i) => {
        if (i !== index) return item;
        const updated = { ...item, [field]: value };
        if (field === "productId") {
          updated.productUnitId = "";
          updated.unitName = "";
        }
        return updated;
      }),
    );
  }

  function addItem() {
    setItems((current) => [...current, { productId: "", quantity: "", productUnitId: "", unitName: "", unitPrice: "", reason: "" }]);
  }

  function removeItem(index) {
    if (items.length === 1) return;
    setItems((current) => current.filter((_, i) => i !== index));
  }

  function submit(event) {
    event.preventDefault();
    const incomplete = items.some((item) => !item.productId || !(Number(item.quantity) >= 0) || !item.productUnitId);
    if (incomplete) {
      setError("Complete every product line with a product, quantity, and unit.");
      return;
    }
    if (!sale.saleId) {
      setError("A sale is required.");
      return;
    }
    setError("");
    onSave({
      saleId: sale.saleId,
      reason: reason.trim() || null,
      totalAmount,
      items: items.map((item) => ({
        productId: Number(item.productId),
        quantity: Number(item.quantity),
        productUnitId: item.productUnitId,
        unitPrice: Number(item.unitPrice),
      })),
    });
  }

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="Create Sales Return"
      size="3xl"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" form="sales-return-form">Create Return</Button>
        </>
      }
    >
      <form id="sales-return-form" onSubmit={submit}>
        <div className="rounded-lg bg-slate-50 p-4">
          <p className="text-sm">
            <span className="font-medium">Sale #{sale.saleId}</span>
            &nbsp;|&nbsp; Date: {new Date(sale.saleDate).toLocaleDateString()}
            &nbsp;|&nbsp; Customer: {sale.customerName || "Walk-in"}
            &nbsp;|&nbsp; Total: {Number(sale.totalAmount).toLocaleString("en-MM")} MMK
          </p>
        </div>

        {error && <Alert type="error" className="mb-4">{error}</Alert>}

        <label className="mt-4 block text-sm font-medium text-slate-700">
          Reason
          <textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            className="input mt-1"
            rows="2"
            placeholder="Why is the customer returning these items?"
          />
        </label>

        <div className="mt-4 overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[700px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Unit</th>
                <th className="px-4 py-3">Quantity</th>
                <th className="px-4 py-3">Unit price</th>
                <th className="px-4 py-3">Subtotal</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, index) => (
                <tr key={index}>
                  <td className="px-4 py-2">
                    <select
                      value={item.productId}
                      onChange={(event) => updateItem(index, "productId", event.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2"
                      required
                    >
                      <option value="">Select product</option>
                      {sale.items
                        .filter((saleItem) => saleItem.productId)
                        .map((saleItem) => {
                          const product = products.find((p) => p.productId === saleItem.productId);
                          return (
                            <option key={saleItem.saleItemId} value={saleItem.productId}>
                              {product?.productName || `Product #${saleItem.productId}`}
                            </option>
                          );
                        })}
                    </select>
                  </td>
                   <td className="px-4 py-2">
                     <input
                       type="text"
                       value={item.unitName || ""}
                       onChange={(event) => updateItem(index, "unitName", event.target.value)}
                       className="w-24 rounded-lg border border-slate-300 px-3 py-2"
                       required
                     />
                   </td>
                  <td className="px-4 py-2">
                    <input
                      type="number"
                      min="0.001"
                      step="0.001"
                      value={item.quantity}
                      onChange={(event) => updateItem(index, "quantity", event.target.value)}
                      className="w-24 rounded-lg border border-slate-300 px-3 py-2"
                      required
                    />
                  </td>
                  <td className="px-4 py-2">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={item.unitPrice}
                      onChange={(event) => updateItem(index, "unitPrice", event.target.value)}
                      className="w-28 rounded-lg border border-slate-300 px-3 py-2"
                      required
                    />
                  </td>
                  <td className="px-4 py-2 font-medium">
                    {Number(item.quantity || 0).toLocaleString("en-MM")} MMK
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
              ))}
            </tbody>
          </table>
        </div>

        <Button type="button" variant="secondary" onClick={addItem} className="mt-2">
          + Add product line
        </Button>

        <div className="mt-6 flex items-center justify-between">
          <p className="text-xl font-bold text-slate-800">Total: {Number(totalAmount).toLocaleString("en-MM")} MMK</p>
        </div>
      </form>
    </Modal>
  );
}

function SaleSelectionList({ sales, onSelect, onCancel, loadingSales }) {
  const [search, setSearch] = useState("");

  const filtered = sales.filter((sale) => {
    const term = search.toLowerCase();
    return (
      String(sale.saleId).toLowerCase().includes(term) ||
      (sale.customerName || "").toLowerCase().includes(term) ||
      (sale.username || "").toLowerCase().includes(term)
    );
  });

  return (
    <Modal
      isOpen={true}
      onClose={onCancel}
      title="Select a Sale to Return"
      size="3xl"
      actions={<Button variant="secondary" size="sm" onClick={onCancel}>Cancel</Button>}
    >
      {loadingSales ? (
        <LoadingState text="Loading sales..." />
      ) : filtered.length === 0 ? (
        <EmptyState title="No matching sales found" description="Try a different search term." />
      ) : (
        <>
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by sale #, customer, or user"
            containerClassName="mt-2 mb-0"
          />
          <table className="mt-4 w-full text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr>
                  <th className="px-4 py-2">Customer</th>
                <th className="px-4 py-2">Date</th>
                <th className="px-4 py-2">Total</th>
                <th className="px-4 py-2">Type</th>
                <th className="px-4 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-700">
              {filtered.map((sale) => (
                <tr key={sale.saleId}>
                  <td className="px-4 py-2">{sale.customerName || "Walk-in"}</td>
                  <td className="px-4 py-2">{new Date(sale.saleDate).toLocaleDateString()}</td>
                  <td className="px-4 py-2">{Number(sale.totalAmount).toLocaleString("en-MM")} MMK</td>
                  <td className="px-4 py-2">{sale.saleType}</td>
                  <td className="px-4 py-2">
                    <Button variant="primary" size="sm" onClick={() => onSelect(sale.saleId)}>
                      Select
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Modal>
  );
}

function ReturnFormModal({ saleId, products, onClose, onSave }) {
  const [sale, setSale] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiRequest(`/sales/${saleId}`)
      .then((data) => { if (active) setSale(data.sale); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [saleId]);

  if (loading) return null;
  if (error) return <Alert type="error" dismissible className="mt-4">{error}</Alert>;
  if (!sale) return null;

  return (
    <SalesReturnModal
      sale={sale}
      onClose={onClose}
      onSave={onSave}
      products={products}
    />
  );
}

export default function SalesReturnsPage() {
  const returnKeyRef = useRef(null);
  const [returns, setReturns] = useState([]);
  const [sales, setSales] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedReturnId, setSelectedReturnId] = useState(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest("/products?status=Active"),
      apiRequest("/sales?status=Completed"),
    ])
      .then(([productData, salesData]) => {
        if (!active) return;
        setProducts(productData.products);
        setSales(salesData.sales);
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
      const data = await apiRequest(`/sales-returns?${params.toString()}`);
      setReturns(data.returns);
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
    apiRequest(`/sales-returns?${params.toString()}`)
      .then((data) => { if (active) setReturns(data.returns); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [statusFilter, search]);

  async function createReturn(payload) {
    try {
      const idempotencyKey = checkoutIdempotencyKey(returnKeyRef, payload, "sales-return");
      const data = await apiRequest("/sales-returns", { method: "POST", headers: { "Idempotency-Key": idempotencyKey }, body: JSON.stringify(payload) });
      clearCheckoutIdempotencyKey(returnKeyRef, "sales-return");
      setMessage(`Sales return #${data.returnId} created. Total: ${Number(data.totalAmount).toLocaleString("en-MM")} MMK`);
      setSelectedReturnId(null);
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return (
    <section>
      <PageHeader
        title="Sales Returns"
        description="Process product returns from customers and restore inventory."
      >
        <Button
          type="button"
          variant="primary"
          onClick={() => setSelectedReturnId(null)}
          disabled={sales.length === 0}
        >
          + New Return
        </Button>
      </PageHeader>

      {message && <Alert type="success" dismissible onDismiss={() => setMessage("")} className="mt-4">{message}</Alert>}
      {error && <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">{error}</Alert>}

      {!selectedReturnId ? (
        <>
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
              options={[
                { value: "Draft", label: "Draft" },
                { value: "Completed", label: "Completed" },
                { value: "Cancelled", label: "Cancelled" },
              ]}
              placeholder="All statuses"
              containerClassName="mb-0"
            />
            <Button variant="secondary" size="sm" onClick={load} className="h-fit self-end">Refresh</Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                if (sales.length === 0) {
                  setError("No completed sales available for returns.");
                  return;
                }
                setSelectedReturnId("");
              }}
              className="h-fit self-end bg-amber-600 text-white hover:bg-amber-700"
            >
              Select Sale for Return
            </Button>
          </div>

          <div className="mt-6 overflow-x-auto rounded-xl bg-white shadow">
            {loading && <LoadingState text="Loading sales returns..." />}
            {!loading && returns.length === 0 && <EmptyState title="No sales returns found" description="No returns have been processed yet." />}
            {!loading && returns.length > 0 && (
              <table className="w-full min-w-[800px] text-left">
                <thead className="bg-slate-50 text-sm text-slate-600">
                  <tr>
                    <th className="px-6 py-4">Customer</th>
                    <th className="px-6 py-4">Date</th>
                    <th className="px-6 py-4">Total</th>
                    <th className="px-6 py-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-slate-700">
                  {returns.map((ret) => (
                    <tr key={ret.returnId}>
                      <td className="px-6 py-4">{ret.customerName || "Walk-in"}</td>
                      <td className="px-6 py-4">{new Date(ret.returnDate).toLocaleDateString()}</td>
                      <td className="px-6 py-4">{Number(ret.totalAmount || 0).toLocaleString("en-MM")} MMK</td>
                      <td className="px-6 py-4"><StatusBadge status={ret.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      ) : (
        <SaleSelectionList
          sales={sales}
          onSelect={(saleId) => setSelectedReturnId(saleId)}
          onCancel={() => setSelectedReturnId(null)}
          loadingSales={sales.length === 0}
        />
      )}

      {selectedReturnId && selectedReturnId !== "" && (
        <ReturnFormModal
          saleId={Number(selectedReturnId)}
          products={products}
          onClose={() => setSelectedReturnId(null)}
          onSave={createReturn}
        />
      )}
    </section>
  );
}
