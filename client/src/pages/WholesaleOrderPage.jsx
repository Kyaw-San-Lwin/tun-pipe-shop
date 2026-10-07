import { useMemo, useRef, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { apiRequest } from "../api/client";
import {
  Button, Alert, Input, Select, LoadingState, StepIndicator, ConfirmationDialog,
} from "../components";
import useSalesCatalog from "../hooks/useSalesCatalog";
import {
  formatCurrency, getSalesUnits, resolveUnitPrice, aggregateAvailabilityByUnit,
  formatSaleReference, sumItemsTotal, parseNumber, formatNumber,
} from "../utils/salesHelpers";

const STEPS = [
  { label: "Customer", description: "Choose a wholesale customer" },
  { label: "Products", description: "Add products at wholesale prices" },
  { label: "Review", description: "Confirm order lines and total" },
  { label: "Payment", description: "Optionally record a customer payment" },
  { label: "Confirmation", description: "Place the order" },
];

export default function WholesaleOrderPage() {
  const navigate = useNavigate();
  const {
    products, unitsByProduct, pricingByProduct, customers: allCustomers, loading: catalogLoading,
    error: catalogError, fetchAvailability, getAvailability,
  } = useSalesCatalog({ customerType: "Wholesale" });

  const [step, setStep] = useState(0);
  const [customerId, setCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [shippingAddress, setShippingAddress] = useState("");
  const [customerType, setCustomerType] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [outstandingBalance, setOutstandingBalance] = useState(null);
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState([]);
  const [discount, setDiscount] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [quantityInput, setQuantityInput] = useState(1);
  const [recordingPayment, setRecordingPayment] = useState(false);
  const [payment, setPayment] = useState({ method: "Bank Transfer", amount: 0, referenceNo: "" });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [createdRef, setCreatedRef] = useState("");

  const wholesaleCustomers = useMemo(
    () => allCustomers.filter((c) => c.customerType === "Wholesale"),
    [allCustomers],
  );

  const customerOptions = useMemo(
    () => wholesaleCustomers.map((c) => ({
      value: String(c.customerId),
      label: `${c.customerName}${c.deliveryAddress ? ` — ${c.deliveryAddress}` : ""}`,
    })),
    [wholesaleCustomers],
  );

  const balancesCache = useRef({});
  async function fetchOutstanding(selectedCustomerId) {
    const id = Number(selectedCustomerId);
    if (!id) {
      setOutstandingBalance(null);
      return;
    }
    if (balancesCache.current[id] !== undefined) {
      setOutstandingBalance(balancesCache.current[id]);
      return;
    }
    try {
      const data = await apiRequest("/reports/outstanding-balances");
      const map = {};
      (data.customers || []).forEach((c) => { map[c.customerId] = parseNumber(c.outstandingBalance); });
      balancesCache.current = { ...balancesCache.current, ...map };
      setOutstandingBalance(map[id] ?? null);
    } catch {
      setOutstandingBalance(null);
    }
  }

  const discountAmount = parseNumber(discount);
  const grandTotal = useMemo(() => sumItemsTotal(lines), [lines]);
  const finalTotal = useMemo(() => grandTotal - discountAmount, [grandTotal, discountAmount]);

  const previousOutstanding = parseNumber(outstandingBalance) || 0;
  const amountDue = previousOutstanding + finalTotal;
  const paymentAtVoucher = recordingPayment ? (parseNumber(payment.amount) || 0) : 0;
  const newOutstanding = recordingPayment ? amountDue - paymentAtVoucher : amountDue;

  async function addLine(productId, quantity) {
    const product = products.find((p) => Number(p.productId) === Number(productId));
    if (!product) return;
    const units = getSalesUnits(unitsByProduct[product.productId] || []);
    const unit = units[0];
    const unitName = unit?.unitName || "";
    const unitPrice = resolveUnitPrice(pricingByProduct[product.productId] || [], unit, "Wholesale", customerId);
    const availability = await fetchAvailability(product.productId);
    const byUnit = aggregateAvailabilityByUnit(availability);
    const available = byUnit[unitName]?.quantity ?? 0;
    setLines((previous) => {
      const existing = previous.find((line) => line.productId === product.productId);
      if (existing) {
        return previous.map((line) =>
          line.productId === product.productId
            ? { ...line, quantity: line.quantity + quantity }
            : line,
        );
      }
      return [...previous, {
        productId: product.productId,
        productUnitId: unit?.productUnitId || "",
        productName: product.productName,
        unitName,
        unitPrice: parseNumber(unitPrice),
        quantity,
        available,
      }];
    });
    setSelectedProductId("");
    setQuantityInput(1);
  }

  const productOptions = products
    .filter((product) => !lines.some((line) => line.productId === product.productId))
    .map((product) => ({ value: String(product.productId), label: product.productName }));

  function canProceed() {
    if (step === 0) return customerId;
    if (step === 1) return lines.length > 0;
    return true;
  }

  async function submit() {
    if (!canProceed() || !customerId || lines.length === 0) return;
    setSubmitting(true);
    setError("");
    const payload = {
      saleType: "Wholesale",
      customerId,
      discount: parseNumber(discount) || 0,
      notes: notes.trim() || "",
      items: lines.map((line) => ({
        productId: line.productId,
        productUnitId: line.productUnitId,
        quantity: line.quantity,
        unitPrice: parseNumber(line.unitPrice),
      })),
      payment: recordingPayment && parseNumber(payment.amount) > 0 ? {
        amount: parseNumber(payment.amount),
        paymentMethod: payment.method,
        referenceNo: payment.referenceNo || "",
      } : null,
    };
    try {
      const created = await apiRequest("/sales", { method: "POST", body: JSON.stringify(payload) });
      setCreatedRef(formatSaleReference(created.saleId, created.saleType));
      setStep(STEPS.length - 1);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  function goNext() {
    if (!canProceed()) return;
    setStep((previous) => Math.min(previous + 1, STEPS.length - 1));
  }

  function goBack() {
    setStep((previous) => Math.max(previous - 1, 0));
  }

  if (catalogLoading) return <LoadingState text="Loading catalog..." />;

  return (
    <section>
      <StepIndicator steps={STEPS} currentStep={step} />
      {(error || catalogError) && (
        <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">
          {error || catalogError}
        </Alert>
      )}
      {createdRef && (
        <Alert type="success" dismissible onDismiss={() => { setCreatedRef(""); navigate("/sales/wholesale"); }} className="mt-4">
          Wholesale order {createdRef} created successfully.{" "}
          <Link className="font-medium underline" to="/sales/wholesale">View list</Link>
        </Alert>
      )}

      <div className="mt-6 rounded-xl bg-white p-6 shadow">
        {step === 0 && (
          <div className="space-y-3">
             <Select
               label="Customer"
               options={customerOptions}
               placeholder="Select a wholesale customer"
               value={customerId}
               onChange={(event) => {
                 const customer = wholesaleCustomers.find((c) => String(c.customerId) === event.target.value);
                 setCustomerId(event.target.value);
                 setCustomerName(customer?.customerName || "");
                 setShippingAddress(customer?.deliveryAddress || "");
                 setCustomerType(customer?.customerType || "");
                 setCustomerPhone(customer?.phone || "");
                 fetchOutstanding(event.target.value);
               }}
               required
             />
            <p className="text-xs text-slate-500">To onboard a new wholesale customer, open Customers and create it as Wholesale (customerType), then refresh this page.</p>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-4">
             {productOptions.length > 0 && (
               <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                 <Select
                   label="Product"
                   options={productOptions}
                   placeholder="Select product"
                   value={selectedProductId}
                   onChange={(event) => setSelectedProductId(event.target.value)}
                 />
                  <Input
                    label="Quantity"
                    type="number"
                    min={1}
                    step={1}
                    value={quantityInput}
                    onChange={(event) => setQuantityInput(parseInt(event.target.value, 10) || 1)}
                  />
                  <div className="sm:col-span-2 flex items-end">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!selectedProductId || !quantityInput || quantityInput <= 0}
                      onClick={() => addLine(selectedProductId, parseInt(quantityInput, 10) || 1)}
                    >
                     Add Line
                   </Button>
                 </div>
               </div>
             )}
             {selectedProductId && (() => {
               const product = products.find((p) => String(p.productId) === String(selectedProductId));
               if (!product) return null;
                const units = getSalesUnits(unitsByProduct[product.productId] || []);
                const unit = units[0];
                const unitName = unit?.unitName || "";
                const price = resolveUnitPrice(pricingByProduct[product.productId] || [], unit, "Wholesale", customerId);
               const avail = getAvailability(product.productId);
               const warehouses = (avail?.warehouses || []).filter((w) => !unitName || w.unit === unitName);
               const totalQty = warehouses.reduce((sum, w) => sum + parseNumber(w.quantity), 0);
               return (
                 <div className="rounded-lg bg-slate-50 p-4">
                   <p className="text-sm text-slate-600">Selected product</p>
                   <p className="font-medium">{product.productName}</p>
                   <p className="text-sm text-slate-600">
                     Sales unit: {unitName || "—"} · Wholesale price:{" "}
                     {price ? formatCurrency(price) : "-"} · Stock: {formatNumber(totalQty)} {unitName || ""}
                   </p>
                   {warehouses.length > 0 && (
                     <div className="mt-2 grid grid-cols-1 gap-1 text-xs text-slate-600 sm:grid-cols-2">
                       {warehouses.map((w) => (
                         <span key={w.warehouseId}>
                           {w.warehouseName}: {formatNumber(w.quantity)} {w.unit}
                         </span>
                       ))}
                     </div>
                   )}
                 </div>
               );
             })()}
             {lines.length === 0 ? (
              <p className="text-sm text-slate-500">No products added yet.</p>
            ) : (
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Product</th>
                    <th className="px-3 py-2 text-right">Unit Price</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Available</th>
                    <th className="px-3 py-2 text-right">Total</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {lines.map((line) => (
                    <tr key={line.productId}>
                      <td className="px-3 py-2">{line.productName}</td>
                      <td className="px-3 py-2 text-right">{formatCurrency(line.unitPrice)}</td>
                      <td className="px-3 py-2 text-right">{formatNumber(line.quantity)}</td>
                      <td className="px-3 py-2 text-right">
                        <span className={line.quantity > line.available ? "text-red-600" : "text-slate-700"}>
                          {formatNumber(line.available)}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">{formatCurrency(line.unitPrice * line.quantity)}</td>
                      <td className="px-3 py-2 text-right">
                        <Button variant="ghost" size="sm" onClick={() => setLines((previous) => previous.filter((l) => l.productId !== line.productId))}>Remove</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="rounded-lg bg-slate-50 p-4">
              <p className="text-sm text-slate-600">Customer</p>
              <p className="font-medium">{customerName || "—"}</p>
              {customerPhone && <p className="text-sm text-slate-500">{customerPhone}</p>}
              {shippingAddress && <p className="text-sm text-slate-500">{shippingAddress}</p>}
              <p className="text-sm text-slate-500">Type: {customerType || "—"}</p>
              {outstandingBalance !== null && (
                <p className="text-sm text-slate-500">
                  Previous Outstanding:{" "}
                  <span className={previousOutstanding > 0 ? "text-red-600" : "text-green-700"}>
                    {formatCurrency(previousOutstanding)}
                  </span>
                </p>
              )}
            </div>
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Product</th>
                  <th className="px-3 py-2 text-right">Unit Price</th>
                  <th className="px-3 py-2 text-right">Qty</th>
                  <th className="px-3 py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {lines.map((line) => (
                  <tr key={line.productId}>
                    <td className="px-3 py-2">{line.productName}</td>
                    <td className="px-3 py-2 text-right">{formatCurrency(line.unitPrice)}</td>
                    <td className="px-3 py-2 text-right">{formatNumber(line.quantity)}</td>
                    <td className="px-3 py-2 text-right">{formatCurrency(line.unitPrice * line.quantity)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex justify-end gap-8">
              <div className="flex items-center gap-2">
                <span className="text-sm text-slate-600">Reduction</span>
                <Input
                  type="number"
                  min={0}
                  max={grandTotal}
                  step="1000"
                  value={discount}
                  onChange={(event) => setDiscount(event.target.value)}
                  placeholder="e.g. 1000"
                  containerClassName="mb-0 w-32"
                />
              </div>
              <div className="flex items-center gap-4 border-l pl-4">
                <span className="text-sm text-slate-600">Subtotal</span>
                <span>{formatCurrency(grandTotal)}</span>
              </div>
              <div className="flex items-center gap-4">
                <span className="text-sm font-medium text-slate-700">Final Total</span>
                <span className="font-bold">{formatCurrency(finalTotal)}</span>
              </div>
            </div>
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
              <p className="text-sm font-medium text-blue-800">Account Summary</p>
              <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                <div>
                  <span className="text-blue-700">Voucher Total:</span>
                  <span className="float-right font-medium">{formatCurrency(finalTotal)}</span>
                </div>
                <div>
                  <span className="text-blue-700">Previous Outstanding:</span>
                  <span className="float-right font-medium">{formatCurrency(previousOutstanding)}</span>
                </div>
                <div>
                  <span className="text-blue-700 font-medium">Total Amount Due:</span>
                  <span className="float-right font-bold">{formatCurrency(amountDue)}</span>
                </div>
                <div>
                  <span className="text-blue-700">Payment:</span>
                  <span className="float-right font-medium">{formatCurrency(paymentAtVoucher)}</span>
                </div>
                <div className="col-span-2 border-t border-blue-200 pt-2">
                  <span className="text-blue-700 font-medium">New Outstanding:</span>
                  <span className={`float-right text-lg font-bold ${newOutstanding > 0 ? "text-red-600" : "text-green-700"}`}>
                    {formatCurrency(newOutstanding)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
              <p className="text-sm font-medium text-blue-800">Account Summary</p>
              <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                <div>
                  <span className="text-blue-700">Voucher Total:</span>
                  <span className="float-right font-medium">{formatCurrency(finalTotal)}</span>
                </div>
                <div>
                  <span className="text-blue-700">Previous Outstanding:</span>
                  <span className="float-right font-medium">{formatCurrency(previousOutstanding)}</span>
                </div>
                <div>
                  <span className="text-blue-700 font-medium">Total Amount Due:</span>
                  <span className="float-right font-bold">{formatCurrency(amountDue)}</span>
                </div>
                <div>
                  <span className="text-blue-700">Payment:</span>
                  <span className="float-right font-medium">{formatCurrency(paymentAtVoucher)}</span>
                </div>
                <div className="col-span-2 border-t border-blue-200 pt-2">
                  <span className="text-blue-700 font-medium">New Outstanding:</span>
                  <span className={`float-right text-lg font-bold ${newOutstanding > 0 ? "text-red-600" : "text-green-700"}`}>
                    {formatCurrency(newOutstanding)}
                  </span>
                </div>
              </div>
            </div>
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 rounded border-slate-300"
                checked={recordingPayment}
                onChange={(event) => {
                  setRecordingPayment(event.target.checked);
                  if (event.target.checked) setPayment((previous) => ({ ...previous, amount: newOutstanding }));
                }}
              />
              <div>
                <p className="font-medium">Record a payment now</p>
                <p className="text-sm text-slate-500">
                  Payments are customer-level and reduce the customer's outstanding balance. Leave unchecked to record the payment later.
                </p>
              </div>
            </label>
            {recordingPayment && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Input
                  label="Amount"
                  type="number"
                  min={0}
                  max={amountDue}
                  value={payment.amount}
                  onChange={(event) => setPayment((previous) => ({ ...previous, amount: parseNumber(event.target.value) || 0 }))}
                />
                <Select
                  label="Method"
                  options={[
                    { value: "Cash", label: "Cash" },
                    { value: "Bank Transfer", label: "Bank Transfer" },
                    { value: "Cheque", label: "Cheque" },
                    { value: "Other", label: "Other" },
                  ]}
                  value={payment.method}
                  onChange={(event) => setPayment((previous) => ({ ...previous, method: event.target.value }))}
                />
                <Input
                  label="Reference"
                  value={payment.referenceNo}
                  onChange={(event) => setPayment((previous) => ({ ...previous, referenceNo: event.target.value }))}
                />
              </div>
            )}
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <div className="rounded-lg bg-slate-50 p-4">
              <p className="text-sm text-slate-600">Customer</p>
              <p className="font-medium">{customerName || "—"}</p>
              <p className="text-sm text-slate-500">Type: {customerType || "—"}</p>
              {customerPhone && <p className="text-sm text-slate-500">{customerPhone}</p>}
              <p className="text-sm text-slate-500">Shipping: {shippingAddress || "—"}</p>
            </div>
            <div className="rounded-lg bg-slate-50 p-4">
              <p className="text-sm text-slate-600">Lines</p>
              <p className="font-medium">{lines.length} product(s)</p>
            </div>
            <div className="rounded-lg bg-slate-50 p-4">
              <p className="text-sm text-slate-600">Subtotal</p>
              <p className="font-medium">{formatCurrency(grandTotal)}</p>
              {discountAmount ? (
                <>
                  <p className="text-sm text-slate-600 mt-1">Reduction</p>
                  <p className="font-medium text-red-600">{formatCurrency(discountAmount)}</p>
                </>
              ) : null}
              <p className="text-sm text-slate-600 mt-1">Final Total</p>
              <p className="font-bold">{formatCurrency(finalTotal)}</p>
            </div>
            {recordingPayment && (
              <div className="rounded-lg bg-slate-50 p-4">
                <p className="text-sm text-slate-600">Payment</p>
                <p className="font-medium">{formatCurrency(payment.amount)} via {payment.method}</p>
              </div>
            )}
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
              <p className="text-sm font-medium text-blue-800">Account Summary</p>
              <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                <div>
                  <span className="text-blue-700">Voucher Total:</span>
                  <span className="float-right font-medium">{formatCurrency(finalTotal)}</span>
                </div>
                <div>
                  <span className="text-blue-700">Previous Outstanding:</span>
                  <span className="float-right font-medium">{formatCurrency(previousOutstanding)}</span>
                </div>
                <div>
                  <span className="text-blue-700 font-medium">Total Amount Due:</span>
                  <span className="float-right font-bold">{formatCurrency(amountDue)}</span>
                </div>
                <div>
                  <span className="text-blue-700">Payment:</span>
                  <span className="float-right font-medium">{formatCurrency(paymentAtVoucher)}</span>
                </div>
                <div className="col-span-2 border-t border-blue-200 pt-2">
                  <span className="text-blue-700 font-medium">New Outstanding:</span>
                  <span className={`float-right text-lg font-bold ${newOutstanding > 0 ? "text-red-600" : "text-green-700"}`}>
                    {formatCurrency(newOutstanding)}
                  </span>
                </div>
              </div>
            </div>
            <Input
              label="Notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Optional order notes"
            />
          </div>
        )}

        <div className="mt-6 flex justify-between">
          <Button variant="secondary" onClick={goBack} disabled={step === 0 || submitting}>&larr; Back</Button>
          {step === STEPS.length - 1 ? (
            <Button variant="primary" disabled={submitting || !canProceed()} onClick={() => setConfirmOpen(true)}>
              {submitting ? "Placing..." : "Place Order"}
            </Button>
          ) : (
            <Button variant="primary" onClick={goNext} disabled={!canProceed() || submitting}>
              Continue
            </Button>
          )}
        </div>
      </div>

      <ConfirmationDialog
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => { setConfirmOpen(false); submit(); }}
        title="Place Wholesale Order"
        message={`Create this wholesale order for ${customerName || "the selected customer"}?

Voucher Total: ${formatCurrency(finalTotal)}
Previous Outstanding: ${formatCurrency(previousOutstanding)}
Total Amount Due: ${formatCurrency(amountDue)}
Payment: ${formatCurrency(paymentAtVoucher)}
New Outstanding: ${formatCurrency(newOutstanding)}`}
        confirmLabel="Place Order"
        destructive={false}
        loading={submitting}
      />
    </section>
  );
}
