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
  StepIndicator,
  ConfirmationDialog,
  Pagination,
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
} from "../utils/salesHelpers";
import {
  buildWholesaleLine,
  repriceWholesaleLines,
} from "../utils/wholesaleCatalog";

const STEPS = [
  { label: "Customer", description: "Choose a wholesale customer" },
  { label: "Products", description: "Add products at wholesale prices" },
  { label: "Review", description: "Confirm order lines and total" },
  { label: "Payment", description: "Optionally record a customer payment" },
  { label: "Confirmation", description: "Place the order" },
];

export default function WholesaleOrderPage() {
  const checkoutKeyRef = useRef(null);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const preselectedCustomer = searchParams.get("customer");
  const [productSearch, setProductSearch] = useState("");
  const [debouncedProductSearch, setDebouncedProductSearch] = useState("");
  const [productPage, setProductPage] = useState(1);
  const [productPageSize, setProductPageSize] = useState(25);
  const [productDropdownOpen, setProductDropdownOpen] = useState(false);
  const [highlightedProductIndex, setHighlightedProductIndex] = useState(0);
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

  const [step, setStep] = useState(0);
  const [customerId, setCustomerId] = useState(preselectedCustomer || "");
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
  const [payment, setPayment] = useState({
    method: "Bank Transfer",
    amount: 0,
    referenceNo: "",
  });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [createdRef, setCreatedRef] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedProductSearch(productSearch);
      setProductPage(1);
      setSelectedProductId("");
    }, 300);
    return () => clearTimeout(timer);
  }, [productSearch]);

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

  // Derive pre-selected customer details from the query parameter.

// Open the product dropdown automatically once the initial product list has loaded.
useEffect(() => {
  if (!catalogLoading && products.length > 0 && !productDropdownOpen && debouncedProductSearch) {
    setProductDropdownOpen(true);
  }
}, [catalogLoading, products, productDropdownOpen, debouncedProductSearch]);

// If there is no search term, do not show any product options.
const filteredProductOptions = debouncedProductSearch
  ? products
      .filter((product) => !lines.some((line) => Number(line.productId) === Number(product.productId)))
      .map((product) => ({
        value: String(product.productId),
        label: product.productName,
      }))
  : [];

// Use the filtered list for rendering.
const productOptions = filteredProductOptions;
  const preselectedCustomerObj = useMemo(() => {
    if (!preselectedCustomer || allCustomers.length === 0) return null;
    return (
      wholesaleCustomers.find(
        (c) => String(c.customerId) === String(preselectedCustomer),
      ) || null
    );
  }, [preselectedCustomer, wholesaleCustomers, allCustomers.length]);

  // Display fields: use the pre-selected customer when available, otherwise the
  // values set by the user via the Select onChange handler.
  const displayCustomerName = preselectedCustomerObj
    ? preselectedCustomerObj.customerName || ""
    : customerName;
  const displayShippingAddress = preselectedCustomerObj
    ? preselectedCustomerObj.deliveryAddress || ""
    : shippingAddress;
  const displayCustomerType = preselectedCustomerObj
    ? preselectedCustomerObj.customerType || ""
    : customerType;
  const displayCustomerPhone = preselectedCustomerObj
    ? preselectedCustomerObj.phone || ""
    : customerPhone;

  // Fetch outstanding balance for the pre-selected customer.
  useEffect(() => {
    if (preselectedCustomerObj) {
      fetchOutstanding(String(preselectedCustomerObj.customerId));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselectedCustomerObj?.customerId]);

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

  const discountAmount = parseNumber(discount);
  const grandTotal = useMemo(() => sumItemsTotal(lines), [lines]);
  const finalTotal = useMemo(
    () => grandTotal - discountAmount,
    [grandTotal, discountAmount],
  );

  const stockShortages = useMemo(
    () =>
      lines.filter((line) => Number(line.quantity) > Number(line.available)),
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

  async function addLine(productId, quantity) {
    const product = products.find(
      (p) => Number(p.productId) === Number(productId),
    );
    if (!product) return;
    const units = getSalesUnits(unitsByProduct[product.productId] || []);
    const unit = units[0];
    const pricingRules = pricingByProduct[product.productId] || [];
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
    setQuantityInput(1);
  }

  const selectedProductForLine = products.find(
    (product) => String(product.productId) === String(selectedProductId),
  );
  const selectedUnitForLine = selectedProductForLine
    ? getSalesUnits(unitsByProduct[selectedProductForLine.productId] || [])[0]
    : null;
  const selectedPriceForLine = selectedProductForLine
    ? resolveUnitPrice(
        pricingByProduct[selectedProductForLine.productId] || [],
        selectedUnitForLine,
        "Wholesale",
        customerId,
      )
    : "";
  const canAddSelectedLine =
    !!selectedProductId &&
    !!selectedUnitForLine &&
    selectedPriceForLine !== "" &&
    !!quantityInput &&
    quantityInput > 0;



console.log({
  productDropdownOpen,
  productOptionsCount: productOptions.length,
  catalogLoading,
  step,
});
  console.log("Products from hook:", products);
  console.log("Product options:", productOptions);
  console.log("Product options count:", productOptions.length);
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

  function goNext() {
    if (!canProceed()) return;
    setStep((previous) => Math.min(previous + 1, STEPS.length - 1));
  }

  function goBack() {
    setStep((previous) => Math.max(previous - 1, 0));
  }

  if (catalogLoading && products.length === 0 && !debouncedProductSearch)
    return <LoadingState text="Loading catalog..." />;

  return (
    <section>
      <StepIndicator steps={STEPS} currentStep={step} />
      {(error || catalogError) && (
        <Alert
          type="error"
          dismissible
          onDismiss={() => setError("")}
          className="mt-4"
        >
          {error || catalogError}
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
          className="mt-4"
        >
          Wholesale order {createdRef} created successfully.{" "}
          <Link className="font-medium underline" to="/sales/wholesale">
            View list
          </Link>
        </Alert>
      )}

      <div className="mt-6 rounded-xl bg-white p-6 shadow">
        {step === 0 && (
          <div className="space-y-3">
            <Select
              id="wholesale-customer"
              label="Customer"
              options={customerOptions}
              placeholder="Select a wholesale customer"
              value={customerId}
              onChange={(event) => {
                const customer = wholesaleCustomers.find(
                  (c) => String(c.customerId) === event.target.value,
                );
                const nextCustomerId = event.target.value;
                setCustomerId(nextCustomerId);
                setLines((previous) =>
                  repriceWholesaleLines(previous, nextCustomerId),
                );
                setCustomerName(customer?.customerName || "");
                setShippingAddress(customer?.deliveryAddress || "");
                setCustomerType(customer?.customerType || "");
                setCustomerPhone(customer?.phone || "");
                fetchOutstanding(event.target.value);
              }}
              required
            />
            <p className="text-xs text-slate-500">
              To onboard a new wholesale customer, open Customers and create it
              as Wholesale (customerType), then refresh this page.
            </p>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-4">
            <div className="space-y-3">
              <div className="relative">
                <Input
                  id="wholesale-product-search"
                  label="Search products"
                  placeholder="Search product names"
                  value={productSearch}
                  onChange={(event) => {
                    setProductSearch(event.target.value);
                    setSelectedProductId("");
                    setProductPage(1);
                    setProductDropdownOpen(true);
                    setHighlightedProductIndex(0);
                  }}
                  onFocus={() => setProductDropdownOpen(true)}
                  onBlur={() => {
                    if (!catalogLoading) {
                      window.setTimeout(() => setProductDropdownOpen(false), 150);
                    }
                  }}
                  containerClassName="mb-0"
                />
                {productDropdownOpen && (
                  <div className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                    {productOptions.length > 0 ? (
                      <ul className="divide-y divide-slate-100">
                        {productOptions.map((option, index) => (
                          <li key={option.value}>
                            <button
                              type="button"
                              className={`block w-full px-3 py-2 text-left text-sm ${index === highlightedProductIndex ? "bg-blue-50 text-blue-700" : "text-slate-700 hover:bg-slate-50"}`}
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={() => {
                                setSelectedProductId(option.value);
                                setProductDropdownOpen(false);
                              }}
                            >
                              {option.label}
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="px-3 py-2 text-sm text-slate-500">
                        {products.length > 0
                          ? "All products on this page have already been added."
                          : debouncedProductSearch
                            ? "No matching products found."
                            : "No active products are available."}
                      </p>
                    )}
                  </div>
                )}
              </div>
              <p className="text-sm text-slate-500">
                {productPagination
                  ? `${productPagination.totalItems} matching products`
                  : "Search the wholesale catalogue"}
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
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
              />
              <div className="sm:col-span-2 flex items-end">
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-11"
                  disabled={!canAddSelectedLine}
                  onClick={() =>
                    addLine(selectedProductId, parseInt(quantityInput, 10) || 1)
                  }
                >
                  Add Line
                </Button>
              </div>
            </div>
            {productPagination && (
              <Pagination
                currentPage={productPagination.currentPage}
                totalPages={productPagination.totalPages}
                totalItems={productPagination.totalItems}
                pageSize={productPagination.pageSize}
                pageSizeOptions={[10, 25, 50]}
                onPageChange={(page) => {
                  setSelectedProductId("");
                  setProductPage(page);
                }}
                onPageSizeChange={(size) => {
                  setSelectedProductId("");
                  setProductPageSize(size);
                  setProductPage(1);
                }}
              />
            )}
            {selectedProductId &&
              (() => {
                const product = products.find(
                  (p) => String(p.productId) === String(selectedProductId),
                );
                if (!product) return null;
                const units = getSalesUnits(
                  unitsByProduct[product.productId] || [],
                );
                const unit = units[0];
                const unitName = unit?.unitName || "";
                const price = resolveUnitPrice(
                  pricingByProduct[product.productId] || [],
                  unit,
                  "Wholesale",
                  customerId,
                );
                const avail = getAvailability(product.productId);
                const warehouses = (avail?.warehouses || []).filter(
                  (w) => !unitName || w.unit === unitName,
                );
                const totalQty = warehouses.reduce(
                  (sum, w) => sum + parseNumber(w.quantity),
                  0,
                );
                return (
                  <div className="rounded-lg bg-slate-50 p-4">
                    <p className="text-sm text-slate-600">Selected product</p>
                    <p className="font-medium">{product.productName}</p>
                    <p className="text-sm text-slate-600">
                      Sales unit: {unitName || "No sales unit configured"} |
                      Wholesale price:{" "}
                      {price !== ""
                        ? formatCurrency(price)
                        : "No wholesale price configured"}{" "}
                      | Stock:{" "}
                      {avail
                        ? `${formatNumber(totalQty)} ${unitName || ""}`.trim()
                        : "Availability not loaded"}
                    </p>
                    {warehouses.length > 0 && (
                      <div className="mt-2 grid grid-cols-1 gap-1 text-xs text-slate-600 sm:grid-cols-2">
                        {warehouses.map((w) => (
                          <span key={w.warehouseId}>
                            {w.warehouseName}: {formatNumber(w.quantity)}{" "}
                            {w.unit}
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
                      <td className="px-3 py-2 text-right">
                        {formatCurrency(line.unitPrice)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatNumber(line.quantity)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <span
                          className={
                            line.quantity > line.available
                              ? "text-red-600"
                              : "text-slate-700"
                          }
                        >
                          {formatNumber(line.available)}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatCurrency(line.unitPrice * line.quantity)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setLines((previous) =>
                              previous.filter(
                                (l) => l.productId !== line.productId,
                              ),
                            )
                          }
                        >
                          Remove
                        </Button>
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
              <p className="font-medium">{displayCustomerName || "—"}</p>
              {displayCustomerPhone && (
                <p className="text-sm text-slate-500">{displayCustomerPhone}</p>
              )}
              {displayShippingAddress && (
                <p className="text-sm text-slate-500">
                  {displayShippingAddress}
                </p>
              )}
              <p className="text-sm text-slate-500">
                Type: {displayCustomerType || "—"}
              </p>
              {outstandingBalance !== null && (
                <p className="text-sm text-slate-500">
                  Previous Outstanding:{" "}
                  <span
                    className={
                      previousOutstanding > 0
                        ? "text-red-600"
                        : "text-green-700"
                    }
                  >
                    {formatCurrency(previousOutstanding)}
                  </span>
                </p>
              )}
            </div>
            {stockShortages.length > 0 && (
              <Alert type="warning" dismissible={false}>
                <div className="font-medium mb-1">Stock shortage detected</div>
                <ul className="list-disc list-inside text-sm">
                  {stockShortages.map((line) => (
                    <li key={line.productId}>
                      {line.productName}: ordered {formatNumber(line.quantity)},
                      available {formatNumber(line.available)} — short by{" "}
                      {formatNumber(line.quantity - line.available)}
                    </li>
                  ))}
                </ul>
              </Alert>
            )}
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
                    <td className="px-3 py-2 text-right">
                      {formatCurrency(line.unitPrice)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {formatNumber(line.quantity)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {formatCurrency(line.unitPrice * line.quantity)}
                    </td>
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
                <span className="text-sm font-medium text-slate-700">
                  Final Total
                </span>
                <span className="font-bold">{formatCurrency(finalTotal)}</span>
              </div>
            </div>
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
              <p className="text-sm font-medium text-blue-800">
                Account Summary
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                <div>
                  <span className="text-blue-700">Voucher Total:</span>
                  <span className="float-right font-medium">
                    {formatCurrency(finalTotal)}
                  </span>
                </div>
                <div>
                  <span className="text-blue-700">Previous Outstanding:</span>
                  <span className="float-right font-medium">
                    {formatCurrency(previousOutstanding)}
                  </span>
                </div>
                <div>
                  <span className="text-blue-700 font-medium">
                    Total Amount Due:
                  </span>
                  <span className="float-right font-bold">
                    {formatCurrency(amountDue)}
                  </span>
                </div>
                <div>
                  <span className="text-blue-700">Payment:</span>
                  <span className="float-right font-medium">
                    {formatCurrency(paymentAtVoucher)}
                  </span>
                </div>
                <div className="col-span-2 border-t border-blue-200 pt-2">
                  <span className="text-blue-700 font-medium">
                    New Outstanding:
                  </span>
                  <span
                    className={`float-right text-lg font-bold ${newOutstanding > 0 ? "text-red-600" : "text-green-700"}`}
                  >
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
              <p className="text-sm font-medium text-blue-800">
                Account Summary
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                <div>
                  <span className="text-blue-700">Voucher Total:</span>
                  <span className="float-right font-medium">
                    {formatCurrency(finalTotal)}
                  </span>
                </div>
                <div>
                  <span className="text-blue-700">Previous Outstanding:</span>
                  <span className="float-right font-medium">
                    {formatCurrency(previousOutstanding)}
                  </span>
                </div>
                <div>
                  <span className="text-blue-700 font-medium">
                    Total Amount Due:
                  </span>
                  <span className="float-right font-bold">
                    {formatCurrency(amountDue)}
                  </span>
                </div>
                <div>
                  <span className="text-blue-700">Payment:</span>
                  <span className="float-right font-medium">
                    {formatCurrency(paymentAtVoucher)}
                  </span>
                </div>
                <div className="col-span-2 border-t border-blue-200 pt-2">
                  <span className="text-blue-700 font-medium">
                    New Outstanding:
                  </span>
                  <span
                    className={`float-right text-lg font-bold ${newOutstanding > 0 ? "text-red-600" : "text-green-700"}`}
                  >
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
                  if (event.target.checked)
                    setPayment((previous) => ({
                      ...previous,
                      amount: newOutstanding,
                    }));
                }}
              />
              <div>
                <p className="font-medium">Record a payment now</p>
                <p className="text-sm text-slate-500">
                  Payments are customer-level and reduce the customer's
                  outstanding balance. Leave unchecked to record the payment
                  later.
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
                  onChange={(event) =>
                    setPayment((previous) => ({
                      ...previous,
                      amount: parseNumber(event.target.value) || 0,
                    }))
                  }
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
                  onChange={(event) =>
                    setPayment((previous) => ({
                      ...previous,
                      method: event.target.value,
                    }))
                  }
                />
                <Input
                  label="Reference"
                  value={payment.referenceNo}
                  onChange={(event) =>
                    setPayment((previous) => ({
                      ...previous,
                      referenceNo: event.target.value,
                    }))
                  }
                />
              </div>
            )}
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <div className="rounded-lg bg-slate-50 p-4">
              <p className="text-sm text-slate-600">Customer</p>
              <p className="font-medium">{displayCustomerName || "—"}</p>
              <p className="text-sm text-slate-500">
                Type: {displayCustomerType || "—"}
              </p>
              {displayCustomerPhone && (
                <p className="text-sm text-slate-500">{displayCustomerPhone}</p>
              )}
              <p className="text-sm text-slate-500">
                Shipping: {displayShippingAddress || "—"}
              </p>
            </div>
            {stockShortages.length > 0 && (
              <Alert type="error" dismissible={false} className="mt-4">
                <div className="font-medium mb-1">Stock shortage warning</div>
                <ul className="list-disc list-inside text-sm">
                  {stockShortages.map((line) => (
                    <li key={line.productId}>
                      {line.productName}: ordered {formatNumber(line.quantity)},
                      available {formatNumber(line.available)} — short by{" "}
                      {formatNumber(line.quantity - line.available)}
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-sm">
                  The order can still be placed, but these items will be on
                  backorder until stock arrives.
                </p>
              </Alert>
            )}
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
                  <p className="font-medium text-red-600">
                    {formatCurrency(discountAmount)}
                  </p>
                </>
              ) : null}
              <p className="text-sm text-slate-600 mt-1">Final Total</p>
              <p className="font-bold">{formatCurrency(finalTotal)}</p>
            </div>
            {recordingPayment && (
              <div className="rounded-lg bg-slate-50 p-4">
                <p className="text-sm text-slate-600">Payment</p>
                <p className="font-medium">
                  {formatCurrency(payment.amount)} via {payment.method}
                </p>
              </div>
            )}
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
              <p className="text-sm font-medium text-blue-800">
                Account Summary
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                <div>
                  <span className="text-blue-700">Voucher Total:</span>
                  <span className="float-right font-medium">
                    {formatCurrency(finalTotal)}
                  </span>
                </div>
                <div>
                  <span className="text-blue-700">Previous Outstanding:</span>
                  <span className="float-right font-medium">
                    {formatCurrency(previousOutstanding)}
                  </span>
                </div>
                <div>
                  <span className="text-blue-700 font-medium">
                    Total Amount Due:
                  </span>
                  <span className="float-right font-bold">
                    {formatCurrency(amountDue)}
                  </span>
                </div>
                <div>
                  <span className="text-blue-700">Payment:</span>
                  <span className="float-right font-medium">
                    {formatCurrency(paymentAtVoucher)}
                  </span>
                </div>
                <div className="col-span-2 border-t border-blue-200 pt-2">
                  <span className="text-blue-700 font-medium">
                    New Outstanding:
                  </span>
                  <span
                    className={`float-right text-lg font-bold ${newOutstanding > 0 ? "text-red-600" : "text-green-700"}`}
                  >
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
          <Button
            variant="secondary"
            onClick={goBack}
            disabled={step === 0 || submitting}
          >
            &larr; Back
          </Button>
          {step === STEPS.length - 1 ? (
            <Button
              variant="primary"
              disabled={submitting || !canProceed()}
              onClick={() => setConfirmOpen(true)}
            >
              {submitting ? "Placing..." : "Place Order"}
            </Button>
          ) : (
            <Button
              variant="primary"
              onClick={goNext}
              disabled={!canProceed() || submitting}
            >
              Continue
            </Button>
          )}
        </div>
      </div>

      <ConfirmationDialog
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          submit();
        }}
        title="Place Wholesale Order"
        message={`Create this wholesale order for ${displayCustomerName || "the selected customer"}?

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
