import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/client";
import {
  Button, Alert, LoadingState, EmptyState, Input, Select, StatusBadge, PageHeader, Modal,
} from "../components";
import useSalesCatalog from "../hooks/useSalesCatalog";
import {
  aggregateAvailabilityByUnit, formatCurrency, formatSaleReference, getSaleDetailPath, getSalesUnits,
  parseNumber, resolveUnitPrice, formatNumber, totalAvailableForUnit, stockStatusForQuantity,
} from "../utils/salesHelpers";

const blankLine = { productId: "", productUnitId: "", quantity: "1", unitPrice: "", stock: null };

function ProcurementModal({ product, products, isOpen, onClose, onSave }) {
  const [quantity, setQuantity] = useState("");
  const [externalSource, setExternalSource] = useState("");
  const [sellingPrice, setSellingPrice] = useState("");

  if (!product) return null;

  const productName = products.find((p) => p.productId === Number(product.productId))?.productName || `Product #${product.productId}`;

  function submit(event) {
    event.preventDefault();
    onSave({
      productId: Number(product.productId),
      quantity: parseNumber(quantity),
      procurementType: "Customer Order",
      externalSource: externalSource.trim() || null,
      sellingPrice: sellingPrice ? parseNumber(sellingPrice) : null,
    });
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Request Stock from External Source"
      size="md"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" form="procurement-form">Create Request</Button>
        </>
      }
    >
      <form id="procurement-form" onSubmit={submit} className="space-y-4">
        <Input label="Product" value={productName} disabled containerClassName="mb-0" />
        <Input
          label="Quantity to request"
          type="number"
          min="0.001"
          step="0.001"
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
          required
          containerClassName="mb-0"
        />
        <Input
          label="External source / supplier"
          value={externalSource}
          onChange={(event) => setExternalSource(event.target.value)}
          placeholder="e.g. ABC Pipes Ltd."
          containerClassName="mb-0"
        />
        <Input
          label="Expected selling price (MMK)"
          type="number"
          min="0"
          step="0.01"
          value={sellingPrice}
          onChange={(event) => setSellingPrice(event.target.value)}
          placeholder="Leave blank to use existing price"
          containerClassName="mb-0"
        />
        <p className="text-xs text-slate-500">
          This posts to External Procurement (Customer Order). Use the dedicated Operations pages to
          receive and fulfil stock.
        </p>
      </form>
    </Modal>
  );
}

export default function RetailSalesPage() {
   const {
    products, unitsByProduct, pricingByProduct, loading: catalogLoading, error: catalogError,
    fetchAvailability, getAvailability,
  } = useSalesCatalog();

  const [lines, setLines] = useState([blankLine]);
  const [notes, setNotes] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [completedSale, setCompletedSale] = useState(null);
  const [tendered, setTendered] = useState("");
  const [discount, setDiscount] = useState("");
  const [procurementProduct, setProcurementProduct] = useState(null);  const filteredProducts = useMemo(
    () => products.filter((product) => product.productName.toLowerCase().includes(searchTerm.toLowerCase())),
    [products, searchTerm],
  );

  async function addProduct(productId) {
    const already = lines.find((line) => Number(line.productId) === Number(productId));
    if (already) {
      setLines((current) => current.map((line) => (
        Number(line.productId) === Number(productId) ? { ...line, quantity: String(parseNumber(line.quantity) + 1) } : line
      )));
      return;
    }
    const units = getSalesUnits(unitsByProduct[Number(productId)] || []);
    const preferredUnit = units[0];
    const availability = await fetchAvailability(productId);
    const byUnit = aggregateAvailabilityByUnit(availability);
    const price = resolveUnitPrice(pricingByProduct[Number(productId)] || [], preferredUnit, "Retail");
    const newLine = {
      productId, productUnitId: preferredUnit?.productUnitId || "", quantity: "1", unitPrice: price, stock: byUnit,
    };
    const emptyIndex = lines.findIndex((l) => !l.productId);
    if (emptyIndex >= 0) {
      setLines((current) => current.map((line, i) => (i === emptyIndex ? newLine : line)));
    } else {
      setLines((current) => [...current, newLine]);
    }
  }

  function updateLine(index, field, value) {
    setLines((current) => current.map((line, lineIndex) => {
      if (lineIndex !== index) return line;
      const updated = { ...line, [field]: value };
      if (field === "productUnitId") {
        const units = getSalesUnits(unitsByProduct[Number(updated.productId)] || []);
        const selectedUnit = units.find((u) => String(u.productUnitId) === String(value));
        updated.unitPrice = resolveUnitPrice(pricingByProduct[Number(updated.productId)] || [], selectedUnit, "Retail");
      }
      return updated;
    }));
  }

  function removeLine(index) {
    setLines((current) => (current.length === 1 ? [blankLine] : current.filter((_, lineIndex) => lineIndex !== index)));
  }

  const activeLines = useMemo(() => lines.filter((line) => line.productId), [lines]);

  const total = useMemo(
    () => activeLines.reduce((sum, line) => sum + parseNumber(line.quantity) * parseNumber(line.unitPrice), 0),
    [activeLines],
  );
  const discountAmount = parseNumber(discount);
  const finalTotal = total - discountAmount;

  const validationError = useMemo(() => {
    for (const line of activeLines) {
       const product = products.find((p) => p.productId === Number(line.productId));
       if (!product) return `A line references an unknown product (#${line.productId}).`;
       if (!(parseNumber(line.quantity) > 0)) return "Quantity must be greater than zero for every line.";
       if (!(parseNumber(line.unitPrice) >= 0)) return "Unit price must be zero or greater for every line.";
       const units = getSalesUnits(unitsByProduct[Number(line.productId)] || []);
       const unitName = units.find((u) => String(u.productUnitId) === String(line.productUnitId))?.unitName || "";
       const available = line.stock && line.stock[unitName]?.quantity ? parseNumber(line.stock[unitName].quantity) : null;
       if (available !== null && parseNumber(line.quantity) > available) {
         return `${product.productName}: requested ${parseNumber(line.quantity)} ${unitName} exceeds available ${available} ${unitName}. Reduce the quantity or request procurement for the shortfall.`;
       }
     }
    if (discountAmount < 0) return "Discount must be zero or greater.";
    if (discountAmount > total) return "Discount cannot exceed the order total.";
    return null;
  }, [activeLines, products, unitsByProduct, discountAmount, total]);

  async function completeSale() {
    const validation = validationError;
    if (validation) {
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const adjustedLines = activeLines;
      const payload = {
        saleType: "Retail",
        customerId: null,
        discount: discountAmount,
        items: adjustedLines.map((line) => ({
          productId: Number(line.productId),
          productUnitId: line.productUnitId,
          quantity: parseNumber(line.quantity),
          unitPrice: parseNumber(line.unitPrice),
        })),
        notes: notes.trim(),
      };
      const data = await apiRequest("/sales", { method: "POST", body: JSON.stringify(payload) });
      setCompletedSale({ saleId: data.saleId, saleType: data.saleType, totalAmount: data.totalAmount });
      setTendered("");
      setLines([blankLine]);
      setNotes("");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  function requestProcurement(productId) {
    setProcurementProduct({ productId });
  }

  async function createProcurement(payload) {
    try {
      await apiRequest("/external-procurements", { method: "POST", body: JSON.stringify(payload) });
      setError("");
      setProcurementProduct(null);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  function resetSale() {
    setLines([blankLine]);
    setNotes("");
    setError("");
    setCompletedSale(null);
    setTendered("");
    setDiscount("");
  }

  const tenderedAmount = parseNumber(tendered);
  const changeAmount = tenderedAmount - finalTotal;

  if (completedSale) {
    return (
      <section>
        <PageHeader
          title="Retail Sale Completed"
          description={`Reference: ${formatSaleReference(completedSale.saleId, completedSale.saleType)}`}
        >
          <div className="flex gap-2">
            <Link to={getSaleDetailPath(completedSale)}>
              <Button variant="secondary" size="sm">View Receipt</Button>
            </Link>
            <Button variant="primary" size="sm" onClick={resetSale}>New Sale</Button>
          </div>
        </PageHeader>
        <div className="mt-6 max-w-lg rounded-xl bg-white p-6 shadow">
          <h3 className="text-lg font-semibold text-slate-800">Thank you!</h3>
          <p className="mt-2 text-slate-600">
            {formatSaleReference(completedSale.saleId, completedSale.saleType)} &middot; Total:{" "}
            {formatCurrency(completedSale.totalAmount)}
          </p>
          <div className="mt-6">
            <Input
              label="Amount received"
              type="number"
              min="0"
              step="0.01"
              value={tendered}
              onChange={(event) => setTendered(event.target.value)}
              placeholder={formatCurrency(completedSale.totalAmount)}
              containerClassName="mb-0"
            />
            {tenderedAmount >= completedSale.totalAmount && (
              <p className="mt-3 text-lg font-medium text-slate-700">Change due: {formatCurrency(changeAmount)}</p>
            )}
          </div>
          <Button variant="secondary" size="sm" className="mt-6 w-full" onClick={resetSale}>
            Start a new sale
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section>
      <PageHeader
        title="New Retail Sale"
        description="Process walk-in retail sales. Stock is deducted across warehouses when the sale is completed."
      >
        <Button type="button" variant="primary" onClick={completeSale} disabled={submitting}>
          {submitting ? "Creating sale..." : `Complete Sale (${formatCurrency(finalTotal)})`}
        </Button>
      </PageHeader>

      {(error || catalogError) && (
        <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">
          {error || catalogError}
        </Alert>
      )}
      {validationError && (
        <Alert type="warning" dismissible onDismiss={() => {}} className="mt-4">{validationError}</Alert>
      )}

      {catalogLoading ? (
        <LoadingState text="Loading products and pricing..." className="mt-4" />
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
          <div className="space-y-4">
            <Input
              id="product-search"
              placeholder="Search products by name..."
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              containerClassName="mb-0"
            />
            <div className="rounded-xl bg-white shadow">
              <table className="w-full text-left">
                <thead className="bg-slate-50 text-sm text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3 w-[140px]">Units</th>
                    <th className="px-4 py-3 w-[140px]">Retail price</th>
                    <th className="px-4 py-3 w-[140px]">Stock</th>
                    <th className="px-4 py-3 w-[60px]" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-slate-700">
                  {filteredProducts.map((product) => {
                    const units = getSalesUnits(unitsByProduct[product.productId] || []);
                    const firstUnit = units[0];
                    const firstUnitName = firstUnit?.unitName || "";
                    const price = resolveUnitPrice(pricingByProduct[product.productId] || [], firstUnit, "Retail");
                    const qtyInSale = activeLines.filter((l) => Number(l.productId) === product.productId).length;
                    return (
                      <tr key={product.productId}>
                        <td className="px-4 py-3 font-medium">{product.productName}</td>
                        <td className="px-4 py-3 text-sm">{units.map((u) => u.unitName).join(", ") || "—"}</td>
                        <td className="px-4 py-3 text-sm">{price ? formatCurrency(price) : "-"}</td>
                        <td className="px-4 py-3">
                          {(() => {
                              const avail = getAvailability(product.productId);
                             const warehouseStock = (avail?.warehouses || []).filter((w) => !firstUnitName || w.unit === firstUnitName);
                             const total = totalAvailableForUnit(avail, firstUnitName);
                             const status = warehouseStock.length ? stockStatusForQuantity(avail, firstUnitName) : "Out of Stock";
                            return (
                              <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                  <StatusBadge status={status} type="availability" />
                                   <span className="text-sm">{formatNumber(total)} {firstUnitName || "—"}</span>
                                </div>
                                {warehouseStock.length > 1 && (
                                  <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-slate-500">
                                    {warehouseStock.map((w) => (
                                      <span key={w.warehouseId}>{w.warehouseName}: {formatNumber(w.quantity)} {w.unit}</span>
                                    ))}
                                  </div>
                                )}
                                {qtyInSale > 0 && <span className="block text-xs text-slate-500">({qtyInSale} in cart)</span>}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="px-4 py-3">
                          <Button
                            variant={qtyInSale ? "secondary" : "primary"}
                            size="sm"
                            onClick={() => addProduct(product.productId)}
                          >
                            {qtyInSale ? "+1" : "Add"}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredProducts.length === 0 && searchTerm && (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                        No products match your search.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              {filteredProducts.length === 0 && !searchTerm && (
                <EmptyState title="No active products" description="No products are currently available for sale." />
              )}
            </div>
          </div>

          <div className="space-y-6 lg:sticky lg:top-24">
            <div className="rounded-xl bg-white p-4 shadow">
              <h3 className="text-lg font-semibold text-slate-800">Current Sale</h3>
              <p className="mt-1 text-sm text-slate-500">{activeLines.length} item(s)</p>
            </div>

            <div className="rounded-xl bg-white shadow">
              <table className="w-full text-left">
                <thead className="bg-slate-50 text-sm text-slate-600">
                  <tr>
                    <th className="px-4 py-2">Product</th>
                    <th className="px-4 py-2">Qty</th>
                    <th className="px-4 py-2">Unit</th>
                    <th className="px-4 py-2">Price</th>
                    <th className="px-4 py-2">Subtotal</th>
                    <th className="px-4 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-slate-700">
                  {lines.map((line, index) => {
                    const units = line.productId ? getSalesUnits(unitsByProduct[Number(line.productId)] || []) : [];
                    const selectedUnitName = units.find((u) => String(u.productUnitId) === String(line.productUnitId))?.unitName || "";
                    const available = line.stock && line.stock[selectedUnitName]?.quantity ? parseNumber(line.stock[selectedUnitName].quantity) : null;
                    const exceeds = available !== null && parseNumber(line.quantity) > available;
                    return (
                      <tr key={index}>
                        <td className="px-4 py-2">
                          <Select
                            value={line.productId}
                            onChange={(event) => updateLine(index, "productId", event.target.value)}
                            options={products.map((item) => ({ value: item.productId, label: item.productName }))}
                            placeholder="Select product"
                            containerClassName="mb-0"
                          />
                        </td>
                        <td className="px-4 py-2">
                           <Input
                             type="number"
                             min="0"
                             step="1"
                             value={line.quantity}
                             onChange={(event) => updateLine(index, "quantity", event.target.value)}
                             containerClassName="mb-0"
                             error={exceeds ? "Quantity exceeds stock" : undefined}
                           />
                        </td>
                        <td className="px-4 py-2">
                            <Select
                              value={line.productUnitId}
                              onChange={(event) => updateLine(index, "productUnitId", event.target.value)}
                              options={units.map((unit) => ({ value: unit.productUnitId, label: unit.unitName }))}
                              placeholder="Unit"
                              disabled={!line.productId || units.length === 0}
                              containerClassName="mb-0"
                            />
                        </td>
                        <td className="px-4 py-2">
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={line.unitPrice}
                            onChange={(event) => updateLine(index, "unitPrice", event.target.value)}
                            containerClassName="mb-0"
                          />
                        </td>
                        <td className="px-4 py-2 font-medium">
                          {formatCurrency(parseNumber(line.quantity) * parseNumber(line.unitPrice))}
                        </td>
                        <td className="px-4 py-2">
                          {line.productId && exceeds && (
                            <Button variant="ghost" size="sm" className="text-amber-600" onClick={() => requestProcurement(line.productId)}>
                              Request stock
                            </Button>
                          )}
                          {line.productId && (
                            <Button
                              variant="ghost" size="sm"
                              onClick={() => removeLine(index)}
                              aria-label="Remove line"
                              className="text-red-600"
                            >
                              ×
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {lines.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                        No product lines yet. Add products from the left.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl bg-white p-4 shadow">
              <label className="block text-sm font-medium text-slate-700">
                Notes
                <textarea
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  className="input mt-1"
                  rows="2"
                  placeholder="Delivery instructions or notes"
                />
              </label>
            </div>

            <div className="rounded-xl bg-white p-4 shadow">
              <h3 className="text-lg font-semibold text-slate-800 mb-3">Order Summary</h3>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600">Subtotal</span>
                  <span>{formatCurrency(total)}</span>
                </div>
                <div className="flex items-end justify-between gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-600">Price reduction (MMK)</span>
                    <Input
                      type="number"
                      min={0}
                      max={total}
                      step="100"
                      value={discount}
                      onChange={(event) => setDiscount(event.target.value)}
                      placeholder="e.g. 100"
                      containerClassName="mb-0 w-32"
                    />
                    <span className="text-xs text-slate-500">Reduces the final total (max {formatCurrency(total)})</span>
                  </label>
                  <span className="font-medium text-red-600">{discountAmount ? formatCurrency(discountAmount) : "-"}</span>
                </div>
                <div className="flex justify-between border-t pt-2 font-semibold">
                  <span className="text-slate-700">Final Total</span>
                  <span className="text-lg">{formatCurrency(finalTotal)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <ProcurementModal
        product={procurementProduct}
        products={products}
        isOpen={!!procurementProduct}
        onClose={() => setProcurementProduct(null)}
        onSave={createProcurement}
      />
    </section>
  );
}
