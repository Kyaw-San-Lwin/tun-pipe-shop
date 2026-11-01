import { useCallback, useMemo, useRef, useState, useEffect } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { apiRequest } from "../api/client";
import {
  checkoutIdempotencyKey,
  clearCheckoutIdempotencyKey,
} from "../utils/idempotency";
import {
  Button,
  Alert,
  Input,
  Select,
  LoadingState,
  EmptyState,
  StepIndicator,
  ConfirmationDialog,
  Pagination,
  PageHeader,
  Combobox,
} from "../components";
import useSalesCatalog from "../hooks/useSalesCatalog";
import {
  formatCurrency,
  getSalesUnits,
  resolveUnitPrice,
  formatSaleReference,
  sumItemsTotal,
  parseNumber,
  formatNumber,
  PAYMENT_METHODS,
} from "../utils/salesHelpers";
import {
  buildWholesaleLine,
  repriceWholesaleLines,
} from "../utils/wholesaleCatalog";

// ─── Constants ──────────────────────────────────────────────────────────────

const STEPS = [
  { label: "Customer", description: "Choose a wholesale customer" },
  { label: "Products", description: "Add products at wholesale prices" },
  { label: "Review", description: "Confirm order lines and total" },
  { label: "Payment", description: "Optionally record a customer payment" },
  { label: "Confirmation", description: "Place the order" },
];

const PAYMENT_METHOD_OPTIONS = PAYMENT_METHODS.map((m) => ({
  value: m,
  label: m,
}));

// ─── Small sub-components ───────────────────────────────────────────────────

/** Read-only key/value row used in review panels. */
function SummaryRow({ label, value, valueClassName = "", className = "" }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 ${className}`}>
      <span className="text-sm text-slate-600 shrink-0">{label}</span>
      <span className={`text-sm font-medium text-right ${valueClassName}`}>
        {value}
      </span>
    </div>
  );
}

/** Labelled section card used throughout the step panels. */
function SectionCard({ title, children, className = "" }) {
  return (
    <div className={`rounded-lg border border-slate-200 bg-slate-50 ${className}`}>
      {title && (
        <div className="border-b border-slate-200 px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            {title}
          </p>
        </div>
      )}
      <div className="px-4 py-4">{children}</div>
    </div>
  );
}

/** Blue account summary box reused on Review, Payment and Confirmation steps. */
function AccountSummaryBox({ finalTotal, previousOutstanding, paymentAtVoucher, amountDue, newOutstanding }) {
  return (
    <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-4 space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wider text-blue-700 mb-3">
        Account Summary
      </p>
      <SummaryRow label="Voucher Total" value={formatCurrency(finalTotal)} />
      <SummaryRow
        label="Previous Outstanding"
        value={formatCurrency(previousOutstanding)}
        valueClassName={previousOutstanding > 0 ? "text-amber-700" : "text-green-700"}
      />
      <div className="border-t border-blue-200 pt-2 mt-2">
        <SummaryRow
          label="Total Amount Due"
          value={formatCurrency(amountDue)}
          valueClassName="font-bold text-slate-800"
        />
      </div>
      {paymentAtVoucher > 0 && (
        <SummaryRow
          label="Payment (this voucher)"
          value={`− ${formatCurrency(paymentAtVoucher)}`}
          valueClassName="text-green-700"
        />
      )}
      <div className="border-t border-blue-200 pt-2 mt-2">
        <SummaryRow
          label="New Outstanding Balance"
          value={formatCurrency(newOutstanding)}
          valueClassName={`text-base font-bold ${newOutstanding > 0 ? "text-red-600" : "text-green-700"}`}
        />
      </div>
    </div>
  );
}

/** Compact order lines table used on Products, Review, and Confirmation steps. */
function OrderLinesTable({ lines, onRemove, showRemove = false }) {
  if (lines.length === 0) {
    return (
      <EmptyState
        title="No products added yet"
        description="Use the product search above to find and add products."
        className="py-8"
      />
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[540px] text-sm text-left">
        <thead className="bg-slate-100 text-slate-600">
          <tr>
            <th className="px-3 py-2 font-medium">Product</th>
            <th className="px-3 py-2 font-medium">Unit</th>
            <th className="px-3 py-2 text-right font-medium">Unit Price</th>
            <th className="px-3 py-2 text-right font-medium">Qty</th>
            <th className="px-3 py-2 text-right font-medium">Available</th>
            <th className="px-3 py-2 text-right font-medium">Line Total</th>
            {showRemove && <th className="px-3 py-2" />}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200 bg-white">
          {lines.map((line) => {
            const shortage = Number(line.quantity) > Number(line.available);
            return (
              <tr key={line.productId} className={shortage ? "bg-red-50" : undefined}>
                <td className="px-3 py-2">
                  <span className="font-medium text-slate-800">{line.productName}</span>
                  {shortage && (
                    <span className="ml-2 inline-block rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">
                      Short
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 text-slate-600">{line.unitName || "—"}</td>
                <td className="px-3 py-2 text-right">{formatCurrency(line.unitPrice)}</td>
                <td className="px-3 py-2 text-right">{formatNumber(line.quantity)}</td>
                <td className={`px-3 py-2 text-right ${shortage ? "text-red-600 font-medium" : "text-slate-700"}`}>
                  {formatNumber(line.available)}
                </td>
                <td className="px-3 py-2 text-right font-medium">
                  {formatCurrency(line.unitPrice * line.quantity)}
                </td>
                {showRemove && (
                  <td className="px-3 py-2 text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onRemove(line.productId)}
                      aria-label={`Remove ${line.productName}`}
                    >
                      Remove
                    </Button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Totals row strip shown below the order lines table. */
function OrderTotals({ grandTotal, discountAmount, finalTotal, editableDiscount, onDiscountChange }) {
  return (
    <div className="rounded-b-lg border-t border-slate-200 bg-slate-50 px-4 py-3 space-y-1">
      <SummaryRow label="Subtotal" value={formatCurrency(grandTotal)} />
      {editableDiscount ? (
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm text-slate-600 shrink-0">Reduction</span>
          <div className="flex items-center gap-2">
            <Input
              type="number"
              min={0}
              max={grandTotal}
              step="1000"
              value={editableDiscount.value}
              onChange={(e) => onDiscountChange(e.target.value)}
              placeholder="0"
              containerClassName="mb-0 w-36"
              aria-label="Order reduction amount"
            />
          </div>
        </div>
      ) : discountAmount > 0 ? (
        <SummaryRow
          label="Reduction"
          value={`− ${formatCurrency(discountAmount)}`}
          valueClassName="text-red-600"
        />
      ) : null}
      <div className="border-t border-slate-200 pt-2 mt-1">
        <SummaryRow
          label="Final Total"
          value={formatCurrency(finalTotal)}
          valueClassName="text-base font-bold text-slate-900"
        />
      </div>
    </div>
  );
}

// ─── Main Page ───────────────────────────────────────────────────────────────

export default function WholesaleOrderPage() {
  const checkoutKeyRef = useRef(null);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const preselectedCustomer = searchParams.get("customer");

  // ── Product catalog search / pagination state ──
  const [productSearch, setProductSearch] = useState("");
  const [debouncedProductSearch, setDebouncedProductSearch] = useState("");
  // isSearching tracks whether the debounce timer is pending (search �  debounced).
  // We derive this from the two strings to avoid a synchronous setState-in-effect.
  const [productPage, setProductPage] = useState(1);
  const [productPageSize, setProductPageSize] = useState(25);
  const correctProductPage = useCallback((page) => setProductPage(page), []);

  const {
    products,
    unitsByProduct,
    pricingByProduct,
    customers: allCustomers,
    loading: catalogLoading,
    error: catalogError,
    fetchAvailability,
    getAvailability,
    pagination: productPagination,
  } = useSalesCatalog({
    customerType: "Wholesale",
    search: debouncedProductSearch,
    page: productPage,
    pageSize: productPageSize,
    onPageOutOfRange: correctProductPage,
  });

  // ── Multi-step state ──
  const [step, setStep] = useState(0);

  // ── Customer state ──
  const [customerId, setCustomerId] = useState(preselectedCustomer || "");
  const [customerName, setCustomerName] = useState("");
  const [shippingAddress, setShippingAddress] = useState("");
  const [customerType, setCustomerType] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [outstandingBalance, setOutstandingBalance] = useState(null);

  // ── Products step state ──
  const [lines, setLines] = useState([]);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [selectedProductSnapshot, setSelectedProductSnapshot] = useState(null);
  const [quantityInput, setQuantityInput] = useState(1);
  const [addingLine, setAddingLine] = useState(false);

  // ── Review step state ──
  const [discount, setDiscount] = useState("");

  // ── Payment step state ──
  const [recordingPayment, setRecordingPayment] = useState(false);
  const [payment, setPayment] = useState({
    method: "Bank Transfer",
    amount: 0,
    referenceNo: "",
  });

  // ── Confirmation step state ──
  const [notes, setNotes] = useState("");

  // ── Submission state ──
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [createdRef, setCreatedRef] = useState("");

  // ── Debounce product search ──
  // isSearching is derived: the search term differs from the debounced value, or
  // a debounce timer is outstanding. We don't need extra state — compare the two.
  const isSearching = productSearch !== debouncedProductSearch;

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedProductSearch(productSearch);
      setProductPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [productSearch]);

  // ── Wholesale customers ──
  const wholesaleCustomers = useMemo(
    () => allCustomers.filter((c) => c.customerType === "Wholesale"),
    [allCustomers],
  );

  const customerOptions = useMemo(
    () =>
      wholesaleCustomers.map((c) => ({
        value: String(c.customerId),
        label: `${c.customerName}${c.deliveryAddress ? ` — ${c.deliveryAddress}` : ""}`,
      })),
    [wholesaleCustomers],
  );

  const selectedCustomer = useMemo(
    () =>
      wholesaleCustomers.find(
        (c) => String(c.customerId) === String(customerId),
      ) || null,
    [wholesaleCustomers, customerId],
  );

  const displayCustomerName = selectedCustomer?.customerName || customerName;
  const displayShippingAddress =
    selectedCustomer?.deliveryAddress || shippingAddress;
  const displayCustomerType = selectedCustomer?.customerType || customerType;
  const displayCustomerPhone = selectedCustomer?.phone || customerPhone;

  // ── Outstanding balance ──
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
      (data.customers || []).forEach((c) => {
        map[c.customerId] = parseNumber(c.outstandingBalance);
      });
      balancesCache.current = { ...balancesCache.current, ...map };
      setOutstandingBalance(map[id] ?? null);
    } catch {
      setOutstandingBalance(null);
    }
  }

  useEffect(() => {
    let active = true;
    const id = Number(customerId);
    if (!id) return;
    const loadBalance = async () => {
      if (balancesCache.current[id] !== undefined) {
        await Promise.resolve();
        if (active) setOutstandingBalance(balancesCache.current[id]);
        return;
      }
      try {
        const data = await apiRequest("/reports/outstanding-balances");
        if (!active) return;
        const map = {};
        (data.customers || []).forEach((c) => {
          map[c.customerId] = parseNumber(c.outstandingBalance);
        });
        balancesCache.current = { ...balancesCache.current, ...map };
        setOutstandingBalance(map[id] ?? null);
      } catch {
        if (active) setOutstandingBalance(null);
      }
    };
    loadBalance();
    return () => {
      active = false;
    };
  }, [customerId]);

  // ── Derived financials ──
  const discountAmount = parseNumber(discount);
  const grandTotal = useMemo(() => sumItemsTotal(lines), [lines]);
  const finalTotal = useMemo(
    () => grandTotal - discountAmount,
    [grandTotal, discountAmount],
  );
  const stockShortages = useMemo(
    () => lines.filter((line) => Number(line.quantity) > Number(line.available)),
    [lines],
  );
  const previousOutstanding = parseNumber(outstandingBalance) || 0;
  const amountDue = previousOutstanding + finalTotal;
  const paymentAtVoucher = recordingPayment
    ? parseNumber(payment.amount) || 0
    : 0;
  const newOutstanding = recordingPayment
    ? amountDue - paymentAtVoucher
    : amountDue;

  // ── Product selection helpers ──
  /**
   * Products available to add (excludes already-added lines).
   * This drives which products appear selectable in the dropdown.
   */
  const productOptions = useMemo(
    () =>
      products
        .filter(
          (product) =>
            !lines.some(
              (line) => Number(line.productId) === Number(product.productId),
            ),
        )
        .map((product) => ({
          value: String(product.productId),
          label: product.productName,
        })),
    [products, lines],
  );

  const selectedProductForLine = useMemo(
    () => selectedProductSnapshot?.product || products.find(
      (product) => String(product.productId) === String(selectedProductId),
    ) || null,
    [products, selectedProductId, selectedProductSnapshot],
  );

  const selectedUnitForLine = useMemo(
    () =>
      selectedProductForLine
        ? getSalesUnits(
            selectedProductSnapshot?.units || unitsByProduct[selectedProductForLine.productId] || [],
          )[0] || null
        : null,
    [selectedProductForLine, selectedProductSnapshot, unitsByProduct],
  );

  const selectedPriceForLine = useMemo(
    () =>
      selectedProductForLine && selectedUnitForLine
        ? resolveUnitPrice(
            selectedProductSnapshot?.pricingRules || pricingByProduct[selectedProductForLine.productId] || [],
            selectedUnitForLine,
            "Wholesale",
            customerId,
          )
        : "",
    [selectedProductForLine, selectedProductSnapshot, selectedUnitForLine, pricingByProduct, customerId],
  );

  const selectedAvailability = selectedProductForLine
    ? selectedProductSnapshot?.availability || getAvailability(selectedProductForLine.productId)
    : null;

  const selectedWarehouseRows = useMemo(() => {
    if (!selectedAvailability || !selectedUnitForLine) return [];
    return (selectedAvailability.warehouses || []).filter(
      (w) => !selectedUnitForLine.unitName || w.unit === selectedUnitForLine.unitName,
    );
  }, [selectedAvailability, selectedUnitForLine]);

  const selectedTotalQty = useMemo(
    () => selectedWarehouseRows.reduce((sum, w) => sum + parseNumber(w.quantity), 0),
    [selectedWarehouseRows],
  );

  const canAddSelectedLine =
    !!selectedProductId &&
    !!selectedUnitForLine &&
    selectedPriceForLine !== "" &&
    !!quantityInput &&
    Number(quantityInput) > 0 &&
    !addingLine;

  // ── Adding a line ──
  async function addLine(productId, quantity) {
    if (addingLine) return;
    const selectedSnapshot = Number(selectedProductSnapshot?.product?.productId) === Number(productId)
      ? selectedProductSnapshot
      : null;
    const product = selectedSnapshot?.product || products.find(
      (p) => Number(p.productId) === Number(productId),
    );
    if (!product) return;
    setAddingLine(true);
    setError("");
    try {
      const units = getSalesUnits(selectedSnapshot?.units || unitsByProduct[product.productId] || []);
      const unit = units[0];
      const pricingRules = selectedSnapshot?.pricingRules || pricingByProduct[product.productId] || [];
      const availability = await fetchAvailability(product.productId);
      if (!availability) {
        setError(
          "Could not load stock availability for this product. Please try again.",
        );
        return;
      }
      const newLine = buildWholesaleLine({
        product,
        unit,
        pricingRules,
        availability,
        customerId,
        quantity,
      });
      setLines((previous) => {
        const existing = previous.find(
          (line) => line.productId === product.productId,
        );
        if (existing) {
          return previous.map((line) =>
            line.productId === product.productId
              ? { ...line, quantity: line.quantity + quantity }
              : line,
          );
        }
        return [...previous, newLine];
      });
      setSelectedProductId("");
      setSelectedProductSnapshot(null);
      setProductSearch("");
      setQuantityInput(1);
    } finally {
      setAddingLine(false);
    }
  }

  // ── Navigation ──
  function canProceed() {
    if (step === 0) return !!customerId;
    if (step === 1) return lines.length > 0;
    return true;
  }

  function goNext() {
    if (!canProceed()) return;
    setStep((previous) => Math.min(previous + 1, STEPS.length - 1));
  }

  function goBack() {
    setStep((previous) => Math.max(previous - 1, 0));
  }

  // ── Submission ──
  async function submit() {
    if (submitting || !canProceed() || !customerId || lines.length === 0) return;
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
      payment:
        recordingPayment && parseNumber(payment.amount) > 0
          ? {
              amount: parseNumber(payment.amount),
              paymentMethod: payment.method,
              referenceNo: payment.referenceNo || "",
            }
          : null,
    };
    try {
      const created = await apiRequest("/sales", {
        method: "POST",
        headers: {
          "Idempotency-Key": checkoutIdempotencyKey(checkoutKeyRef, payload),
        },
        body: JSON.stringify(payload),
      });
      clearCheckoutIdempotencyKey(checkoutKeyRef);
      setCreatedRef(formatSaleReference(created.saleId, created.saleType));
      setStep(STEPS.length - 1);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  // ── Initial catalog loading gate ──
  if (catalogLoading && products.length === 0 && !debouncedProductSearch)
    return <LoadingState text="Loading catalog..." />;

  // ── Render ──────────────────────────────────────────────────────────────

  return (
    <section className="flex flex-col gap-6">
      <PageHeader
        title="New Wholesale Order"
        description="Create a wholesale order for a registered wholesale customer."
      />

      {/* Global error / success banners */}
      {error && (
        <Alert type="error" dismissible onDismiss={() => setError("")}>
          {error}
        </Alert>
      )}
      {catalogError && !error && (
        <Alert type="error" dismissible={false}>
          {catalogError}
        </Alert>
      )}
      {createdRef && (
        <Alert
          type="success"
          dismissible
          onDismiss={() => {
            setCreatedRef("");
            navigate("/sales/wholesale");
          }}
        >
          Wholesale order <strong>{createdRef}</strong> created successfully.{" "}
          <Link className="font-medium underline" to="/sales/wholesale">
            View all wholesale orders
          </Link>
        </Alert>
      )}

      {/* Step indicator */}
      <StepIndicator steps={STEPS} currentStep={step} />

      {/* Step card */}
      <div className="rounded-xl bg-white p-6 shadow">

        {/* ── STEP 0: Customer ─────────────────────────────────────────── */}
        {step === 0 && (
          <div className="max-w-lg space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-800">
                Select Customer
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Choose the wholesale customer for this order.
              </p>
            </div>
            <Select
              id="wholesale-customer"
              label="Wholesale Customer"
              options={customerOptions}
              placeholder="Select a wholesale customer…"
              value={customerId}
              onChange={(event) => {
                const nextId = event.target.value;
                const customer = wholesaleCustomers.find(
                  (c) => String(c.customerId) === nextId,
                );
                setCustomerId(nextId);
                setLines((previous) =>
                  repriceWholesaleLines(previous, nextId),
                );
                setCustomerName(customer?.customerName || "");
                setShippingAddress(customer?.deliveryAddress || "");
                setCustomerType(customer?.customerType || "");
                setCustomerPhone(customer?.phone || "");
                fetchOutstanding(nextId);
              }}
              required
            />
            {selectedCustomer && (
              <SectionCard title="Customer Details">
                <div className="space-y-1">
                  <p className="font-medium text-slate-800">
                    {selectedCustomer.customerName}
                  </p>
                  {selectedCustomer.phone && (
                    <p className="text-sm text-slate-600">{selectedCustomer.phone}</p>
                  )}
                  {selectedCustomer.deliveryAddress && (
                    <p className="text-sm text-slate-600">
                      {selectedCustomer.deliveryAddress}
                    </p>
                  )}
                  {outstandingBalance !== null && (
                    <p className="mt-2 text-sm">
                      <span className="text-slate-500">Outstanding balance: </span>
                      <span
                        className={
                          previousOutstanding > 0
                            ? "font-medium text-amber-700"
                            : "font-medium text-green-700"
                        }
                      >
                        {formatCurrency(previousOutstanding)}
                      </span>
                    </p>
                  )}
                </div>
              </SectionCard>
            )}
            <p className="text-xs text-slate-400">
              To onboard a new wholesale customer, open Customers, create them
              as Wholesale type, then refresh this page.
            </p>
          </div>
        )}

        {/* ── STEP 1: Products ─────────────────────────────────────────── */}
        {step === 1 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg font-semibold text-slate-800">
                Add Products
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Search for products, then set a quantity and add them to this order.
              </p>
            </div>

            {/* Section A — Product search */}
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-700">
                Product Search
              </h3>

              {/* Searchable product selector */}
              <div className="max-w-xl">
                <Combobox
                  id="wholesale-product-search"
                  label="Search products"
                  aria-label="Search products"
                  placeholder="Type a product name"
                  options={productOptions}
                  value={selectedProductId}
                  inputValue={productSearch}
                  onInputChange={(value) => {
                    setProductSearch(value);
                    setProductPage(1);
                    if (selectedProductId) {
                      setSelectedProductId("");
                      setSelectedProductSnapshot(null);
                    }
                  }}
                  onChange={(event) => {
                    const product = products.find((item) => String(item.productId) === String(event.target.value));
                    const productId = product?.productId;
                    setSelectedProductId(event.target.value);
                    setSelectedProductSnapshot(product ? {
                      product,
                      units: unitsByProduct[productId] || [],
                      pricingRules: pricingByProduct[productId] || [],
                      availability: getAvailability(productId),
                    } : null);
                    setProductSearch("");
                    setQuantityInput(1);
                  }}
                  loading={isSearching || catalogLoading}
                  errorMessage={catalogError || undefined}
                  emptyMessage={products.length > 0 && products.every((product) => lines.some((line) => Number(line.productId) === Number(product.productId)))
                    ? "All products on this page have already been added to the order."
                    : debouncedProductSearch
                      ? `No products match "${debouncedProductSearch}".`
                      : "No active products are currently available."}
                  containerClassName="mb-0"
                />
                <p className="mt-1 text-xs text-slate-500" aria-live="polite">
                  {isSearching || catalogLoading
                    ? "Searching�"
                    : productPagination
                      ? `${productPagination.totalItems} product${productPagination.totalItems !== 1 ? "s" : ""} available`
                      : ""}
                </p>
              </div>
              {/* Pagination */}
              {productPagination && productPagination.totalPages > 1 && (
                <Pagination
                  currentPage={productPagination.currentPage}
                  totalPages={productPagination.totalPages}
                  totalItems={productPagination.totalItems}
                  pageSize={productPagination.pageSize}
                  pageSizeOptions={[10, 25, 50]}
                  onPageChange={(page) => {
                    setSelectedProductId("");
                    setSelectedProductSnapshot(null);
                    setProductPage(page);
                  }}
                  onPageSizeChange={(size) => {
                    setSelectedProductId("");
                    setSelectedProductSnapshot(null);
                    setProductPageSize(size);
                    setProductPage(1);
                  }}
                />
              )}
            </div>

            {/* Section B — Selected product panel */}
            {selectedProductForLine && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-700">
                  Selected Product
                </h3>
                <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-4 space-y-3">
                  <div>
                    <p className="font-semibold text-slate-800">
                      {selectedProductForLine.productName}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
                    <div>
                      <p className="text-slate-500">Sales Unit</p>
                      <p className="font-medium text-slate-800">
                        {selectedUnitForLine?.unitName || (
                          <span className="text-amber-600">Not configured</span>
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Wholesale Price</p>
                      <p className="font-medium text-slate-800">
                        {selectedPriceForLine !== "" ? (
                          formatCurrency(selectedPriceForLine)
                        ) : (
                          <span className="text-amber-600">Not configured</span>
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Stock Available</p>
                      <p className="font-medium text-slate-800">
                        {selectedAvailability
                          ? `${formatNumber(selectedTotalQty)} ${selectedUnitForLine?.unitName || ""}`.trim()
                          : "Not loaded"}
                      </p>
                    </div>
                  </div>
                  {selectedWarehouseRows.length > 1 && (
                    <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs text-slate-600 sm:grid-cols-3">
                      {selectedWarehouseRows.map((w) => (
                        <span key={w.warehouseId}>
                          {w.warehouseName}: {formatNumber(w.quantity)}{" "}
                          {w.unit}
                        </span>
                      ))}
                    </div>
                  )}
                  {/* Quantity + Add */}
                  <div className="flex flex-wrap items-end gap-3 pt-1">
                    <Input
                      id="wholesale-quantity"
                      label="Quantity"
                      type="number"
                      min={1}
                      step={1}
                      value={quantityInput}
                      onChange={(event) =>
                        setQuantityInput(parseInt(event.target.value, 10) || 1)
                      }
                      containerClassName="mb-0 w-28"
                    />
                    <Button
                      variant="primary"
                      size="md"
                      disabled={!canAddSelectedLine}
                      loading={addingLine}
                      onClick={() =>
                        addLine(selectedProductId, parseInt(quantityInput, 10) || 1)
                      }
                      className="self-end"
                    >
                      Add to Order
                    </Button>
                    <button
                      type="button"
                      className="self-end mb-0.5 text-xs text-slate-400 underline hover:text-slate-600"
                      onClick={() => {
                        setSelectedProductId("");
                        setSelectedProductSnapshot(null);
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                  {!selectedUnitForLine && (
                    <p className="text-xs text-amber-700">
                      This product has no sales unit configured. Contact your administrator.
                    </p>
                  )}
                  {selectedUnitForLine && selectedPriceForLine === "" && (
                    <p className="text-xs text-amber-700">
                      No wholesale price is configured for this product. Contact your administrator.
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Section C — Current order lines */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-700">
                  Order Lines
                  {lines.length > 0 && (
                    <span className="ml-2 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-700">
                      {lines.length}
                    </span>
                  )}
                </h3>
              </div>
              <div className="rounded-lg border border-slate-200 overflow-hidden">
                <OrderLinesTable
                  lines={lines}
                  showRemove
                  onRemove={(productId) =>
                    setLines((previous) =>
                      previous.filter((l) => l.productId !== productId),
                    )
                  }
                />
                {lines.length > 0 && (
                  <OrderTotals
                    grandTotal={grandTotal}
                    discountAmount={0}
                    finalTotal={grandTotal}
                  />
                )}
              </div>
            </div>
          </div>
        )}

        {/* ── STEP 2: Review ────────────────────────────────────────────── */}
        {step === 2 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-slate-800">
                Review Order
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Confirm the order lines. Apply a reduction if agreed with the customer.
              </p>
            </div>

            {/* Customer info */}
            <SectionCard title="Customer">
              <div className="space-y-1">
                <p className="font-medium text-slate-800">{displayCustomerName || "—"}</p>
                {displayCustomerPhone && (
                  <p className="text-sm text-slate-600">{displayCustomerPhone}</p>
                )}
                {displayShippingAddress && (
                  <p className="text-sm text-slate-600">{displayShippingAddress}</p>
                )}
                <p className="text-sm text-slate-500">Type: {displayCustomerType || "—"}</p>
                {outstandingBalance !== null && (
                  <p className="mt-2 text-sm">
                    <span className="text-slate-500">Previous outstanding: </span>
                    <span
                      className={
                        previousOutstanding > 0
                          ? "font-medium text-amber-700"
                          : "font-medium text-green-700"
                      }
                    >
                      {formatCurrency(previousOutstanding)}
                    </span>
                  </p>
                )}
              </div>
            </SectionCard>

            {/* Stock shortages warning */}
            {stockShortages.length > 0 && (
              <Alert type="warning" dismissible={false}>
                <div className="font-medium mb-1">Stock shortage detected</div>
                <ul className="list-disc list-inside text-sm space-y-0.5">
                  {stockShortages.map((line) => (
                    <li key={line.productId}>
                      {line.productName}: ordered {formatNumber(line.quantity)},
                      available {formatNumber(line.available)} — short by{" "}
                      {formatNumber(line.quantity - line.available)}
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-sm">
                  The order can still be placed; affected items will be backorders.
                </p>
              </Alert>
            )}

            {/* Order lines + reduction + totals */}
            <div className="rounded-lg border border-slate-200 overflow-hidden">
              <OrderLinesTable lines={lines} showRemove={false} />
              <OrderTotals
                grandTotal={grandTotal}
                discountAmount={discountAmount}
                finalTotal={finalTotal}
                editableDiscount={{ value: discount }}
                onDiscountChange={(val) => setDiscount(val)}
              />
            </div>

            {/* Account summary */}
            <AccountSummaryBox
              finalTotal={finalTotal}
              previousOutstanding={previousOutstanding}
              paymentAtVoucher={paymentAtVoucher}
              amountDue={amountDue}
              newOutstanding={newOutstanding}
            />
          </div>
        )}

        {/* ── STEP 3: Payment ───────────────────────────────────────────── */}
        {step === 3 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-slate-800">
                Payment (Optional)
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Record a payment now, or leave unchecked to record it later.
              </p>
            </div>

            {/* Account summary */}
            <AccountSummaryBox
              finalTotal={finalTotal}
              previousOutstanding={previousOutstanding}
              paymentAtVoucher={paymentAtVoucher}
              amountDue={amountDue}
              newOutstanding={newOutstanding}
            />

            {/* Payment toggle */}
            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 rounded border-slate-300 accent-blue-600"
                checked={recordingPayment}
                onChange={(event) => {
                  setRecordingPayment(event.target.checked);
                  if (event.target.checked)
                    setPayment((previous) => ({
                      ...previous,
                      amount: amountDue > 0 ? amountDue : previous.amount,
                    }));
                }}
              />
              <div>
                <p className="font-medium text-slate-800">
                  Record a payment now
                </p>
                <p className="text-sm text-slate-500">
                  Payments reduce the customer's outstanding balance. You can record it later instead.
                </p>
              </div>
            </label>

            {/* Payment fields */}
            {recordingPayment && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-4 space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Input
                    label="Amount (MMK)"
                    type="number"
                    min={0}
                    max={amountDue}
                    step="1000"
                    value={payment.amount}
                    onChange={(event) =>
                      setPayment((previous) => ({
                        ...previous,
                        amount: parseNumber(event.target.value) || 0,
                      }))
                    }
                    containerClassName="mb-0"
                  />
                  <Select
                    label="Payment Method"
                    options={PAYMENT_METHOD_OPTIONS}
                    value={payment.method}
                    onChange={(event) =>
                      setPayment((previous) => ({
                        ...previous,
                        method: event.target.value,
                      }))
                    }
                    containerClassName="mb-0"
                  />
                  <Input
                    label="Reference No."
                    value={payment.referenceNo}
                    onChange={(event) =>
                      setPayment((previous) => ({
                        ...previous,
                        referenceNo: event.target.value,
                      }))
                    }
                    placeholder="Cheque no., transfer ref…"
                    containerClassName="mb-0"
                  />
                </div>
                {parseNumber(payment.amount) > amountDue && (
                  <Alert type="warning" dismissible={false}>
                    Payment amount exceeds the total amount due (
                    {formatCurrency(amountDue)}). Adjust if this is not intentional.
                  </Alert>
                )}
              </div>
            )}
          </div>
        )}

        {/* ── STEP 4: Confirmation ──────────────────────────────────────── */}
        {step === 4 && !createdRef && (
          <div className="space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-slate-800">
                Confirm & Place Order
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Review the final summary below, then place the order.
              </p>
            </div>

            {/* Customer */}
            <SectionCard title="Customer">
              <div className="space-y-1">
                <p className="font-medium text-slate-800">{displayCustomerName || "—"}</p>
                {displayCustomerPhone && (
                  <p className="text-sm text-slate-600">{displayCustomerPhone}</p>
                )}
                <p className="text-sm text-slate-500">
                  Shipping: {displayShippingAddress || "—"}
                </p>
              </div>
            </SectionCard>

            {/* Stock shortage alert on confirmation */}
            {stockShortages.length > 0 && (
              <Alert type="warning" dismissible={false}>
                <div className="font-medium mb-1">Stock shortage warning</div>
                <ul className="list-disc list-inside text-sm space-y-0.5">
                  {stockShortages.map((line) => (
                    <li key={line.productId}>
                      {line.productName}: ordered {formatNumber(line.quantity)},
                      available {formatNumber(line.available)} — short by{" "}
                      {formatNumber(line.quantity - line.available)}
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-sm">
                  The order can still be placed; affected items will be backorders.
                </p>
              </Alert>
            )}

            {/* Lines summary */}
            <SectionCard title={`Order Lines (${lines.length})`}>
              <div className="-mx-4 -my-4">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[480px] text-sm text-left">
                    <thead className="bg-slate-100 text-slate-600">
                      <tr>
                        <th className="px-4 py-2 font-medium">Product</th>
                        <th className="px-4 py-2 font-medium">Unit</th>
                        <th className="px-4 py-2 text-right font-medium">Price</th>
                        <th className="px-4 py-2 text-right font-medium">Qty</th>
                        <th className="px-4 py-2 text-right font-medium">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {lines.map((line) => (
                        <tr key={line.productId}>
                          <td className="px-4 py-2 font-medium text-slate-800">{line.productName}</td>
                          <td className="px-4 py-2 text-slate-600">{line.unitName || "—"}</td>
                          <td className="px-4 py-2 text-right">{formatCurrency(line.unitPrice)}</td>
                          <td className="px-4 py-2 text-right">{formatNumber(line.quantity)}</td>
                          <td className="px-4 py-2 text-right font-medium">
                            {formatCurrency(line.unitPrice * line.quantity)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="px-4 pt-2 pb-3 space-y-1 border-t border-slate-200 bg-slate-50">
                  <SummaryRow label="Subtotal" value={formatCurrency(grandTotal)} />
                  {discountAmount > 0 && (
                    <SummaryRow
                      label="Reduction"
                      value={`− ${formatCurrency(discountAmount)}`}
                      valueClassName="text-red-600"
                    />
                  )}
                  <SummaryRow
                    label="Final Total"
                    value={formatCurrency(finalTotal)}
                    valueClassName="font-bold text-slate-900"
                  />
                </div>
              </div>
            </SectionCard>

            {/* Payment summary */}
            {recordingPayment && (
              <SectionCard title="Payment">
                <SummaryRow
                  label={payment.method}
                  value={formatCurrency(payment.amount)}
                />
                {payment.referenceNo && (
                  <p className="mt-1 text-xs text-slate-500">
                    Ref: {payment.referenceNo}
                  </p>
                )}
              </SectionCard>
            )}

            {/* Account summary */}
            <AccountSummaryBox
              finalTotal={finalTotal}
              previousOutstanding={previousOutstanding}
              paymentAtVoucher={paymentAtVoucher}
              amountDue={amountDue}
              newOutstanding={newOutstanding}
            />

            {/* Notes */}
            <Input
              label="Order Notes (optional)"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Any notes for this order…"
              containerClassName="mb-0"
            />
          </div>
        )}

        {/* ── Step navigation ───────────────────────────────────────────── */}
        {!createdRef && (
          <div className="mt-8 flex items-center justify-between border-t border-slate-100 pt-5">
            <Button
              variant="secondary"
              onClick={goBack}
              disabled={step === 0 || submitting}
            >
              ← Back
            </Button>

            <div className="flex items-center gap-3">
              {step < STEPS.length - 1 && !canProceed() && (
                <p className="text-sm text-slate-500">
                  {step === 0
                    ? "Select a customer to continue."
                    : "Add at least one product to continue."}
                </p>
              )}
              {step === STEPS.length - 1 ? (
                <Button
                  variant="primary"
                  disabled={submitting}
                  loading={submitting}
                  onClick={() => setConfirmOpen(true)}
                >
                  Place Order
                </Button>
              ) : (
                <Button
                  variant="primary"
                  onClick={goNext}
                  disabled={!canProceed() || submitting}
                >
                  Continue →
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Confirmation dialog */}
      <ConfirmationDialog
        isOpen={confirmOpen}
        onClose={() => {
          if (!submitting) setConfirmOpen(false);
        }}
        onConfirm={() => {
          if (!submitting) {
            setConfirmOpen(false);
            submit();
          }
        }}
        title="Place Wholesale Order"
        message={`Place this wholesale order for ${displayCustomerName || "the selected customer"}?\n\nFinal Total: ${formatCurrency(finalTotal)}\nPrevious Outstanding: ${formatCurrency(previousOutstanding)}\nTotal Amount Due: ${formatCurrency(amountDue)}${paymentAtVoucher > 0 ? `\nPayment: ${formatCurrency(paymentAtVoucher)}` : ""}\nNew Outstanding: ${formatCurrency(newOutstanding)}`}
        confirmLabel="Place Order"
        destructive={false}
        loading={submitting}
      />
    </section>
  );
}
