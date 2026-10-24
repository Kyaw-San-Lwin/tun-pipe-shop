import { startTransition, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { apiRequest } from "../api/client";
import { Button, Modal, StatusBadge, Alert, LoadingState, ConfirmationDialog, Input, Select, PageHeader } from "../components";

const blankUnit = {
  unitName: "",
  unitType: "",
  conversionType: "Fixed",
  conversionFactor: "1",
  inventoryUnitsPerUnit: "",
  isPurchaseUnit: false,
  isSalesUnit: true,
  totalReorderLevel: "",
  mainShopReorderLevel: "",
  status: "Active",
};
const blankPricing = {
  productUnitId: "",
  pricingMethod: "Fixed",
  fixedPrice: "",
  markupValue: "",
  status: "Active",
};
const pricingMethods = ["Fixed", "WholesaleFixed", "Markup"];

function UnitModal({ unit, onClose, onSave }) {
  const [submitError, setSubmitError] = useState("");
  const [form, setForm] = useState(
    unit
      ? { ...unit, isPurchaseUnit: Boolean(unit.isPurchaseUnit), isSalesUnit: Boolean(unit.isSalesUnit) }
      : blankUnit,
  );

  async function submit(event) {
    event.preventDefault();
    setSubmitError("");
    try {
      await onSave({ ...form, conversionFactor: form.conversionType === "Fixed" ? Number(form.conversionFactor) : null,
        inventoryUnitsPerUnit: form.inventoryUnitsPerUnit === "" ? null : Number(form.inventoryUnitsPerUnit) });
    } catch (error) {
      setSubmitError(error.message);
    }
  }

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={unit ? "Edit Unit" : "Add Unit"}
      size="lg"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" form="unit-form">Save unit</Button>
        </>
      }
    >
      <form id="unit-form" onSubmit={submit} className="space-y-4">
        {submitError && <Alert type="error">{submitError}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Unit name"
            value={form.unitName}
            onChange={(event) => setForm({ ...form, unitName: event.target.value })}
            placeholder="Piece"
            required
            containerClassName="mb-0"
          />
          <Input
            label="Unit type"
            value={form.unitType}
            onChange={(event) => setForm({ ...form, unitType: event.target.value })}
            placeholder="Count"
            required
            containerClassName="mb-0"
          />
          <Select
            label="Conversion type"
            value={form.conversionType}
            onChange={(event) => setForm({ ...form, conversionType: event.target.value })}
            options={[{ value: "Fixed", label: "Fixed" }, { value: "Variable", label: "Variable" }]}
            containerClassName="mb-0"
          />
          {form.conversionType === "Fixed" && (
            <Input
              label="Conversion factor"
              type="number"
              min="0.0001"
              step="0.0001"
              value={form.conversionFactor}
              onChange={(event) => setForm({ ...form, conversionFactor: event.target.value })}
              required
              containerClassName="mb-0"
            />
          )}
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.isPurchaseUnit}
              onChange={(event) => setForm({ ...form, isPurchaseUnit: event.target.checked })}
            />
            <label className="text-sm font-medium text-slate-700 cursor-pointer">Purchase unit</label>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.isSalesUnit}
              onChange={(event) => setForm({ ...form, isSalesUnit: event.target.checked })}
            />
            <label className="text-sm font-medium text-slate-700 cursor-pointer">Sales unit</label>
          </div>
          <Input
            label="Total reorder level (optional)"
            type="number"
            min="0"
            value={form.totalReorderLevel}
            onChange={(event) => setForm({ ...form, totalReorderLevel: event.target.value })}
            placeholder="0"
            containerClassName="mb-0"
          />
          <Input
            label="Main shop reorder level (optional)"
            type="number"
            min="0"
            value={form.mainShopReorderLevel}
            onChange={(event) => setForm({ ...form, mainShopReorderLevel: event.target.value })}
            placeholder="0"
            containerClassName="mb-0"
          />
        </div>
      </form>
    </Modal>
  );
}

function PricingModal({ pricing, units, onClose, onSave }) {
  const [submitError, setSubmitError] = useState("");
  const [form, setForm] = useState(pricing ? { ...pricing } : blankPricing);

  async function submit(event) {
    event.preventDefault();
    setSubmitError("");
    const payload = {
      productUnitId: form.productUnitId,
      pricingMethod: form.pricingMethod,
      status: form.status,
    };
    if (form.pricingMethod === "Fixed" || form.pricingMethod === "WholesaleFixed") {
      payload.fixedPrice = Number(form.fixedPrice);
      payload.markupValue = null;
    } else {
      payload.fixedPrice = null;
      payload.markupValue = Number(form.markupValue);
    }
    try {
      await onSave(payload);
    } catch (error) {
      setSubmitError(error.message);
    }
  }

  const showPriceField = form.pricingMethod === "Fixed" || form.pricingMethod === "WholesaleFixed";

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={pricing ? "Edit Price" : "Add Price Rule"}
      size="lg"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" form="pricing-form">
            {pricing ? "Update price" : "Create price rule"}
          </Button>
        </>
      }
    >
      <form id="pricing-form" onSubmit={submit} className="space-y-4">
        {submitError && <Alert type="error">{submitError}</Alert>}
        <Select
          label="Sales unit"
          value={form.productUnitId}
          onChange={(event) => setForm({ ...form, productUnitId: event.target.value })}
          options={units.filter((unit) => unit.isSalesUnit).map((unit) => ({ value: unit.productUnitId, label: unit.unitName }))}
          placeholder="Select a sales unit"
          required
          containerClassName="mb-0"
        />
        <Select
          label="Pricing method"
          value={form.pricingMethod}
          onChange={(event) => setForm({ ...form, pricingMethod: event.target.value })}
          options={pricingMethods.map((method) => ({ value: method, label: method }))}
          containerClassName="mb-0"
        />
        {showPriceField ? (
          <Input
            label="Price (MMK)"
            type="number"
            min="0"
            step="0.01"
            value={form.fixedPrice}
            onChange={(event) => setForm({ ...form, fixedPrice: event.target.value })}
            required
            containerClassName="mb-0"
          />
        ) : (
          <Input
            label="Markup percentage"
            type="number"
            min="0"
            step="0.01"
            value={form.markupValue}
            onChange={(event) => setForm({ ...form, markupValue: event.target.value })}
            required
            containerClassName="mb-0"
          />
        )}
        <Input
          label="Inventory units per 1 of this unit"
          type="number"
          min="0.000001"
          step="0.000001"
          value={form.inventoryUnitsPerUnit ?? ""}
          onChange={(event) => setForm({ ...form, inventoryUnitsPerUnit: event.target.value })}
          placeholder="Leave blank until verified"
          containerClassName="mb-0"
        />
        <p className="text-xs text-slate-500 sm:col-span-2">
          Enter how many inventory units one of this purchase or sales unit represents. Example: if inventory is Pieces and one Box contains 120 Pieces, enter 120 for Box. The selected inventory unit is always 1.
        </p>
        <Select
          label="Status"
          value={form.status}
          onChange={(event) => setForm({ ...form, status: event.target.value })}
          options={[{ value: "Active", label: "Active" }, { value: "Inactive", label: "Inactive" }]}
          containerClassName="mb-0"
        />
      </form>
    </Modal>
  );
}

export default function ProductDetailsPage() {
  const { id } = useParams();
  const [product, setProduct] = useState(null);
  const [units, setUnits] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [pricingRules, setPricingRules] = useState([]);
  const [selected, setSelected] = useState(null);
  const [open, setOpen] = useState(false);
  const [pricingOpen, setPricingOpen] = useState(false);
  const [selectedPricing, setSelectedPricing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [inventoryTrackingStatus, setInventoryTrackingStatus] = useState("Unconfigured");
  const [inventoryUnitId, setInventoryUnitId] = useState("");
  const [confirmConfig, setConfirmConfig] = useState({ title: "", message: "", destructive: false, onConfirm: null });

  useEffect(() => {
    let active = true;
    startTransition(() => {
      setLoading(true);
      setError("");
      setProduct(null);
      setUnits([]);
      setInventory([]);
      setPricingRules([]);
    });
    Promise.all([
      apiRequest(`/products/${id}`),
      apiRequest(`/products/${id}/units`),
      apiRequest(`/products/${id}/inventory`),
      apiRequest(`/products/${id}/pricing`),
    ])
      .then(([productData, unitData, inventoryData, pricingData]) => {
        if (!active) return;
        setProduct(productData.product);
        setInventoryTrackingStatus(productData.product.inventoryTrackingStatus || "Unconfigured");
        setInventoryUnitId(productData.product.inventoryUnitId ? String(productData.product.inventoryUnitId) : "");
        setUnits((unitData.units || []).filter((unit) => Number(unit.productId) === Number(id)));
        setInventory((inventoryData.inventory || []).filter((item) => Number(item.productId) === Number(id)));
        setPricingRules((pricingData.pricingRules || []).filter((rule) => Number(rule.productId) === Number(id)));
      })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  async function refresh() {
    try {
      const [productData, unitData, inventoryData, pricingData] = await Promise.all([
        apiRequest(`/products/${id}`),
        apiRequest(`/products/${id}/units`),
        apiRequest(`/products/${id}/inventory`),
        apiRequest(`/products/${id}/pricing`),
      ]);
      setProduct(productData.product);
      setInventoryTrackingStatus(productData.product.inventoryTrackingStatus || "Unconfigured");
      setInventoryUnitId(productData.product.inventoryUnitId ? String(productData.product.inventoryUnitId) : "");
      setUnits((unitData.units || []).filter((unit) => Number(unit.productId) === Number(id)));
      setInventory((inventoryData.inventory || []).filter((item) => Number(item.productId) === Number(id)));
      setPricingRules((pricingData.pricingRules || []).filter((rule) => Number(rule.productId) === Number(id)));
    } catch (requestError) {
      setError(requestError.message);
      throw requestError;
    }
  }

  async function save(form) {
    try {
      await apiRequest(selected ? `/products/units/${selected.productUnitId}` : `/products/${id}/units`, { method: selected ? "PUT" : "POST", body: JSON.stringify(form) });
      setOpen(false);
      setSelected(null);
      await refresh();
    } catch (requestError) {
      setError(requestError.message);
      throw requestError;
    }
  }

  async function saveInventoryPolicy(event) {
    event.preventDefault();
    setError("");
    try {
      await apiRequest(`/products/${id}/inventory-policy`, {
        method: "PUT",
        body: JSON.stringify({
          inventoryTrackingStatus: inventoryTrackingStatus === "Untracked" ? "Untracked" : "Tracked",
          inventoryUnitId: inventoryUnitId || null,
        }),
      });
      await refresh();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function savePricing(form) {
    try {
      await apiRequest(selectedPricing ? `/pricing-rules/${selectedPricing.pricingRuleId}` : `/products/${id}/pricing`, {
        method: selectedPricing ? "PUT" : "POST",
        body: JSON.stringify(form),
      });
      setPricingOpen(false);
      setSelectedPricing(null);
      await refresh();
    } catch (requestError) {
      setError(requestError.message);
      throw requestError;
    }
  }

  async function toggle(unit) {
    const status = unit.status === "Active" ? "Inactive" : "Active";
    setConfirmConfig({
      title: `${status === "Inactive" ? "Deactivate" : "Activate"} ${unit.unitName}?`,
      destructive: status === "Inactive",
      onConfirm: async () => {
        try {
          await apiRequest(`/products/units/${unit.productUnitId}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
          await refresh();
        } catch (requestError) {
          setError(requestError.message);
        }
      },
    });
    setConfirmOpen(true);
  }

  function removeUnit(unit) {
    setConfirmConfig({
      title: `Delete ${unit.unitName}?`,
      message: "A unit used by stock or transaction records cannot be deleted. Deactivate it instead to preserve its history.",
      destructive: true,
      onConfirm: async () => {
        try {
          await apiRequest(`/products/units/${unit.productUnitId}`, { method: "DELETE" });
          await refresh();
        } catch (requestError) {
          setError(requestError.message);
        }
      },
    });
    setConfirmOpen(true);
  }

  async function togglePricing(rule) {
    const status = rule.status === "Active" ? "Inactive" : "Active";
    setConfirmConfig({
      title: `${status === "Inactive" ? "Deactivate" : "Activate"} this ${rule.pricingMethod} price for ${rule.salesUnit}?`,
      destructive: status === "Inactive",
      onConfirm: async () => {
        try {
          await apiRequest(`/pricing-rules/${rule.pricingRuleId}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
          await refresh();
        } catch (requestError) {
          setError(requestError.message);
        }
      },
    });
    setConfirmOpen(true);
  }

  function removePricing(rule) {
    setConfirmConfig({
      title: `Delete the ${pricingLabel(rule)} price for ${rule.salesUnit}?`,
      message: "This permanently removes the pricing rule. Completed sales keep their recorded prices.",
      destructive: true,
      onConfirm: async () => {
        try {
          await apiRequest(`/pricing-rules/${rule.pricingRuleId}`, { method: "DELETE" });
          await refresh();
        } catch (requestError) {
          setError(requestError.message);
        }
      },
    });
    setConfirmOpen(true);
  }

  function closeConfirm() {
    setConfirmOpen(false);
  }

  function handleConfirm() {
    if (confirmConfig.onConfirm) confirmConfig.onConfirm();
    closeConfirm();
  }

  function formatPrice(value) {
    if (value === null || value === undefined) return "—";
    return `${Number(value).toLocaleString("en-MM")} MMK`;
  }

  function pricingLabel(rule) {
    if (rule.pricingMethod === "Fixed") return "Retail";
    if (rule.pricingMethod === "WholesaleFixed") return "Wholesale";
    if (rule.pricingMethod === "Markup") return "Markup";
    return rule.pricingMethod;
  }

  return (
    <section>
      {loading && <LoadingState text="Loading product..." className="mt-6" />}
      {error && <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">{error}</Alert>}
      {product && (
        <>
          <PageHeader
            title={product.productName}
            description={product.description || "No description provided."}
          >
            <Button type="button" variant="primary" onClick={() => { setSelected(null); setOpen(true); }}>
              + Add Unit
            </Button>
          </PageHeader>
          <p className="mt-2 text-sm text-slate-500">Category: {product.categoryName} · <StatusBadge status={product.status} /></p>

          <article className="mt-6 rounded-xl bg-white p-5 shadow">
            <h3 className="text-lg font-semibold text-slate-800">Inventory settings</h3>
            <p className="mt-1 text-sm text-slate-600">Choose one authoritative stock unit. Sales and purchase units stay separate; each needs a verified conversion before it can affect stock.</p>
            {product.inventoryTrackingStatus === "Unconfigured" && (
              <Alert type="warning" className="mt-4">Legacy inventory units are still shown from their actual records. Configure tracking only after checking the current balances.</Alert>
            )}
            <form onSubmit={saveInventoryPolicy} className="mt-4 grid gap-4 sm:grid-cols-[minmax(200px,1fr)_minmax(200px,1fr)_auto] sm:items-end">
              <Select
                label="Inventory tracking"
                value={inventoryTrackingStatus === "Untracked" ? "Untracked" : "Tracked"}
                onChange={(event) => setInventoryTrackingStatus(event.target.value)}
                options={[{ value: "Tracked", label: "Track stock" }, { value: "Untracked", label: "Do not track stock" }]}
                containerClassName="mb-0"
              />
              {inventoryTrackingStatus !== "Untracked" && (
                <Select
                  label="Inventory unit"
                  value={inventoryUnitId}
                  onChange={(event) => setInventoryUnitId(event.target.value)}
                  options={units.filter((unit) => unit.status === "Active").map((unit) => ({ value: unit.productUnitId, label: unit.unitName }))}
                  placeholder="Select inventory unit"
                  required
                  containerClassName="mb-0"
                />
              )}
              <Button type="submit" variant="primary">Save inventory settings</Button>
            </form>
            {product.inventoryTrackingStatus === "Untracked" && <p className="mt-3 text-sm text-slate-600">Stock quantities are not maintained for this product. Historical movements remain available.</p>}
          </article>

          <article className="mt-8 rounded-xl bg-white p-6 shadow">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-800">Product units</h3>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[750px] text-left">
                <thead className="bg-slate-50 text-sm text-slate-600">
                  <tr>
                    <th className="px-6 py-4">Unit</th>
                    <th className="px-6 py-4">Type</th>
                    <th className="px-6 py-4">Conversion</th>
                    <th className="px-6 py-4">Use</th>
                    <th className="px-6 py-4">Status</th>
                    <th className="px-6 py-4">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {units.length === 0 && (
                    <tr>
                      <td colSpan="6" className="px-6 py-8 text-center text-slate-500">No units defined for this product.</td>
                    </tr>
                  )}
                  {units.map((unit) => (
                    <tr key={unit.productUnitId}>
                      <td className="px-6 py-4 font-medium">{unit.unitName}</td>
                      <td className="px-6 py-4">{unit.unitType}</td>
                      <td className="px-6 py-4">{unit.conversionType === "Fixed" ? unit.conversionFactor : "Variable"}</td>
                      <td className="px-6 py-4">{unit.isPurchaseUnit ? "Purchase " : ""}{unit.isSalesUnit ? "Sales" : ""}</td>
                      <td className="px-6 py-4"><StatusBadge status={unit.status} /></td>
                       <td className="px-6 py-4">
                         <div className="flex flex-wrap items-center gap-2">
                           <Button variant="outline" size="sm" onClick={() => { setSelected(unit); setOpen(true); }}>Edit</Button>
                           <Button variant={unit.status === "Active" ? "warning" : "success"} size="sm" onClick={() => toggle(unit)}>{unit.status === "Active" ? "Deactivate" : "Activate"}</Button>
                           <Button variant="destructive" size="sm" onClick={() => removeUnit(unit)}>Delete</Button>
                         </div>
                       </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>

          <article className="mt-8 rounded-xl bg-white p-6 shadow">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-800">Pricing rules</h3>
              <Button type="button" variant="primary" size="sm" onClick={() => { setSelectedPricing(null); setPricingOpen(true); }}>
                + Add Price Rule
              </Button>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[700px] text-left">
                <thead className="bg-slate-50 text-sm text-slate-600">
                  <tr>
                    <th className="px-6 py-4">Sales Unit</th>
                    <th className="px-6 py-4">Type</th>
                    <th className="px-6 py-4">Price</th>
                    <th className="px-6 py-4">Markup</th>
                    <th className="px-6 py-4">Status</th>
                    <th className="px-6 py-4">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {pricingRules.length === 0 && (
                    <tr>
                      <td colSpan="6" className="px-6 py-8 text-center text-slate-500">No pricing rules defined for this product.</td>
                    </tr>
                  )}
                  {pricingRules.map((rule) => (
                    <tr key={rule.pricingRuleId}>
                      <td className="px-6 py-4">{rule.salesUnit}</td>
                      <td className="px-6 py-4">{pricingLabel(rule)}</td>
                      <td className="px-6 py-4">{formatPrice(rule.fixedPrice)}</td>
                      <td className="px-6 py-4">{rule.markupValue ? `${Number(rule.markupValue).toLocaleString("en-MM")}%` : "—"}</td>
                      <td className="px-6 py-4"><StatusBadge status={rule.status} /></td>
                       <td className="px-6 py-4">
                         <div className="flex flex-wrap items-center gap-2">
                           <Button variant="outline" size="sm" onClick={() => { setSelectedPricing(rule); setPricingOpen(true); }}>Edit</Button>
                           <Button variant={rule.status === "Active" ? "warning" : "success"} size="sm" onClick={() => togglePricing(rule)}>{rule.status === "Active" ? "Deactivate" : "Activate"}</Button>
                           <Button variant="destructive" size="sm" onClick={() => removePricing(rule)}>Delete</Button>
                         </div>
                       </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>

          <article className="mt-8 rounded-xl bg-white p-6 shadow">
            <h3 className="text-lg font-semibold text-slate-800">Stock by warehouse</h3>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[650px] text-left">
                <thead className="bg-slate-50 text-sm text-slate-600">
                  <tr>
                    <th className="px-6 py-4">Warehouse</th>
                    <th className="px-6 py-4">Unit</th>
                    <th className="px-6 py-4">Quantity</th>
                    <th className="px-6 py-4">Reorder level</th>
                    <th className="px-6 py-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {inventory.length === 0 && (
                    <tr>
                      <td colSpan="5" className="px-6 py-8 text-center text-slate-500">No stock records yet. Add stock from the Inventory page.</td>
                    </tr>
                  )}
                  {inventory.map((item) => (
                    <tr key={item.inventoryId}>
                      <td className="px-6 py-4">{item.warehouseName}</td>
                      <td className="px-6 py-4">{item.unit}</td>
                      <td className="px-6 py-4">{Number(item.quantity).toLocaleString("en-MM")}</td>
                      <td className="px-6 py-4">{Number(item.reorderLevel).toLocaleString("en-MM")}</td>
                      <td className="px-6 py-4"><StatusBadge status={item.stockStatus} type="availability" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}

      {open && <UnitModal unit={selected} onClose={() => { setOpen(false); setSelected(null); }} onSave={save} />}
      {pricingOpen && (
        <PricingModal
          pricing={selectedPricing}
          units={units}
          onClose={() => { setPricingOpen(false); setSelectedPricing(null); }}
          onSave={savePricing}
        />
      )}

      <ConfirmationDialog
        isOpen={confirmOpen}
        onClose={closeConfirm}
        onConfirm={handleConfirm}
        title={confirmConfig.title}
        message={confirmConfig.message}
        destructive={confirmConfig.destructive}
      />
    </section>
  );
}
