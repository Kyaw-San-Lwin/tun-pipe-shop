import { useState } from "react";
import { Button, Input, Modal, Select } from "../../components";

const reasons = [
  "Stocktake / Correction",
  "Damaged / Spoiled Goods",
  "Expired Goods",
  "Theft / Pilferage",
  "Return to Supplier",
  "Transfer Error",
  "Other",
];

export default function StockAdjustmentModal({ inventory, isOpen, onClose, onSave }) {
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState(reasons[0]);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  if (!inventory) return null;

  const currentQty = parseInt(inventory.quantity, 10) || 0;

  function validate() {
    const newQty = parseInt(quantity, 10);
    if (Number.isNaN(newQty)) {
      setError("Please enter a valid quantity.");
      return false;
    }
    if (newQty < 0) {
      setError("Quantity cannot be negative.");
      return false;
    }
    if (!Number.isInteger(newQty)) {
      setError("Quantity must be a whole number.");
      return false;
    }
    setError("");
    return true;
  }

  async function handleSubmit() {
    if (!validate()) return;

    const newQty = parseInt(quantity, 10);
    const change = newQty - currentQty;

    if (change === 0) {
      setError("No change in quantity. Enter a different value.");
      return;
    }

    setSubmitting(true);

    try {
      await onSave(inventory.inventoryId, {
        quantityDelta: change,
        reason: note || reason,
        movementType: "Adjustment",
      });
      setQuantity("");
      setReason(reasons[0]);
      setNote("");
    } catch (requestError) {
      setError(requestError.message || "Failed to adjust stock.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      closeDisabled={submitting}
      title={`Adjust stock: ${inventory.productName}`}
      size="md"
    >
      <div className="space-y-4">
        <div>
          <p className="text-sm text-slate-500">
            Warehouse:{" "}
            <span className="font-medium text-slate-700">{inventory.warehouseName}</span>
          </p>
          <p className="text-sm text-slate-500">
            Current quantity:{" "}
            <span className="font-medium text-slate-700">
              {currentQty} {inventory.unit}
          </span>
          </p>
          <p className="text-sm text-slate-500">
            Location:{" "}
            <span className="font-medium text-slate-700">{inventory.location || "—"}</span>
          </p>
        </div>

        <Input
          label="New quantity"
          type="number"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          min={0}
          step={1}
          error={error}
          required
        />

        <Select
          label="Reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          options={reasons.map((r) => ({ value: r, label: r }))}
        />

        {reason === "Other" && (
          <Input
            label="Note (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Describe the adjustment"
            maxLength={255}
          />
        )}

        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" onClick={handleSubmit} loading={submitting}>
            Adjust
          </Button>
        </div>
      </div>
    </Modal>
  );
}
