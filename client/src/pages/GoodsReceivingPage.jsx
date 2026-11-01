import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../api/client";
import { Button, Modal, StatusBadge, Alert, LoadingState, EmptyState, Input, Select, PageHeader } from "../components";
import { checkoutIdempotencyKey, clearCheckoutIdempotencyKey } from "../utils/idempotency";
import useAsyncSubmit from "../hooks/useAsyncSubmit";

function GoodsReceiptModal({ onClose, onSave, products, suppliers, unitsByProduct }) {
  const { pending, error, run } = useAsyncSubmit();
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const [formData, setFormData] = useState({
    supplierId: "",
    cargoGateName: "",
    cargoGateReference: "",
    cargoArrivalDate: today,
    transportationMethod: "Shop Own Vehicle",
    transportationDate: "",
    transportationCost: "",
    vehicleInformation: "",
    transportationNotes: "",
    notes: "",
  });
  const [items, setItems] = useState([]);
  const [productSearch, setProductSearch] = useState("");
  const [draft, setDraft] = useState({ productId: "", productUnitId: "", quantity: "1", unitCost: "" });
  const draftUnits = draft.productId ? (unitsByProduct[draft.productId] || []).filter((unit) => unit.isPurchaseUnit) : [];
  const filteredProducts = products.filter((product) => product.productName.toLowerCase().includes(productSearch.trim().toLowerCase()));
  const grandTotal = Math.round(items.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unitCost || 0), 0) * 100) / 100;
  const canSubmit = items.length > 0 && items.every((item) => Number.isInteger(Number(item.quantity)) && Number(item.quantity) > 0 && Number(item.quantity) <= 2147483647
    && Number.isFinite(Number(item.unitCost)) && Number(item.unitCost) >= 0
    && Number(item.unitCost) <= 9999999999.99
    && Math.abs(Number(item.unitCost) * 100 - Math.round(Number(item.unitCost) * 100)) < 0.000001)
    && (formData.transportationCost === "" || (Number.isFinite(Number(formData.transportationCost)) && Number(formData.transportationCost) >= 0 && Number(formData.transportationCost) <= 9999999999.99 && Math.abs(Number(formData.transportationCost) * 100 - Math.round(Number(formData.transportationCost) * 100)) < 0.000001));
  const draftError = draft.productId && !draftUnits.length ? "This product has no active purchase unit configured."
    : draft.productId && !draft.productUnitId ? "Select a purchase unit."
      : draft.quantity !== "" && (!Number.isInteger(Number(draft.quantity)) || Number(draft.quantity) <= 0) ? "Received quantity must be a positive whole number."
        : draft.unitCost !== "" && (!Number.isFinite(Number(draft.unitCost)) || Number(draft.unitCost) < 0
          || Math.abs(Number(draft.unitCost) * 100 - Math.round(Number(draft.unitCost) * 100)) > 0.000001) ? "Unit cost must be non-negative and use no more than two decimal places."
          : draft.productUnitId && draft.unitCost === "" ? "Enter a unit cost."
            : "";

  function addProduct() {
    const quantity = Number(draft.quantity);
    const unitCost = Number(draft.unitCost);
    if (!draft.productId || !draft.productUnitId || !Number.isInteger(quantity) || quantity <= 0
      || !Number.isFinite(unitCost) || unitCost < 0 || Math.abs(unitCost * 100 - Math.round(unitCost * 100)) > 0.000001) return;
    const productId = Number(draft.productId);
    const productUnitId = Number(draft.productUnitId);
    const existing = items.find((item) => item.productId === productId && item.productUnitId === productUnitId
      && Math.round(item.unitCost * 100) === Math.round(unitCost * 100));
    if (existing) {
      setItems((current) => current.map((item) => item === existing ? { ...item, quantity: item.quantity + quantity } : item));
    } else {
      setItems((current) => [...current, { key: `${Date.now()}-${Math.random()}`, productId, productUnitId, quantity, unitCost }]);
    }
    setDraft((current) => ({ ...current, quantity: "1", unitCost: "" }));
  }

  function updateItem(key, changes) {
    setItems((current) => current.map((item) => item.key === key ? { ...item, ...changes } : item));
  }

  function submit(event) {
    event.preventDefault();
    if (!items.length) return;
    run(() => onSave({ ...formData, items: items.map(({ productId, productUnitId, quantity, unitCost, lineNotes }) => ({ productId, productUnitId, quantity, unitCost, lineNotes })) }));
  }

  function requestClose() {
    if (items.length && !window.confirm("Discard this unsaved goods receipt?")) return;
    onClose();
  }

  return (
    <Modal
      isOpen={true}
      onClose={requestClose}
      closeDisabled={pending}
      title="Register Supplier Cargo"
      size="3xl"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={requestClose} disabled={pending}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" form="goods-receipt-form" loading={pending} disabled={pending || !canSubmit || !formData.cargoGateName.trim() || !formData.cargoArrivalDate}>{pending ? "Saving..." : "Save Cargo Receipt"}</Button>
        </>
      }
    >
      <form id="goods-receipt-form" onSubmit={submit} className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        {!formData.cargoGateName.trim() && <p className="text-sm text-rose-700" role="alert">Enter the cargo gate name before saving.</p>}
        <section className="space-y-3 rounded-lg border border-slate-200 p-3">
          <h3 className="font-semibold text-slate-800">Supplier and Cargo Gate Information</h3>
          <Select
            label="Select Supplier"
            value={formData.supplierId}
            onChange={(event) => setFormData({ ...formData, supplierId: event.target.value })}
            options={suppliers.map((supplier) => ({ value: supplier.supplierId, label: supplier.supplierName }))}
            placeholder="Select Supplier"
            required
            containerClassName="mb-0"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Cargo Gate Name" value={formData.cargoGateName} maxLength={150}
              onChange={(event) => setFormData({ ...formData, cargoGateName: event.target.value })}
              placeholder="For example, Cargo Gate 1" required containerClassName="mb-0" />
            <Input label="Cargo Gate Reference (optional)" value={formData.cargoGateReference} maxLength={100}
              onChange={(event) => setFormData({ ...formData, cargoGateReference: event.target.value })}
              containerClassName="mb-0" />
          </div>
          <Input label="Cargo Arrival Date at Gate" type="date" value={formData.cargoArrivalDate}
            onChange={(event) => setFormData({ ...formData, cargoArrivalDate: event.target.value })}
            required containerClassName="mb-0" />
          <p className="text-sm text-slate-500">Cargo arrival at the gate is not shop receipt. Warehouse stock stays unchanged until shop receiving is confirmed and quantities are allocated.</p>
        </section>

        <section className="space-y-3 rounded-lg border border-slate-200 p-3">
          <h3 className="font-semibold text-slate-800">Transportation to Shop</h3>
          <Select label="Transportation Method" value={formData.transportationMethod}
            onChange={(event) => setFormData({ ...formData, transportationMethod: event.target.value, vehicleInformation: "" })}
            options={[
              { value: "Shop Own Vehicle", label: "Shop's Own Vehicle" },
              { value: "Cargo Gate Service", label: "Cargo Gate Service" },
            ]} required containerClassName="mb-0" />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Transportation Date (optional)" type="date" value={formData.transportationDate}
              onChange={(event) => setFormData({ ...formData, transportationDate: event.target.value })} containerClassName="mb-0" />
            <Input label="Transportation Cost (MMK, optional)" type="number" min="0" step="0.01" value={formData.transportationCost}
              onChange={(event) => setFormData({ ...formData, transportationCost: event.target.value })} containerClassName="mb-0" />
          </div>
          {formData.transportationMethod === "Shop Own Vehicle" && <Input label="Vehicle Information (optional)" value={formData.vehicleInformation} maxLength={255}
            onChange={(event) => setFormData({ ...formData, vehicleInformation: event.target.value })} containerClassName="mb-0" />}
          <label className="block text-sm font-medium text-slate-700">Transportation Notes
            <textarea value={formData.transportationNotes} maxLength={500}
              onChange={(event) => setFormData({ ...formData, transportationNotes: event.target.value })}
              className="input mt-1" rows="2" />
          </label>
        </section>

        <div className="rounded-lg border border-slate-200 p-3">
          <h3 className="font-semibold text-slate-800">Product Lines</h3>
          <Input label="Search Products" value={productSearch} onChange={(event) => setProductSearch(event.target.value)}
            placeholder="Search by product name" containerClassName="mb-3" />
          <Select label="Product" value={draft.productId}
            onChange={(event) => setDraft({ ...draft, productId: event.target.value, productUnitId: "" })}
            options={filteredProducts.map((product) => ({ value: product.productId, label: product.productName }))}
            placeholder="Select a product" containerClassName="mb-3" />
          {draft.productId && <Select label="Purchase Unit" value={draft.productUnitId}
            onChange={(event) => setDraft({ ...draft, productUnitId: event.target.value })}
            options={draftUnits.map((unit) => ({ value: unit.productUnitId, label: unit.unitName }))}
            placeholder="Select a purchase unit" containerClassName="mb-3" />}
          <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Expected Quantity"
            type="number"
            min="1"
            step="1"
            value={draft.quantity}
            onChange={(event) => setDraft({ ...draft, quantity: event.target.value })}
            containerClassName="mb-0"
          />
          <Input
            label="Unit Cost (MMK)"
            type="number"
            min="0"
            step="0.01"
            value={draft.unitCost}
            onChange={(event) => setDraft({ ...draft, unitCost: event.target.value })}
            containerClassName="mb-0"
          />
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={addProduct}
            disabled={!draft.productId || !draft.productUnitId || !Number.isInteger(Number(draft.quantity)) || Number(draft.quantity) <= 0 || draft.unitCost === ""} className="mt-3">
            Add Product
          </Button>
          {draftError && <p className="mt-2 text-sm text-rose-700" role="alert">{draftError}</p>}
        </div>

        <div>
          <h3 className="font-semibold text-slate-800">Product Lines ({items.length})</h3>
          {!items.length ? <p className="mt-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-500">No products added yet.</p> : (
            <div className="mt-2 space-y-3">
              {items.map((item) => {
                const units = (unitsByProduct[item.productId] || []).filter((unit) => unit.isPurchaseUnit);
                const product = products.find((candidate) => Number(candidate.productId) === item.productId);
                const lineError = !Number.isInteger(Number(item.quantity)) || Number(item.quantity) <= 0 || Number(item.quantity) > 2147483647
                  ? "Quantity must be a positive whole number within the supported limit."
                  : !Number.isFinite(Number(item.unitCost)) || Number(item.unitCost) < 0 || Number(item.unitCost) > 9999999999.99
                    || Math.abs(Number(item.unitCost) * 100 - Math.round(Number(item.unitCost) * 100)) > 0.000001
                    ? "Unit cost must be non-negative and use no more than two decimal places."
                    : "";
                return <div key={item.key} className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
                  <div className="sm:col-span-2 flex items-center justify-between">
                    <span className="font-medium">{product?.productName || "Product"}</span>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setItems((current) => current.filter((line) => line.key !== item.key))}>Remove</Button>
                  </div>
                  <Select label="Purchase Unit" value={item.productUnitId}
                    onChange={(event) => updateItem(item.key, { productUnitId: Number(event.target.value) })}
                    options={units.map((unit) => ({ value: unit.productUnitId, label: unit.unitName }))} containerClassName="mb-0" />
                  <Input label="Expected Quantity" type="number" min="1" step="1" value={item.quantity}
                    onChange={(event) => updateItem(item.key, { quantity: Number(event.target.value) })} containerClassName="mb-0" />
                  <Input label="Unit Cost (MMK)" type="number" min="0" step="0.01" value={item.unitCost}
                    onChange={(event) => updateItem(item.key, { unitCost: event.target.value === "" ? "" : Number(event.target.value) })} containerClassName="mb-0" />
                  <Input label="Line Notes (optional)" value={item.lineNotes || ""} maxLength={500}
                    onChange={(event) => updateItem(item.key, { lineNotes: event.target.value })} containerClassName="mb-0" />
                  <p className="self-end text-sm text-slate-600">Line Subtotal: <strong>{(Number(item.quantity) * Number(item.unitCost || 0)).toFixed(2)} MMK</strong></p>
                  {lineError && <p className="sm:col-span-2 text-sm text-rose-700" role="alert">{lineError}</p>}
                </div>;
              })}
            </div>
          )}
          <p className="mt-3 text-right font-semibold text-slate-900">Grand Total: {grandTotal.toFixed(2)} MMK</p>
        </div>

        <label className="block text-sm font-medium text-slate-700">
          Notes
            <textarea
            value={formData.notes}
            onChange={(event) => setFormData({ ...formData, notes: event.target.value })}
            className="input mt-1"
            rows="2"
              maxLength={500}
              placeholder="Optional notes (500 characters maximum)"
          />
        </label>
      </form>
    </Modal>
  );
}

function AllocationModal({ receipt, onClose, onSave, warehouses }) {
  const { pending, error, run } = useAsyncSubmit();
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
      destinationType: "Warehouse",
      warehouseId: Number(destinationId),
      customerId: null,
      quantity: Number(quantity),
    }));
  }

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      closeDisabled={pending}
      title="Allocate Received Product"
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

        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Direct customer delivery is temporarily unavailable. The current workflow cannot safely link a receiving allocation to an existing order or new sale and its delivery record.
        </p>

        <Select
          label="Warehouse"
          value={destinationId}
          onChange={(event) => setDestinationId(event.target.value)}
          options={warehouses.map((item) => ({ value: item.warehouseId, label: item.warehouseName }))}
          placeholder="Select warehouse"
          required
          containerClassName="mb-0"
        />

        <Input
          label="Quantity"
          type="number"
          min="1"
          step="1"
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

function historyQuantitySummary(entry, lines) {
  let quantities = entry.receivedQuantities;
  if (typeof quantities === "string") {
    try { quantities = JSON.parse(quantities); } catch { return ""; }
  }
  if (!Array.isArray(quantities)) return "";
  return quantities.map((item) => {
    const line = lines.find((candidate) => Number(candidate.receiptId) === Number(item.receiptId));
    return `${line?.productName || "Product"}: ${item.receivedQuantity}`;
  }).join(", ");
}

function ReceiptDetailModal({ batch, onClose, onAllocate, onStatusChange }) {
  const { pending, error, run } = useAsyncSubmit();
  const [confirmStatus, setConfirmStatus] = useState("Partially Received");
  const [receivedDraft, setReceivedDraft] = useState({});
  const [shopArrivalDate, setShopArrivalDate] = useState(() => new Date().toISOString().slice(0, 10));
  if (!batch) return null;

  function submitReceiving(event) {
    event.preventDefault();
    run(() => onStatusChange(batch, {
      status: confirmStatus,
      shopArrivalDate,
      items: (batch.lines || []).map((line) => ({
        receiptId: Number(line.receiptId),
        receivedQuantity: Number(receivedDraft[line.receiptId] ?? (confirmStatus === "Received" ? line.expectedQuantity : line.quantity)),
      })),
    }));
  }

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={`Goods Receipt ${batch.receiptReference}`}
      size="3xl"
    >
      <div className="grid gap-2 text-sm">
        <p><span className="font-medium">Supplier:</span> {batch.supplierName}</p>
        <p><span className="font-medium">Cargo arrival at gate:</span> {batch.cargoArrivalDate ? new Date(batch.cargoArrivalDate).toLocaleDateString() : new Date(batch.receivedDate).toLocaleDateString()}</p>
        {batch.shopArrivalDate && <p><span className="font-medium">Actual shop arrival:</span> {new Date(batch.shopArrivalDate).toLocaleString()}</p>}
        <p><span className="font-medium">Receiving status:</span> <StatusBadge status={batch.receivingStatus || "Received"} /></p>
        <p><span className="font-medium">Allocation status:</span> <StatusBadge status={batch.status} /></p>
        {batch.cargoGateName && <p><span className="font-medium">Cargo gate:</span> {batch.cargoGateName}{batch.cargoGateReference ? ` · Ref ${batch.cargoGateReference}` : ""}</p>}
        {batch.transportationMethod && <p><span className="font-medium">Transportation:</span> {batch.transportationMethod}{batch.transportationDate ? ` · ${new Date(batch.transportationDate).toLocaleString()}` : ""}{batch.transportationCost != null ? ` · ${Number(batch.transportationCost).toFixed(2)} MMK` : ""}</p>}
        {batch.vehicleInformation && <p><span className="font-medium">Vehicle information:</span> {batch.vehicleInformation}</p>}
        {batch.transportationNotes && <p><span className="font-medium">Transportation notes:</span> {batch.transportationNotes}</p>}
        {batch.confirmedAt && <p><span className="font-medium">Last confirmation:</span> {batch.confirmedByName || "Owner"} · {new Date(batch.confirmedAt).toLocaleString()}</p>}
        <p><span className="font-medium">Received by:</span> {batch.receivedByName}</p>
        {batch.notes && <p><span className="font-medium">Notes:</span> {batch.notes}</p>}
        <p><span className="font-medium">Total products:</span> {batch.totalProducts}</p>
        <p><span className="font-medium">Grand total:</span> {Number(batch.grandTotal).toFixed(2)} MMK</p>
      </div>

      <div className="mt-4 overflow-x-auto">
        <h4 className="font-semibold text-slate-800">Received Products</h4>
        <table className="mt-2 w-full min-w-[720px] text-left text-sm">
          <thead className="bg-slate-50">
            <tr>
              <th className="px-3 py-2">Product</th>
              <th className="px-3 py-2">Received / Expected</th>
              <th className="px-3 py-2">Unit Cost</th>
              <th className="px-3 py-2">Expected Subtotal</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Action</th>
            </tr>
          </thead>
          <tbody>
            {(batch.lines || []).map((line) => (
              <tr key={line.receiptId} className="border-t border-slate-200">
                <td className="px-3 py-2">{line.productName}{line.lineNotes && <div className="text-xs text-slate-500">{line.lineNotes}</div>}</td>
                <td className="px-3 py-2">{line.quantity} / {line.expectedQuantity ?? line.quantity} {line.purchaseUnit}</td>
                <td className="px-3 py-2">{Number(line.unitCost).toFixed(2)} MMK</td>
                <td className="px-3 py-2">{Number(line.expectedLineSubtotal ?? line.lineSubtotal).toFixed(2)} MMK</td>
                <td className="px-3 py-2"><StatusBadge status={batch.receivingStatus || line.status} /></td>
                <td className="px-3 py-2">{["Received", "Partially Received"].includes(batch.receivingStatus || "Received") && Number(line.quantity) > Number((line.allocations || []).reduce((sum, allocation) => sum + Number(allocation.quantity), 0)) && <Button variant="secondary" size="sm" onClick={() => onAllocate(line)}>Allocate</Button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {batch.batchId && batch.receivingStatus === "Awaiting Collection" && (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="text-sm text-amber-900">Goods are waiting at {batch.cargoGateName || "the cargo gate"}. They are not yet confirmed at the shop and cannot be allocated to inventory.</p>
          <Button variant="primary" size="sm" className="mt-3" disabled={pending}
            onClick={() => run(() => onStatusChange(batch, { status: "In Transit" }))}>Mark In Transit</Button>
          {error && <p className="mt-2 text-sm text-rose-700">{error}</p>}
        </div>
      )}

      {batch.batchId && batch.receivingStatus === "Partially Received" && (
        <div className="mt-4 rounded-lg border border-sky-200 bg-sky-50 p-3">
          <p className="text-sm text-sky-900">Some expected goods remain in transit. Mark the next leg in transit when collection resumes.</p>
          <Button variant="secondary" size="sm" className="mt-3" disabled={pending}
            onClick={() => run(() => onStatusChange(batch, { status: "In Transit" }))}>Continue In Transit</Button>
          {error && <p className="mt-2 text-sm text-rose-700">{error}</p>}
        </div>
      )}

      {batch.batchId && ["In Transit", "Partially Received"].includes(batch.receivingStatus) && (
        <form className="mt-4 space-y-3 rounded-lg border border-slate-200 p-3" onSubmit={submitReceiving}>
          <h4 className="font-semibold text-slate-800">Confirm Goods at Shop</h4>
          <p className="text-sm text-slate-600">Enter cumulative quantities physically received at the shop. This does not add warehouse stock; allocate stock separately after confirmation.</p>
          <Select label="Receiving Status" value={confirmStatus} onChange={(event) => {
            setConfirmStatus(event.target.value);
            if (event.target.value === "Received") setReceivedDraft(Object.fromEntries((batch.lines || []).map((line) => [line.receiptId, Number(line.expectedQuantity ?? line.quantity)])));
          }} options={[
            { value: "Partially Received", label: "Partially Received" },
            { value: "Received", label: "Received (all expected goods)" },
          ]} containerClassName="mb-0" />
          <Input label="Actual Shop Arrival Date" type="date" value={shopArrivalDate}
            onChange={(event) => setShopArrivalDate(event.target.value)} required containerClassName="mb-0" />
          {(batch.lines || []).map((line) => (
            <Input key={line.receiptId} label={`${line.productName}: received to date (expected ${line.expectedQuantity ?? line.quantity} ${line.purchaseUnit})`}
              type="number" min={line.quantity} max={line.expectedQuantity ?? line.quantity} step="1"
              value={receivedDraft[line.receiptId] ?? (confirmStatus === "Received" ? line.expectedQuantity : line.quantity)}
              onChange={(event) => setReceivedDraft((current) => ({ ...current, [line.receiptId]: event.target.value }))}
              required containerClassName="mb-0" />
          ))}
          {error && <Alert type="error">{error}</Alert>}
          <Button type="submit" variant="primary" size="sm" loading={pending} disabled={pending || !shopArrivalDate}>
            {pending ? "Confirming..." : "Save Shop Receiving Confirmation"}
          </Button>
        </form>
      )}

      {(batch.lines || []).some((line) => line.allocations?.length) && (
        <div className="mt-4">
          <h4 className="font-semibold text-slate-800">Allocations</h4>
          <table className="mt-2 w-full text-left text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-3 py-2">Product</th>
                <th className="px-3 py-2">Destination</th>
                <th className="px-3 py-2">Detail</th>
                <th className="px-3 py-2">Quantity</th>
                <th className="px-3 py-2">Date</th>
              </tr>
            </thead>
            <tbody>
              {(batch.lines || []).flatMap((line) => (line.allocations || []).map((allocation) => (
                <tr key={allocation.allocationId}>
                  <td className="px-3 py-2">{line.productName}</td>
                  <td className="px-3 py-2">{String(allocation.destinationType).toLowerCase() === "customer" ? "Legacy customer allocation (unlinked)" : allocation.destinationType}</td>
                  <td className="px-3 py-2">{allocation.warehouseName || allocation.customerName}</td>
                  <td className="px-3 py-2">{allocation.quantity}</td>
                  <td className="px-3 py-2">{new Date(allocation.allocatedDate).toLocaleDateString()}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      )}

      {(batch.statusHistory || []).length > 0 && (
        <section className="mt-4">
          <h4 className="font-semibold text-slate-800">Receiving History</h4>
          <ol className="mt-2 space-y-2">
            {batch.statusHistory.map((entry) => (
              <li key={entry.statusHistoryId} className="rounded-lg bg-slate-50 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={entry.fromStatus} />
                  <span aria-hidden="true">→</span>
                  <StatusBadge status={entry.toStatus} />
                  <span className="text-slate-500">{new Date(entry.changedAt).toLocaleString()} · {entry.changedByName}</span>
                </div>
                {entry.transportationDate && <p className="mt-1 text-slate-600">Transport started: {new Date(entry.transportationDate).toLocaleString()}</p>}
                {entry.shopArrivalDate && <p className="mt-1 text-slate-600">Shop arrival: {new Date(entry.shopArrivalDate).toLocaleString()}</p>}
                {historyQuantitySummary(entry, batch.lines || []) && <p className="mt-1 text-slate-600">Cumulative received: {historyQuantitySummary(entry, batch.lines || [])}</p>}
              </li>
            ))}
          </ol>
        </section>
      )}
    </Modal>
  );
}

export default function GoodsReceivingPage() {
  const allocationKeyRef = useRef(null);
  const receiptKeyRef = useRef(null);
  const [receipts, setReceipts] = useState([]);
  const [batches, setBatches] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [unitsByProduct, setUnitsByProduct] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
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

    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (search) params.set("search", search);
    apiRequest(`/goods-receipts?${params.toString()}`)
      .then((data) => { if (active) { setReceipts(data.receipts || []); setBatches(data.batches || []); } })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [statusFilter, search]);

  async function saveReceipt(formData) {
    const payload = {
      supplierId: Number(formData.supplierId),
      receivedDate: formData.cargoArrivalDate,
      cargoGateName: formData.cargoGateName,
      cargoGateReference: formData.cargoGateReference || null,
      cargoArrivalDate: formData.cargoArrivalDate,
      transportationMethod: formData.transportationMethod,
      transportationDate: formData.transportationDate || null,
      transportationCost: formData.transportationCost === "" ? null : Number(formData.transportationCost),
      vehicleInformation: formData.vehicleInformation || null,
      transportationNotes: formData.transportationNotes || null,
      items: formData.items.map((item) => ({
        productId: Number(item.productId),
        quantity: Number(item.quantity),
        productUnitId: Number(item.productUnitId),
        unitCost: Number(item.unitCost),
        lineNotes: item.lineNotes || null,
      })),
      notes: formData.notes || null,
    };
    const receiptScope = "goods-receipt-create";
    const idempotencyKey = checkoutIdempotencyKey(receiptKeyRef, payload, receiptScope);
    const saved = await apiRequest("/goods-receipts", {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(payload),
    });
    clearCheckoutIdempotencyKey(receiptKeyRef, receiptScope);
    setMessage(`Cargo receipt ${saved.batch?.receiptReference || "created"} saved. Status: ${saved.batch?.receivingStatus || "Received"}.`);
    setModalMode(null);
    setSelectedReceipt(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (search) params.set("search", search);
      const data = await apiRequest(`/goods-receipts?${params.toString()}`);
      setReceipts(data.receipts || []);
      setBatches(data.batches || []);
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
      setReceipts(data.receipts || []);
      setBatches(data.batches || []);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function updateReceivingStatus(batch, update) {
    const receiptId = batch.lines?.[0]?.receiptId;
    if (!receiptId) throw new Error("This receipt has no line reference.");
    await apiRequest(`/goods-receipts/${receiptId}/status`, {
      method: "PATCH",
      body: JSON.stringify(update),
    });
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (search) params.set("search", search);
    const [list, detail] = await Promise.all([
      apiRequest(`/goods-receipts?${params.toString()}`),
      apiRequest(`/goods-receipts/${receiptId}`),
    ]);
    setReceipts(list.receipts || []);
    setBatches(list.batches || []);
    setSelectedReceipt(detail.batch || null);
    setMessage(`Receiving status updated to ${update.status}.`);
  }

  async function viewReceipt(receiptId) {
    try {
      const data = await apiRequest(`/goods-receipts/${receiptId}`);
      setSelectedReceipt(data.batch || { ...data.receipt, lines: data.lines || [data.receipt], receiptReference: `GR-${String(receiptId).padStart(6, "0")}` });
      setModalMode("view");
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  const visibleBatches = batches.length ? batches : receipts.map((receipt) => ({
    batchId: null,
    receiptReference: `GR-${String(receipt.receiptId).padStart(6, "0")}`,
    supplierName: receipt.supplierName,
    receivedDate: receipt.receivedDate,
    receivedByName: receipt.receivedByName,
    totalProducts: 1,
    grandTotal: Number(receipt.expectedQuantity ?? receipt.quantity) * Number(receipt.unitCost),
    status: receipt.status,
    lines: [receipt],
  }));
  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(visibleBatches.length / pageSize));
  const pageBatches = visibleBatches.slice((page - 1) * pageSize, page * pageSize);

  return (
    <section>
      <PageHeader
        title="Goods Receiving"
        description="Track supplier cargo from the gate to shop receiving, then allocate confirmed goods to warehouses."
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
          onChange={(event) => { setSearch(event.target.value); setPage(1); }}
          placeholder="Search supplier or product name"
          containerClassName="mb-0"
        />
        <Select
          value={statusFilter}
          onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}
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
            .then((data) => { setReceipts(data.receipts || []); setBatches(data.batches || []); })
            .catch((requestError) => setError(requestError.message))
            .finally(() => setLoading(false));
        }} className="h-11 self-end">
          Refresh
        </Button>
      </div>

      <div className="mt-6 overflow-x-auto rounded-xl bg-white shadow">
        {loading && <LoadingState text="Loading receipts..." />}
        {!loading && visibleBatches.length === 0 && <EmptyState title="No goods receipts found" description="No goods have been received yet." />}
        {!loading && visibleBatches.length > 0 && (
          <table className="w-full min-w-[900px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr>
                <th className="px-6 py-4">Receipt</th>
                <th className="px-6 py-4">Supplier</th>
              <th className="px-6 py-4">Product Lines</th>
                <th className="px-6 py-4">Expected Purchase Total</th>
                <th className="px-6 py-4">Cargo Arrival</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-700">
              {pageBatches.map((batch) => (
                <tr key={batch.batchId || batch.receiptReference}>
                  <td className="px-6 py-4 font-medium">{batch.receiptReference}</td>
                  <td className="px-6 py-4">{batch.supplierName}</td>
                  <td className="px-6 py-4">{batch.totalProducts} · {(batch.lines || []).slice(0, 2).map((line) => line.productName).join(", ")}{batch.totalProducts > 2 ? "…" : ""}</td>
                  <td className="px-6 py-4">{Number(batch.grandTotal).toFixed(2)} MMK</td>
                  <td className="px-6 py-4">{new Date(batch.receivedDate).toLocaleDateString()}</td>
                  <td className="px-6 py-4"><div className="space-y-1"><StatusBadge status={batch.receivingStatus || "Received"} /><StatusBadge status={batch.status} /></div></td>
                   <td className="px-6 py-4">
                     <Button variant="ghost" size="sm" onClick={() => viewReceipt(batch.lines?.[0]?.receiptId)}>View</Button>
                   </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {!loading && visibleBatches.length > pageSize && <div className="mt-4 flex items-center justify-end gap-3 text-sm">
        <span>Page {page} of {totalPages}</span>
        <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</Button>
        <Button variant="secondary" size="sm" disabled={page >= totalPages} onClick={() => setPage((current) => current + 1)}>Next</Button>
      </div>}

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
        />
      )}

      {modalMode === "view" && selectedReceipt && (
        <ReceiptDetailModal
          batch={selectedReceipt}
          onClose={() => { setModalMode(null); setSelectedReceipt(null); }}
          onAllocate={(line) => { setSelectedReceipt(line); setModalMode("allocation"); }}
          onStatusChange={updateReceivingStatus}
        />
      )}
    </section>
  );
}
