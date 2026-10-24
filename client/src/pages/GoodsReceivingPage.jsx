import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../api/client";
import { Button, Modal, StatusBadge, Alert, LoadingState, EmptyState, Input, Select, PageHeader } from "../components";
import { checkoutIdempotencyKey, clearCheckoutIdempotencyKey } from "../utils/idempotency";
import useAsyncSubmit from "../hooks/useAsyncSubmit";

function GoodsReceiptModal({ onClose, onSave, products, suppliers, unitsByProduct }) {
  const { pending, error, run } = useAsyncSubmit();
  const [formData, setFormData] = useState({
    supplierId: "",
    productId: "",
    quantity: "",
    productUnitId: "",
    unitCost: "",
    notes: "",
  });

  const purchaseUnits = formData.productId && unitsByProduct[formData.productId]
    ? unitsByProduct[formData.productId].filter((u) => u.isPurchaseUnit)
    : [];

  function submit(event) {
    event.preventDefault();
    run(() => onSave(formData));
  }

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      closeDisabled={pending}
      title="Receive Goods"
      size="md"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" form="goods-receipt-form" loading={pending}>{pending ? "Receiving..." : "Save"}</Button>
        </>
      }
    >
      <form id="goods-receipt-form" onSubmit={submit} className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        <Select
          label="Supplier"
          value={formData.supplierId}
          onChange={(event) => setFormData({ ...formData, supplierId: event.target.value })}
          options={suppliers.map((supplier) => ({ value: supplier.supplierId, label: supplier.supplierName }))}
          placeholder="Select a supplier"
          required
          containerClassName="mb-0"
        />

        <Select
          label="Product"
          value={formData.productId}
            onChange={(event) => setFormData({ ...formData, productId: event.target.value, productUnitId: "" })}
          options={products.map((product) => ({ value: product.productId, label: product.productName }))}
          placeholder="Select a product"
          required
          containerClassName="mb-0"
        />

          {formData.productId && purchaseUnits.length > 0 && (
            <Select
              label="Purchase unit"
              value={formData.productUnitId}
              onChange={(event) => setFormData({ ...formData, productUnitId: event.target.value })}
              options={purchaseUnits.map((unit) => ({ value: unit.productUnitId, label: unit.unitName }))}
              placeholder="Select a unit"
              required
              containerClassName="mb-0"
            />
          )}

        <div className="grid gap-4 sm:grid-cols-2">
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
            label="Unit cost (MMK)"
            type="number"
            min="0"
            step="0.01"
            value={formData.unitCost}
            onChange={(event) => setFormData({ ...formData, unitCost: event.target.value })}
            required
            containerClassName="mb-0"
          />
        </div>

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

function AllocationModal({ receipt, onClose, onSave, warehouses, customers }) {
  const { pending, error, run } = useAsyncSubmit();
  const [destinationType, setDestinationType] = useState("Warehouse");
  const [destinationId, setDestinationId] = useState("");
  const [quantity, setQuantity] = useState("");

  if (!receipt) return null;

  const maxQuantity = Number(receipt?.quantity || 0);
  const allocatedTotal = receipt?.allocations?.reduce((sum, a) => sum + Number(a.quantity), 0) || 0;
  const remaining = maxQuantity - allocatedTotal;

  function submit(event) {
    event.preventDefault();
    run(() => onSave({
      receiptId: receipt.receiptId,
      productId: receipt.productId,
      destinationType,
      warehouseId: destinationType === "Warehouse" ? Number(destinationId) : null,
      customerId: destinationType === "Customer" ? Number(destinationId) : null,
      quantity: Number(quantity),
    }));
  }

  const destinationOptions = destinationType === "Warehouse" ? warehouses : customers;

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      closeDisabled={pending}
      title={`Allocate Receipt #${receipt.receiptId}`}
      size="md"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" form="allocation-form" loading={pending}>{pending ? "Allocating..." : "Allocate"}</Button>
        </>
      }
    >
      <form id="allocation-form" onSubmit={submit}>
        {error && <Alert type="error">{error}</Alert>}
        <p className="mt-2 text-sm text-slate-600">
          Product: <span className="font-medium">{receipt.productName}</span>
          &nbsp;|&nbsp; Total received: <span className="font-medium">{receipt.quantity}</span> {receipt.purchaseUnit}
          &nbsp;|&nbsp; Remaining: <span className="font-medium">{remaining}</span>
        </p>

        <label className="mt-4 block text-sm font-medium text-slate-700">
          Destination type
          <div className="mt-1 flex gap-3">
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="destinationType"
                checked={destinationType === "Warehouse"}
                onChange={() => { setDestinationType("Warehouse"); setDestinationId(""); }}
              />
              Warehouse
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="destinationType"
                checked={destinationType === "Customer"}
                onChange={() => { setDestinationType("Customer"); setDestinationId(""); }}
              />
              Customer
            </label>
          </div>
        </label>

        <Select
          label={destinationType === "Warehouse" ? "Warehouse" : "Customer"}
          value={destinationId}
          onChange={(event) => setDestinationId(event.target.value)}
          options={destinationOptions.map((item) => ({ value: item.warehouseId || item.customerId, label: item.warehouseName || item.customerName }))}
          placeholder={destinationType === "Warehouse" ? "Select warehouse" : "Select customer"}
          required
          containerClassName="mb-0"
        />

        <Input
          label="Quantity"
          type="number"
          min="0.001"
          step="0.001"
          max={remaining}
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
          required
          containerClassName="mb-0"
        />
      </form>
    </Modal>
  );
}

function ReceiptDetailModal({ receipt, onClose, onAllocate }) {
  if (!receipt) return null;

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={`Receipt #${receipt.receiptId} Details`}
      size="3xl"
      actions={
        <Button variant="primary" size="sm" onClick={() => onAllocate(receipt)}>
          Allocate
        </Button>
      }
    >
      <div className="grid gap-2 text-sm">
        <p><span className="font-medium">Supplier:</span> {receipt.supplierName}</p>
        <p><span className="font-medium">Product:</span> {receipt.productName}</p>
        <p><span className="font-medium">Quantity:</span> {receipt.quantity} {receipt.purchaseUnit}</p>
        <p><span className="font-medium">Unit cost:</span> {receipt.unitCost}</p>
        <p><span className="font-medium">Received date:</span> {new Date(receipt.receivedDate).toLocaleString()}</p>
        <p><span className="font-medium">Status:</span> <StatusBadge status={receipt.status} /></p>
        <p><span className="font-medium">Received by:</span> {receipt.receivedByName}</p>
      </div>

      {receipt.allocations && receipt.allocations.length > 0 && (
        <div className="mt-4">
          <h4 className="font-semibold text-slate-800">Allocations</h4>
          <table className="mt-2 w-full text-left text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-3 py-2">Destination</th>
                <th className="px-3 py-2">Detail</th>
                <th className="px-3 py-2">Quantity</th>
                <th className="px-3 py-2">Date</th>
              </tr>
            </thead>
            <tbody>
              {receipt.allocations.map((allocation) => (
                <tr key={allocation.allocationId}>
                  <td className="px-3 py-2">{allocation.destinationType}</td>
                  <td className="px-3 py-2">{allocation.warehouseName || allocation.customerName}</td>
                  <td className="px-3 py-2">{allocation.quantity}</td>
                  <td className="px-3 py-2">{new Date(allocation.allocatedDate).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

export default function GoodsReceivingPage() {
  const allocationKeyRef = useRef(null);
  const receiptKeyRef = useRef(null);
  const [receipts, setReceipts] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [unitsByProduct, setUnitsByProduct] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [modalMode, setModalMode] = useState(null);
  const [selectedReceipt, setSelectedReceipt] = useState(null);

  useEffect(() => {
    let active = true;
    apiRequest("/suppliers?status=Active")
      .then((data) => { if (active) setSuppliers(data.suppliers); })
      .catch((requestError) => { if (active) setError(requestError.message); });

    apiRequest("/products?status=Active")
      .then((data) => {
        if (!active) return;
        setProducts(data.products);
        return Promise.all(
          data.products.map((product) =>
            apiRequest(`/products/${product.productId}/units?status=Active`),
          ),
        ).then((unitResults) => ({ products: data.products, unitResults }));
      })
      .then(({ products: productList, unitResults }) => {
        if (!active || !unitResults) return;
        const unitsMap = {};
        productList.forEach((product, index) => {
          unitsMap[product.productId] = unitResults[index]?.units || [];
        });
        setUnitsByProduct(unitsMap);
      })
      .catch((requestError) => { if (active) setError(requestError.message); });

    apiRequest("/warehouses?status=Active")
      .then((data) => { if (active) setWarehouses(data.warehouses); })
      .catch((requestError) => { if (active) setError(requestError.message); });

    apiRequest("/customers?status=Active")
      .then((data) => { if (active) setCustomers(data.customers); })
      .catch((requestError) => { if (active) setError(requestError.message); });

    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (search) params.set("search", search);
    apiRequest(`/goods-receipts?${params.toString()}`)
      .then((data) => { if (active) setReceipts(data.receipts); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [statusFilter, search]);

  async function saveReceipt(formData) {
    const payload = {
      supplierId: Number(formData.supplierId),
      productId: Number(formData.productId),
      quantity: Number(formData.quantity),
      productUnitId: Number(formData.productUnitId),
      unitCost: Number(formData.unitCost),
      notes: formData.notes || null,
    };
    const receiptScope = "goods-receipt-create";
    const idempotencyKey = checkoutIdempotencyKey(receiptKeyRef, payload, receiptScope);
    await apiRequest("/goods-receipts", {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(payload),
    });
    clearCheckoutIdempotencyKey(receiptKeyRef, receiptScope);
    setMessage("Goods receipt created.");
    setModalMode(null);
    setSelectedReceipt(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (search) params.set("search", search);
      const data = await apiRequest(`/goods-receipts?${params.toString()}`);
      setReceipts(data.receipts);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  function closeReceiptModal() {
    clearCheckoutIdempotencyKey(receiptKeyRef, "goods-receipt-create");
    setModalMode(null);
    setSelectedReceipt(null);
  }

  async function saveAllocation(allocationData) {
    const allocationScope = `receipt-allocation-${allocationData.receiptId}`;
    const idempotencyKey = checkoutIdempotencyKey(allocationKeyRef, allocationData, allocationScope);
    await apiRequest(`/goods-receipts/${allocationData.receiptId}/allocate`, {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(allocationData),
    });
    clearCheckoutIdempotencyKey(allocationKeyRef, allocationScope);
    setMessage("Goods allocated to warehouse.");
    setModalMode(null);
    setSelectedReceipt(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (search) params.set("search", search);
      const data = await apiRequest(`/goods-receipts?${params.toString()}`);
      setReceipts(data.receipts);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function viewReceipt(receiptId) {
    try {
      const data = await apiRequest(`/goods-receipts/${receiptId}`);
      setSelectedReceipt(data.receipt);
      setModalMode("view");
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return (
    <section>
      <PageHeader
        title="Goods Receiving"
        description="Record goods received from suppliers and allocate to warehouses."
      >
        <Button type="button" variant="primary" onClick={() => setModalMode("receipt")}>
          + Receive Goods
        </Button>
      </PageHeader>

      {message && <Alert type="success" dismissible onDismiss={() => setMessage("")} className="mt-4">{message}</Alert>}
      {error && <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">{error}</Alert>}

      <div className="mt-6 grid gap-3 rounded-xl bg-white p-4 shadow md:grid-cols-3">
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search supplier or product"
          containerClassName="mb-0"
        />
        <Select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          options={[
            { value: "Received", label: "Received" },
            { value: "Allocated", label: "Allocated" },
            { value: "Cancelled", label: "Cancelled" },
          ]}
          placeholder="All statuses"
          containerClassName="mb-0"
        />
        <Button variant="secondary" size="sm" onClick={() => {
          const params = new URLSearchParams();
          if (statusFilter) params.set("status", statusFilter);
          if (search) params.set("search", search);
          setLoading(true);
          setError("");
          apiRequest(`/goods-receipts?${params.toString()}`)
            .then((data) => setReceipts(data.receipts))
            .catch((requestError) => setError(requestError.message))
            .finally(() => setLoading(false));
        }} className="h-11 self-end">
          Refresh
        </Button>
      </div>

      <div className="mt-6 overflow-x-auto rounded-xl bg-white shadow">
        {loading && <LoadingState text="Loading receipts..." />}
        {!loading && receipts.length === 0 && <EmptyState title="No goods receipts found" description="No goods have been received yet." />}
        {!loading && receipts.length > 0 && (
          <table className="w-full min-w-[900px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr>
                <th className="px-6 py-4">Supplier</th>
                <th className="px-6 py-4">Product</th>
                <th className="px-6 py-4">Quantity</th>
                <th className="px-6 py-4">Unit Cost</th>
                <th className="px-6 py-4">Date</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-700">
              {receipts.map((receipt) => (
                <tr key={receipt.receiptId}>
                  <td className="px-6 py-4 font-medium">{receipt.supplierName}</td>
                  <td className="px-6 py-4">{receipt.productName}</td>
                  <td className="px-6 py-4">{receipt.quantity} {receipt.purchaseUnit}</td>
                  <td className="px-6 py-4">{receipt.unitCost}</td>
                  <td className="px-6 py-4">{new Date(receipt.receivedDate).toLocaleDateString()}</td>
                  <td className="px-6 py-4"><StatusBadge status={receipt.status} /></td>
                   <td className="px-6 py-4">
                     <Button variant="ghost" size="sm" onClick={() => viewReceipt(receipt.receiptId)}>View</Button>
                   </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {modalMode === "receipt" && (
        <GoodsReceiptModal
          onClose={closeReceiptModal}
          onSave={saveReceipt}
          products={products}
          suppliers={suppliers}
          unitsByProduct={unitsByProduct}
        />
      )}

      {modalMode === "allocation" && selectedReceipt && (
        <AllocationModal
          receipt={selectedReceipt}
          onClose={() => { setModalMode(null); setSelectedReceipt(null); }}
          onSave={saveAllocation}
          warehouses={warehouses}
          customers={customers}
        />
      )}

      {modalMode === "view" && selectedReceipt && (
        <ReceiptDetailModal
          receipt={selectedReceipt}
          onClose={() => { setModalMode(null); setSelectedReceipt(null); }}
          onAllocate={() => setModalMode("allocation")}
          warehouses={warehouses}
          customers={customers}
        />
      )}
    </section>
  );
}
