import { useState } from "react";
import { Alert, Button, Input, Modal, Select } from "../../components";

export default function StockTransferModal({ open, onClose, onSave, warehouses = [], product = null }) {
  const [fromWarehouseId, setFromWarehouseId] = useState("");
  const [toWarehouseId, setToWarehouseId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  function resetFields() {
    setFromWarehouseId("");
    setToWarehouseId("");
    setQuantity("");
    setNote("");
    setError("");
  }

  async function handleSubmit() {
    const fromId = Number(fromWarehouseId);
    const toId = Number(toWarehouseId);
    const qty = parseInt(quantity, 10);

    if (!fromId || fromId <= 0) {
      setError("Please select a source warehouse.");
      return;
    }
    if (!toId || toId <= 0) {
      setError("Please select a destination warehouse.");
      return;
    }
    if (fromId === toId) {
      setError("Source and destination warehouses must differ.");
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isInteger(qty)) {
      setError("Quantity must be a positive whole number.");
      return;
    }

    setSubmitting(true);
    setError("");

    try {
      await onSave({ fromWarehouseId: fromId, toWarehouseId: toId, quantity: qty, note });
      resetFields();
    } catch (requestError) {
      setError(requestError.message || "Failed to transfer stock.");
    } finally {
      setSubmitting(false);
    }
  }

  const availableWarehouses = warehouses.filter(
    (w) => String(w.warehouseId) !== String(fromWarehouseId)
  );

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      closeDisabled={submitting}
      title={`Transfer stock${product ? `: ${product.productName}` : ""}`}
      size="md"
    >
      <div className="space-y-4">
        <Select
          label="From warehouse"
          value={fromWarehouseId}
          onChange={(e) => setFromWarehouseId(e.target.value)}
          options={warehouses.map((w) => ({
            value: w.warehouseId,
            label: w.warehouseName,
          }))}
          placeholder="Select source warehouse"
        />
        <Select
          label="To warehouse"
          value={toWarehouseId}
          onChange={(e) => setToWarehouseId(e.target.value)}
          options={availableWarehouses.map((w) => ({
            value: w.warehouseId,
            label: w.warehouseName,
          }))}
          placeholder="Select destination"
          disabled={!fromWarehouseId}
        />
        <Input
          label="Quantity"
          type="number"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          min={1}
          step={1}
          required
        />
        <Input
          label="Note (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Reason or note for this transfer"
          maxLength={255}
        />
        {error && <Alert type="error">{error}</Alert>}
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
          <Button variant="secondary" size="sm" onClick={() => { resetFields(); onClose(); }} disabled={submitting}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" onClick={handleSubmit} loading={submitting}>
            Transfer
          </Button>
        </div>
      </div>
    </Modal>
  );
}
