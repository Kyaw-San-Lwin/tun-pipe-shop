import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/client";
import {
  Button,
  Alert,
  LoadingState,
  EmptyState,
  Input,
  Select,
  StatusBadge,
  PageHeader,
  Modal,
} from "../components";
import useSalesCatalog from "../hooks/useSalesCatalog";
import { mergeRetailProductLine, runWithProductAddGuard } from "../utils/retailCart";
import {
  checkoutIdempotencyKey,
  clearCheckoutIdempotencyKey,
} from "../utils/idempotency";
import {
  aggregateAvailabilityByUnit,
  formatCurrency,
  formatSaleReference,
  getSaleDetailPath,
  getSalesUnits,
  parseNumber,
  resolveUnitPrice,
  formatNumber,
  totalAvailableForUnit,
  stockStatusForQuantity,
} from "../utils/salesHelpers";

const blankLine = {
  productId: "",
  productUnitId: "",
  quantity: "1",
  unitPrice: "",
  stock: null,
};

const numberWords = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const tensWords = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];

function integerToWords(value) {
  if (value < 20) return numberWords[value];
  if (value < 100) {
    return `${tensWords[Math.floor(value / 10)]}${value % 10 ? `-${numberWords[value % 10]}` : ""}`;
  }
  if (value < 1000) {
    return `${numberWords[Math.floor(value / 100)]} hundred${value % 100 ? ` ${integerToWords(value % 100)}` : ""}`;
  }
  const scales = [
    [1_000_000_000_000, "trillion"],
    [1_000_000_000, "billion"],
    [1_000_000, "million"],
    [1000, "thousand"],
  ];
  const [scale, name] = scales.find(([threshold]) => value >= threshold);
  const whole = Math.floor(value / scale);
  const remainder = value % scale;
  return `${integerToWords(whole)} ${name}${remainder ? ` ${integerToWords(remainder)}` : ""}`;
}

function amountToWords(amount) {
  const value = Math.max(0, Math.round(parseNumber(amount) * 100) / 100);
  const kyats = Math.floor(value);
  const pyas = Math.round((value - kyats) * 100);
  const kyatText = `${integerToWords(kyats)} kyat${kyats === 1 ? "" : "s"}`;
  const pyaText = pyas
    ? ` and ${integerToWords(pyas)} pya${pyas === 1 ? "" : "s"}`
    : "";
  return `${kyatText}${pyaText} only`;
}

function ProcurementModal({ product, products, isOpen, onClose, onSave }) {
  const [quantity, setQuantity] = useState("");
  const [externalSource, setExternalSource] = useState("");
  const [sellingPrice, setSellingPrice] = useState("");

  if (!product) return null;

  const productName =
    products.find((p) => p.productId === Number(product.productId))
      ?.productName || `Product #${product.productId}`;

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
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            form="procurement-form"
          >
            Create Request
          </Button>
        </>
      }
    >
      <form id="procurement-form" onSubmit={submit} className="space-y-4">
        <Input
          label="Product"
          value={productName}
          disabled
          containerClassName="mb-0"
        />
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
          This posts to External Procurement (Customer Order). Use the dedicated
          Operations pages to receive and fulfil stock.
        </p>
      </form>
    </Modal>
  );
}

function ProductRow({
  product,
  units,
  pricingByProduct,
  availability,
  qtyInSale,
  onAddProduct,
}) {
  const stockByUnit = units.map((unit) => ({
    unit,
    quantity: totalAvailableForUnit(availability, unit.unitName),
    status: stockStatusForQuantity(availability, unit.unitName),
  }));
  const stockedUnits = stockByUnit.filter(({ quantity }) => quantity > 0);
  const preferredUnit = stockedUnits[0]?.unit || units[0];
  const hasStock = stockedUnits.length > 0;
  const price = resolveUnitPrice(
    pricingByProduct[product.productId] || [],
    preferredUnit,
    "Retail",
  );
  const status = !hasStock
    ? "Out of Stock"
    : stockedUnits.some(({ status: unitStatus }) => unitStatus === "Available")
      ? "Available"
      : "Low Stock";
  const stockSummary = hasStock
    ? stockedUnits
        .map(
          ({ unit, quantity }) => `${formatNumber(quantity)} ${unit.unitName}`,
        )
        .join(" · ")
    : `0 ${units[0]?.unitName || "in stock"}`;

  return (
    <div className="group flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50/70">
      <div className="flex-1 min-w-0">
        <div className="font-medium text-slate-800 text-sm leading-tight">
          {product.productName}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span>{units.map((u) => u.unitName).join(", ") || "—"}</span>
          <span className="text-slate-400">·</span>
          <span className="font-medium text-slate-600">
            {price ? formatCurrency(price) : "-"}
          </span>
          <StatusBadge status={status} type="availability" />
          <span>{stockSummary}</span>
          {availability?.warehouses && availability.warehouses.length > 1 && (
            <span className="text-slate-400">
              ({availability.warehouses.length} warehouses)
            </span>
          )}
        </div>
      </div>
      {qtyInSale > 0 && (
        <span className="text-xs font-medium text-slate-500 bg-slate-100 rounded-full px-2 py-0.5">
          {formatNumber(qtyInSale)} in cart
        </span>
      )}
      <Button
        variant={qtyInSale ? "secondary" : "primary"}
        size="sm"
        onClick={() => onAddProduct(product.productId)}
        disabled={!hasStock}
        title={!hasStock ? "This product is out of stock" : undefined}
        className="shrink-0 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {qtyInSale ? `+1` : "Add"}
      </Button>
    </div>
  );
}

export default function RetailSalesPage() {
  const checkoutKeyRef = useRef(null);
  const pendingProductAdds = useRef(new Set());
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState("");
  const [productPage, setProductPage] = useState(1);
  const [productsPerPage, setProductsPerPage] = useState(50);
  const correctProductPage = useCallback((page) => setProductPage(page), []);
  const {
    products,
    unitsByProduct,
    pricingByProduct,
    loading: catalogLoading,
    error: catalogError,
    pagination: productPagination,
    fetchAvailability,
    getAvailability,
  } = useSalesCatalog({
    search: debouncedSearchTerm,
    page: productPage,
    pageSize: productsPerPage,
    onPageOutOfRange: correctProductPage,
  });

  const [lines, setLines] = useState([blankLine]);
  const [notes, setNotes] = useState("");
  const [customerContact, setCustomerContact] = useState({
    name: "",
    address: "",
    phone: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [saleConfirmationOpen, setSaleConfirmationOpen] = useState(false);
  const [error, setError] = useState("");
  const [completedSale, setCompletedSale] = useState(null);
  const [discount, setDiscount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [paymentReference, setPaymentReference] = useState("");
  const [procurementProduct, setProcurementProduct] = useState(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
      setProductPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const paginatedProducts = products;
  const totalItems = productPagination?.totalItems || 0;
  const totalPages = productPagination?.totalPages || 0;

  async function addProduct(productId) {
    setError("");
    try {
      await runWithProductAddGuard(pendingProductAdds.current, productId, async () => {
        const units = getSalesUnits(unitsByProduct[Number(productId)] || []);
        const availability = await fetchAvailability(productId);
        if (!availability) throw new Error("Product availability could not be loaded. Please try again.");
        const byUnit = aggregateAvailabilityByUnit(availability);
        const preferredUnit =
          units.find((unit) => parseNumber(byUnit[unit.unitName]?.quantity) > 0) ||
          units[0];
        const price = resolveUnitPrice(
          pricingByProduct[Number(productId)] || [],
          preferredUnit,
          "Retail",
        );
        const newLine = {
          productId,
          productUnitId: preferredUnit?.productUnitId || "",
          quantity: "1",
          unitPrice: price,
          stock: byUnit,
        };
        setLines((current) => mergeRetailProductLine(current, newLine));
      });
    } catch (requestError) {
      setError(`Could not add product: ${requestError.message || "Product availability could not be loaded."}`);
    }
  }

  function updateLine(index, field, value) {
    setLines((current) =>
      current.map((line, lineIndex) => {
        if (lineIndex !== index) return line;
        const updated = { ...line, [field]: value };
        if (field === "productUnitId") {
          const units = getSalesUnits(
            unitsByProduct[Number(updated.productId)] || [],
          );
          const selectedUnit = units.find(
            (u) => String(u.productUnitId) === String(value),
          );
          updated.unitPrice = resolveUnitPrice(
            pricingByProduct[Number(updated.productId)] || [],
            selectedUnit,
            "Retail",
          );
        }
        return updated;
      }),
    );
  }

  function removeLine(index) {
    setLines((current) =>
      current.length === 1
        ? [blankLine]
        : current.filter((_, lineIndex) => lineIndex !== index),
    );
  }

  const activeLines = useMemo(
    () => lines.filter((line) => line.productId),
    [lines],
  );

  const total = useMemo(
    () =>
      activeLines.reduce(
        (sum, line) =>
          sum + parseNumber(line.quantity) * parseNumber(line.unitPrice),
        0,
      ),
    [activeLines],
  );
  const discountAmount = parseNumber(discount);
  const finalTotal = total - discountAmount;

  const validationError = useMemo(() => {
    for (const line of activeLines) {
      const product = products.find(
        (p) => p.productId === Number(line.productId),
      );
      if (!product)
        return `A line references an unknown product (#${line.productId}).`;
      if (!(parseNumber(line.quantity) > 0))
        return "Quantity must be greater than zero for every line.";
      if (!(parseNumber(line.unitPrice) >= 0))
        return "Unit price must be zero or greater for every line.";
      const units = getSalesUnits(unitsByProduct[Number(line.productId)] || []);
      const unitName =
        units.find(
          (u) => String(u.productUnitId) === String(line.productUnitId),
        )?.unitName || "";
      const available =
        line.stock && line.stock[unitName]?.quantity
          ? parseNumber(line.stock[unitName].quantity)
          : null;
      if (available !== null && parseNumber(line.quantity) > available) {
        return `${product.productName}: requested ${parseNumber(line.quantity)} ${unitName} exceeds available ${available} ${unitName}. Reduce the quantity or request procurement for the shortfall.`;
      }
    }
    if (discountAmount < 0) return "Discount must be zero or greater.";
    if (discountAmount > total)
      return "Discount cannot exceed the order total.";
    return null;
  }, [activeLines, products, unitsByProduct, discountAmount, total]);

  function openSaleConfirmation() {
    const validation = validationError;
    if (validation) {
      return;
    }
    setError("");
    setSaleConfirmationOpen(true);
  }

  async function submitSale() {
    if (validationError) return;
    setSubmitting(true);
    try {
      const adjustedLines = activeLines;
      const payload = {
        saleType: "Retail",
        customerId: null,
        customerContact: {
          name: customerContact.name.trim(),
          address: customerContact.address.trim(),
          phone: customerContact.phone.trim(),
        },
        discount: discountAmount,
        items: adjustedLines.map((line) => ({
          productId: Number(line.productId),
          productUnitId: line.productUnitId,
          quantity: parseNumber(line.quantity),
          unitPrice: parseNumber(line.unitPrice),
        })),
        payment: {
          amount: finalTotal,
          paymentMethod,
          referenceNo: paymentReference.trim() || null,
        },
        notes: notes.trim(),
      };
      const data = await apiRequest("/sales", {
        method: "POST",
        headers: {
          "Idempotency-Key": checkoutIdempotencyKey(checkoutKeyRef, payload),
        },
        body: JSON.stringify(payload),
      });
      clearCheckoutIdempotencyKey(checkoutKeyRef);
      setCompletedSale({
        saleId: data.saleId,
        saleType: data.saleType,
        totalAmount: data.totalAmount,
      });
      setSaleConfirmationOpen(false);
      setLines([blankLine]);
      setNotes("");
    } catch (requestError) {
      setError(`Retail checkout was not completed. When checkout fails, the sale, payment, and stock changes roll back together. Keep this checkout open and retry with the same idempotency key; if the server committed but the response was lost, the retry returns that original transaction. ${requestError.message}`);
    } finally {
      setSubmitting(false);
    }
  }

  function requestProcurement(productId) {
    setProcurementProduct({ productId });
  }

  async function createProcurement(payload) {
    try {
      await apiRequest("/external-procurements", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setError("");
      setProcurementProduct(null);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  function resetSale() {
    clearCheckoutIdempotencyKey(checkoutKeyRef);
    setLines([blankLine]);
    setNotes("");
    setError("");
    setCompletedSale(null);
    setDiscount("");
    setPaymentMethod("Cash");
    setPaymentReference("");
    setCustomerContact({ name: "", address: "", phone: "" });
  }

  if (completedSale) {
    return (
      <section>
        <PageHeader
          title="Retail Sale Completed"
          description={`Reference: ${formatSaleReference(completedSale.saleId, completedSale.saleType)}`}
        >
          <div className="flex gap-2">
            <Link to="/deliveries" state={{ selectSaleId: completedSale.saleId }}>
              <Button variant="secondary" size="sm">
                Arrange Delivery
              </Button>
            </Link>
            <Link to={getSaleDetailPath(completedSale)}>
              <Button variant="secondary" size="sm">
                View Receipt
              </Button>
            </Link>
            <Button variant="primary" size="sm" onClick={resetSale}>
              New Sale
            </Button>
          </div>
        </PageHeader>
        <div className="mt-6 max-w-lg rounded-xl bg-white p-6 shadow">
          <h3 className="text-lg font-semibold text-slate-800">Thank you!</h3>
          <p className="mt-2 text-slate-600">
            {formatSaleReference(completedSale.saleId, completedSale.saleType)}{" "}
            &middot; Total: {formatCurrency(completedSale.totalAmount)}
          </p>
          <div className="mt-6">
            <p className="text-sm font-medium text-slate-600">
              Amount received
            </p>
            <p className="mt-1 text-xl font-semibold text-slate-900">
              {formatCurrency(completedSale.totalAmount)}
            </p>
            <p className="mt-1 text-sm text-slate-600">
              {amountToWords(completedSale.totalAmount)}
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            className="mt-6 w-full"
            onClick={resetSale}
          >
            Start a new sale
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-6">
      <PageHeader title="Retail Sales" description="Create a new walk-in sale">
        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden sm:inline text-xs font-medium text-slate-500">
            Walk-in • Retail
          </span>
        </div>
      </PageHeader>

      {(error || catalogError) && (
        <Alert type="error" dismissible onDismiss={() => setError("")}>
          {error || catalogError}
        </Alert>
      )}
      {validationError && (
        <Alert type="warning" dismissible onDismiss={() => {}}>
          {validationError}
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,0.85fr)_minmax(380px,1.15fr)] xl:gap-6">
        <main>
          <div className="mb-2 flex items-center gap-3">
            <div className="group relative h-11 min-w-0 flex-1">
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-blue-600"
              >
                <circle cx="10.8" cy="10.8" r="6.3" />
                <path strokeLinecap="round" d="m15.5 15.5 4.2 4.2" />
              </svg>
              <Input
                id="product-search"
                type="search"
                aria-label="Search products"
                autoComplete="off"
                placeholder="Search products by name..."
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                containerClassName="mb-0"
                className="!mt-0 h-11 rounded-xl border-slate-200 bg-white py-0 pl-11 pr-11 text-sm leading-5 shadow-sm transition placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-4 focus:ring-blue-100 [&::-webkit-search-cancel-button]:hidden"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm("")}
                  aria-label="Clear product search"
                  className="absolute inset-y-0 right-2 my-auto flex h-7 w-7 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 20 20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    className="h-4 w-4"
                  >
                    <path strokeLinecap="round" d="m5 5 10 10M15 5 5 15" />
                  </svg>
                </button>
              )}
            </div>
          </div>

          <p
            className="mb-2 flex min-h-5 items-center justify-between text-xs text-slate-500"
            aria-live="polite"
          >
            <span>
              {totalItems}{" "}
              {totalItems === 1 ? "product" : "products"} found
            </span>
            {searchTerm !== debouncedSearchTerm && (
              <span className="text-slate-400">Searching…</span>
            )}
          </p>

          <div className="rounded-xl bg-white shadow">
            {catalogLoading ? (
              <LoadingState
                text="Loading products and pricing..."
                className="py-8"
              />
            ) : paginatedProducts.length === 0 ? (
              <EmptyState
                title={
                  searchTerm
                    ? "No products match your search"
                    : "No active products"
                }
                description={
                  searchTerm
                    ? "Try adjusting your search terms."
                    : "No products are currently available for sale."
                }
                className="py-8"
              />
            ) : (
              <ul className="divide-y divide-slate-200">
                {paginatedProducts.map((product) => {
                  const units = getSalesUnits(
                    unitsByProduct[product.productId] || [],
                  );
                  const qtyInSale = activeLines
                    .filter(
                      (line) => Number(line.productId) === product.productId,
                    )
                    .reduce((sum, line) => sum + parseNumber(line.quantity), 0);
                  const availability = getAvailability(product.productId);
                  return (
                    <li key={product.productId}>
                      <ProductRow
                        product={product}
                        units={units}
                        pricingByProduct={pricingByProduct}
                        availability={availability}
                        qtyInSale={qtyInSale}
                        onAddProduct={addProduct}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {totalItems > 0 && (
            <div className="mt-4 flex flex-col items-center justify-between gap-3 px-1 sm:flex-row">
              <span className="text-sm text-slate-500">
                Showing {(productPage - 1) * productsPerPage + 1}-
                {Math.min(
                  productPage * productsPerPage,
                  totalItems,
                )}{" "}
                of {totalItems}
              </span>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <label className="flex items-center gap-2 text-sm text-slate-600">
                  Rows
                  <select
                    name="retailProductsPerPage"
                    value={productsPerPage}
                    onChange={(event) => {
                      setProductsPerPage(Number(event.target.value));
                      setProductPage(1);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-700"
                    aria-label="Products per page"
                  >
                    {[25, 50, 100].map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </label>
                {totalPages > 1 && (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setProductPage((p) => Math.max(1, p - 1))}
                      disabled={productPage === 1}
                    >
                      Previous
                    </Button>
                    <span className="text-sm text-slate-600">
                      Page {productPage} of {totalPages}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        setProductPage((p) => Math.min(totalPages, p + 1))
                      }
                      disabled={productPage === totalPages}
                    >
                      Next
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}
        </main>

        <aside>
          <div className="sticky top-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-800">
                Current Sale
              </h2>
              <span className="text-sm text-slate-500">
                {activeLines.length} item{activeLines.length !== 1 ? "s" : ""}
              </span>
            </div>

            {error && (
              <Alert type="error" dismissible onDismiss={() => setError("")}>
                {error}
              </Alert>
            )}

            <div className="space-y-3">
              {activeLines.map((line, index) => {
                const units = line.productId
                  ? getSalesUnits(unitsByProduct[Number(line.productId)] || [])
                  : [];
                const selectedUnitName =
                  units.find(
                    (u) =>
                      String(u.productUnitId) === String(line.productUnitId),
                  )?.unitName || "";
                const available =
                  line.stock && line.stock[selectedUnitName]?.quantity
                    ? parseNumber(line.stock[selectedUnitName].quantity)
                    : null;
                const exceeds =
                  available !== null && parseNumber(line.quantity) > available;
                const lineTotal =
                  parseNumber(line.quantity) * parseNumber(line.unitPrice);

                return (
                  <div
                    key={index}
                    className={
                      exceeds
                        ? "rounded-lg border border-red-300 bg-white p-3"
                        : "rounded-lg border border-slate-200 bg-white p-3"
                    }
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-slate-800">
                          {products.find(
                            (item) => item.productId === Number(line.productId),
                          )?.productName || `Product #${line.productId}`}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => removeLine(index)}
                        aria-label="Remove line"
                        className="shrink-0 px-2 text-xs text-red-600 hover:bg-red-50 hover:text-red-700"
                      >
                        Remove
                      </Button>
                    </div>

                    <div className="mt-2 grid grid-cols-[minmax(96px,.6fr)_minmax(70px,.6fr)_minmax(85px,.6fr)_minmax(75px,auto)] items-start gap-2">
                      <div className="min-w-0">
                        <span className="mb-1 block h-5 truncate text-sm font-medium leading-5 text-slate-600">
                          Quantity
                        </span>
                        <div className="inline-flex h-9 items-center overflow-hidden rounded-md border border-slate-200">
                          <button
                            type="button"
                            onClick={() =>
                              updateLine(
                                index,
                                "quantity",
                                String(
                                  Math.max(
                                    0.1,
                                    Math.round(
                                      (parseNumber(line.quantity) - 1) * 1000,
                                    ) / 1000,
                                  ),
                                ),
                              )
                            }
                            disabled={parseNumber(line.quantity) <= 0.1}
                            aria-label={`Decrease quantity for ${line.productName}`}
                            className="h-full w-7 shrink-0 text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            −
                          </button>
                          <input
                            type="text"
                            name={`retailSaleQuantity${index}`}
                            inputMode="decimal"
                            aria-label={`Quantity for ${line.productName}`}
                            value={line.quantity}
                            onChange={(event) => {
                              const cleaned = event.target.value.replace(
                                /[^0-9.]/g,
                                "",
                              );
                              const [whole = "", ...fractionParts] =
                                cleaned.split(".");
                              const fraction = fractionParts
                                .join("")
                                .slice(0, 3);
                              const nextQuantity = fractionParts.length
                                ? `${whole}.${fraction}`
                                : whole;
                              updateLine(
                                index,
                                "quantity",
                                Number(nextQuantity) > 0 &&
                                  Number(nextQuantity) < 0.1
                                  ? "0.1"
                                  : nextQuantity,
                              );
                            }}
                            className="h-full w-full min-w-0 border-0 p-0 text-center text-sm font-medium text-slate-800 focus:outline-none focus:ring-0"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateLine(
                                index,
                                "quantity",
                                String(parseNumber(line.quantity) + 1),
                              )
                            }
                            aria-label={`Increase quantity for ${line.productName}`}
                            className="h-full w-7 shrink-0 text-slate-600 hover:bg-slate-100"
                          >
                            +
                          </button>
                        </div>
                      </div>
                      <div className="min-w-0">
                        <span className="mb-1 block h-5 truncate text-sm font-medium leading-5 text-slate-600">
                          Unit
                        </span>
                        <Select
                          value={line.productUnitId}
                          onChange={(event) =>
                            updateLine(
                              index,
                              "productUnitId",
                              event.target.value,
                            )
                          }
                          options={units.map((unit) => ({
                            value: unit.productUnitId,
                            label: unit.unitName,
                          }))}
                          aria-label="Unit"
                          disabled={!line.productId || units.length === 0}
                          containerClassName="!mb-0 min-w-0"
                          className="!mt-0 !h-9 min-w-0 px-1.5 text-sm"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="mb-1 block h-5 truncate text-sm font-medium leading-5 text-slate-600">
                          Price / unit
                        </label>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.unitPrice}
                          onChange={(event) =>
                            updateLine(index, "unitPrice", event.target.value)
                          }
                          aria-label="Price per unit"
                          containerClassName="!mb-0 min-w-0"
                          className="!mt-0 !h-9 min-w-0 px-1.5 text-sm"
                        />
                      </div>
                      <div className="min-w-0">
                        <span className="mb-1 block h-5 truncate text-sm font-medium leading-5 text-slate-600">
                          Total
                        </span>
                        <div
                          className="flex h-9 items-center justify-end truncate text-sm font-semibold text-slate-800"
                          title={formatCurrency(lineTotal)}
                        >
                          {formatCurrency(lineTotal)}
                        </div>
                      </div>
                    </div>
                    {exceeds && (
                      <p className="mt-1 text-xs text-red-600">
                        Quantity exceeds stock
                      </p>
                    )}

                    {exceeds && (
                      <Button
                        variant="ghost"
                        size="xs"
                        className="mt-2 text-amber-600 p-1"
                        onClick={() => requestProcurement(line.productId)}
                      >
                        Request stock
                      </Button>
                    )}
                  </div>
                );
              })}

              {lines.length === 0 && (
                <div className="py-6 text-center text-sm text-slate-500">
                  No product lines yet. Add products from the left.
                </div>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <label htmlFor="retail-sale-notes" className="block text-sm font-medium text-slate-700">
                Notes
              </label>
              <textarea
                id="retail-sale-notes"
                name="retailSaleNotes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                className="input mt-1"
                rows="2"
                placeholder="Delivery instructions or notes"
              />
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <h3 className="text-sm font-medium text-slate-600 mb-3">
                Price Summary
              </h3>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600">Subtotal</span>
                  <span>{formatCurrency(total)}</span>
                </div>
                <div className="flex items-end justify-between gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-slate-600">
                      Price reduction (MMK)
                    </span>
                    <Input
                      type="number"
                      min={0}
                      max={total}
                      step="100"
                      value={discount}
                      onChange={(event) => setDiscount(event.target.value)}
                      placeholder="e.g. 100"
                      containerClassName="mb-0 w-32"
                      size="sm"
                    />
                    <span className="text-xs text-slate-500">
                      Reduces the final total (max {formatCurrency(total)})
                    </span>
                  </label>
                  <span className="font-medium text-red-600">
                    {discountAmount ? formatCurrency(discountAmount) : "-"}
                  </span>
                </div>
                <div className="flex justify-between border-t pt-2 font-semibold">
                  <span className="text-slate-700">Final Total</span>
                  <span className="text-xl text-slate-800">
                    {formatCurrency(finalTotal)}
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-2">
              <Button
                type="button"
                variant="primary"
                onClick={openSaleConfirmation}
                disabled={submitting || activeLines.length === 0}
                className="w-full"
              >
                {submitting ? "Creating..." : "Complete Sale"}
              </Button>
            </div>
          </div>
        </aside>
      </div>

      <ProcurementModal
        product={procurementProduct}
        products={products}
        isOpen={!!procurementProduct}
        onClose={() => setProcurementProduct(null)}
        onSave={createProcurement}
      />

      <Modal
        isOpen={saleConfirmationOpen}
        onClose={() => {
          if (!submitting) setSaleConfirmationOpen(false);
        }}
        title="Confirm Retail Sale"
        size="2xl"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSaleConfirmationOpen(false)}
              disabled={submitting}
            >
              Review Sale
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={submitSale}
              disabled={
                submitting || !!validationError || activeLines.length === 0
              }
            >
              {submitting ? "Processing..." : "Confirm & Complete Sale"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {error && <Alert type="error">{error}</Alert>}
          {validationError && <Alert type="warning">{validationError}</Alert>}
          <p className="text-sm text-slate-600">
            Check the products, quantities, prices, and total before completing
            this sale.
          </p>
          <div className="rounded-lg border border-slate-200 p-3">
            <h4 className="mb-3 text-sm font-semibold text-slate-700">
              Customer details{" "}
              <span className="font-normal text-slate-500">(optional)</span>
            </h4>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Customer name"
                value={customerContact.name}
                onChange={(event) =>
                  setCustomerContact((current) => ({
                    ...current,
                    name: event.target.value,
                  }))
                }
                placeholder="Name"
                containerClassName="mb-0"
                size="sm"
              />
              <Input
                label="Phone number"
                type="tel"
                value={customerContact.phone}
                onChange={(event) =>
                  setCustomerContact((current) => ({
                    ...current,
                    phone: event.target.value,
                  }))
                }
                placeholder="Phone number"
                containerClassName="mb-0"
                size="sm"
              />
              <Input
                label="Address"
                value={customerContact.address}
                onChange={(event) =>
                  setCustomerContact((current) => ({
                    ...current,
                    address: event.target.value,
                  }))
                }
                placeholder="Address"
                containerClassName="mb-0 sm:col-span-2"
                size="sm"
              />
            </div>
          </div>
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2">Product</th>
                  <th className="px-3 py-2 text-right">Quantity</th>
                  <th className="px-3 py-2 text-right">Unit price</th>
                  <th className="px-3 py-2 text-right">Line total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {activeLines.map((line, index) => {
                  const product = products.find(
                    (item) => item.productId === Number(line.productId),
                  );
                  const unitName =
                    getSalesUnits(
                      unitsByProduct[Number(line.productId)] || [],
                    ).find(
                      (unit) =>
                        String(unit.productUnitId) ===
                        String(line.productUnitId),
                    )?.unitName || "—";
                  const quantity = parseNumber(line.quantity);
                  const unitPrice = parseNumber(line.unitPrice);
                  return (
                    <tr
                      key={`${line.productId}-${line.productUnitId}-${index}`}
                    >
                      <td className="px-3 py-2 font-medium text-slate-800">
                        {product?.productName || `Product #${line.productId}`}
                        <span className="block text-xs font-normal text-slate-500">
                          {unitName}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right text-slate-700">
                        {formatNumber(quantity)}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-700">
                        {formatCurrency(unitPrice)}
                      </td>
                      <td className="px-3 py-2 text-right font-medium text-slate-800">
                        {formatCurrency(quantity * unitPrice)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
            <Select
              label="Payment method"
              value={paymentMethod}
              onChange={(event) => setPaymentMethod(event.target.value)}
              options={["Cash", "Bank Transfer", "Cheque", "Other"].map((method) => ({ value: method, label: method }))}
              containerClassName="mb-0"
            />
            <Input
              label="Payment reference (optional)"
              value={paymentReference}
              onChange={(event) => setPaymentReference(event.target.value)}
              placeholder="Receipt or transfer reference"
              containerClassName="mb-0"
            />
            <p className="text-sm text-slate-600 sm:col-span-2">
              Payment due now: <strong>{formatCurrency(finalTotal)}</strong>. Retail checkout is paid in full; sale, payment, and inventory update commit together.
            </p>
          </div>
          {notes.trim() && (
            <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm">
              <span className="font-medium text-slate-700">Notes: </span>
              <span className="text-slate-600">{notes.trim()}</span>
            </div>
          )}
          <div className="ml-auto max-w-xs space-y-2 border-t border-slate-200 pt-3 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span>{formatCurrency(total)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Discount</span>
              <span>{formatCurrency(discountAmount)}</span>
            </div>
            <div className="flex justify-between text-base font-semibold text-slate-900">
              <span>Total due</span>
              <span>{formatCurrency(finalTotal)}</span>
            </div>
          </div>
        </div>
      </Modal>
    </section>
  );
}
