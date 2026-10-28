import { useEffect, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { apiRequest } from "../api/client";
import {
  Button, Alert, Input, Select, LoadingState, StatusBadge, Modal, ConfirmationDialog,
  SaleStatusIndicators,
} from "../components";
import {
  formatCurrency, formatDate, formatSaleReference, computePaymentStatusFromBalance,
  computeDeliveryStatus, parseNumber, formatNumber, availabilityRows,
} from "../utils/salesHelpers";
import { checkoutIdempotencyKey, clearCheckoutIdempotencyKey } from "../utils/idempotency";

const TABS = ["Overview", "Items", "Payments", "Deliveries", "Returns", "Fulfilment"];

export default function SaleDetailPage() {
  const { id } = useParams();
  const paymentKeyRef = useRef(null);
  const returnKeyRef = useRef(null);
  const deliveryKeyRef = useRef(null);

  const [sale, setSale] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState("Overview");
  const [payments, setPayments] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [deliveryLineSummary, setDeliveryLineSummary] = useState(null);
  const [returns, setReturns] = useState([]);
  const [outstanding, setOutstanding] = useState(null);
  const [paymentsLoading, setPaymentsLoading] = useState(true);
  const [deliveriesLoading, setDeliveriesLoading] = useState(true);
  const [returnsLoading, setReturnsLoading] = useState(true);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [deliveryOpen, setDeliveryOpen] = useState(false);
  const [deliveryLoading, setDeliveryLoading] = useState(false);
  const [deliveryError, setDeliveryError] = useState("");
  const [delivery, setDelivery] = useState({ deliveryAddress: "", vehicleType: "", deliverBy: "", deliveredQuantity: "", trackingNumber: "", carrier: "" });
  const [deliveryQuantities, setDeliveryQuantities] = useState({});
  const [procurementOpen, setProcurementOpen] = useState(false);
  const [procurementItem, setProcurementItem] = useState(null);
  const [procurementLoading, setProcurementLoading] = useState(false);
  const [procurementQuantity, setProcurementQuantity] = useState(1);
  const [printRef, setPrintRef] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [fulfilment, setFulfilment] = useState(null);
  const [fulfilmentLoading, setFulfilmentLoading] = useState(false);
  const [fulfilmentAllocations, setFulfilmentAllocations] = useState([]);
  const [fulfilOpen, setFulfilOpen] = useState(false);
  const [fulfilItem, setFulfilItem] = useState(null);
  const [fulfilAllocations, setFulfilAllocations] = useState({});
  const [fulfilLoading, setFulfilLoading] = useState(false);
  const [fulfilError, setFulfilError] = useState("");
  const [fulfilScreen, setFulfilScreen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnItems, setReturnItems] = useState([]);
  const [returnReason, setReturnReason] = useState("");
  const [returnLoading, setReturnLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [paymentReference, setPaymentReference] = useState("");
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [voucherBreakdown, setVoucherBreakdown] = useState(null);

  useEffect(() => {
    let active = true;
    async function loadAll() {
      try {
        const data = await apiRequest(`/sales/${id}`);
        const loaded = data.sale || data;
        if (!active) return;
        setSale(loaded);
        setActiveTab("Overview");
        setPrintRef(formatSaleReference(loaded.saleId, loaded.saleType));

        const customerId = loaded.customerId;
        if (customerId) {
          try {
            const paymentData = await apiRequest(`/reports/customer-payments?customerId=${customerId}`);
            if (active) setPayments(paymentData.payments || []);
          } catch {
            if (active) setPayments([]);
          }
          try {
            const balanceData = await apiRequest("/reports/outstanding-balances");
            if (active && balanceData) {
              const customer = (balanceData.customers || []).find((c) => Number(c.customerId) === Number(customerId));
              setOutstanding(parseNumber(customer?.outstandingBalance));
            }
          } catch {
            if (active) setOutstanding(null);
          }
          try {
            const breakdownData = await apiRequest(`/customers/${customerId}/vouchers/${id}`);
            if (active) setVoucherBreakdown(breakdownData.voucher || null);
          } catch {
            if (active) setVoucherBreakdown(null);
          }
        }
        try {
          const [deliveryData, lineSummary] = await Promise.all([
            apiRequest(`/deliveries?saleId=${loaded.saleId}`),
            apiRequest(`/deliveries/sales/${loaded.saleId}/lines`),
          ]);
          if (active) {
            setDeliveries(deliveryData.deliveries || []);
            setDeliveryLineSummary(lineSummary);
          }
        } catch {
          if (active) {
            setDeliveries([]);
            setDeliveryLineSummary(null);
          }
        }
        try {
          const returnData = await apiRequest("/sales-returns");
          if (active) setReturns((returnData.salesReturns || []).filter((returnItem) => Number(returnItem.saleId) === Number(loaded.saleId)));
        } catch {
          if (active) setReturns([]);
        }
      } catch (requestError) {
        if (active) setError(requestError.message);
      } finally {
        if (active) {
          setLoading(false);
          setPaymentsLoading(false);
          setDeliveriesLoading(false);
          setReturnsLoading(false);
        }
      }
    }
    loadAll();
    return () => { active = false; };
  }, [id, refreshKey]);

  const paymentStatus = sale?.customerId
    ? outstanding !== null ? computePaymentStatusFromBalance(outstanding) : "Pending"
    : "Paid";
  const deliveryStatus = computeDeliveryStatus(deliveries, deliveryLineSummary);
  const items = sale?.items || [];

  async function cancelSale() {
    setCancelLoading(true);
    try {
      await apiRequest(`/sales/${id}/cancel`, { method: "PATCH" });
      setSale((current) => ({ ...current, status: "Cancelled" }));
      setRefreshKey((previous) => previous + 1);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setCancelLoading(false);
      setCancelOpen(false);
    }
  }

  function openDelivery() {
    setDelivery({
      deliveryAddress: "",
      vehicleType: "",
      deliverBy: "",
      deliveredQuantity: "",
      trackingNumber: "",
      carrier: "",
    });
    setDeliveryQuantities(Object.fromEntries((deliveryLineSummary?.lines || []).map((line) => [line.saleItemId, ""])));
    setDeliveryError("");
    setDeliveryOpen(true);
  }

  function closeDeliveryModal() {
    clearCheckoutIdempotencyKey(deliveryKeyRef, `delivery-create-${sale?.saleId}`);
    setDeliveryOpen(false);
  }

  async function createDelivery() {
    if (!delivery.deliveryAddress && !sale.shippingAddress) {
      setDeliveryError("Delivery address is required.");
      return;
    }
    if (!delivery.deliverBy) {
      setDeliveryError("Please enter a scheduled delivery time.");
      return;
    }
    const shipmentItems = (deliveryLineSummary?.lines || []).map((line) => ({
      saleItemId: Number(line.saleItemId),
      quantity: parseNumber(deliveryQuantities[line.saleItemId]) || 0,
    })).filter((line) => line.quantity > 0);
    if (!shipmentItems.length) {
      setDeliveryError("Enter a quantity for at least one sale line.");
      return;
    }
    if (Number(deliveryLineSummary?.legacyUnallocatedQuantity || 0) > 0) {
      setDeliveryError("This order has unallocated legacy delivery quantities. Reconcile its historical deliveries before adding line-level quantities.");
      return;
    }
    setDeliveryLoading(true);
    setDeliveryError("");
    try {
      const payload = {
        saleId: sale.saleId,
        deliveryAddress: (delivery.deliveryAddress || sale.shippingAddress || "").trim(),
        status: "Pending",
        items: shipmentItems,
        vehicleType: delivery.vehicleType || null,
        deliverBy: delivery.deliverBy || null,
        trackingNumber: delivery.trackingNumber || null,
        carrier: delivery.carrier || null,
      };
      const scope = `delivery-create-${sale.saleId}`;
      const idempotencyKey = checkoutIdempotencyKey(deliveryKeyRef, payload, scope);
      await apiRequest("/deliveries", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(payload),
      });
      clearCheckoutIdempotencyKey(deliveryKeyRef, scope);
      setDeliveryOpen(false);
      setRefreshKey((previous) => previous + 1);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setDeliveryLoading(false);
    }
  }

  async function recordPayment() {
    const amount = parseNumber(paymentAmount);
    if (!(amount > 0)) {
      setError("Payment amount must be greater than zero.");
      return;
    }
    if (outstanding !== null && amount > outstanding) {
      setError("Payment amount cannot be greater than the outstanding balance.");
      return;
    }
    setPaymentLoading(true);
    setError("");
    try {
      const payload = {
          customerId: sale.customerId,
          saleId: sale.saleId,
          amount,
          paymentMethod,
          referenceNo: paymentReference.trim() || null,
      };
      const paymentScope = `sale-payment-${sale.saleId}`;
      const idempotencyKey = checkoutIdempotencyKey(paymentKeyRef, payload, paymentScope);
      await apiRequest("/payments", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(payload),
      });
      clearCheckoutIdempotencyKey(paymentKeyRef, paymentScope);
      setPaymentOpen(false);
      setRefreshKey((previous) => previous + 1);
      setMessage(`Payment of ${formatCurrency(amount)} recorded for ${sale.customerName || "the customer"}.`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setPaymentLoading(false);
    }
  }

  function openProcurement(item) {
    setProcurementItem(item);
    setProcurementQuantity(item.quantity > 0 ? item.quantity : 1);
    setProcurementOpen(true);
  }

  async function submitProcurement() {
    if (!procurementItem || !procurementQuantity || procurementQuantity <= 0) return;
    setProcurementLoading(true);
    try {
      await apiRequest("/external-procurements", {
        method: "POST",
        body: JSON.stringify({
          productId: procurementItem.productId,
          quantity: procurementQuantity,
          procurementType: "Customer Order",
          externalSource: `Restock for ${formatSaleReference(sale.saleId, sale.saleType)} — ${procurementItem.productName}`,
        }),
      });
      setProcurementOpen(false);
      setProcurementItem(null);
      setRefreshKey((previous) => previous + 1);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setProcurementLoading(false);
    }
  }

  function openReturn() {
    const returnedByProduct = {};
    returns.forEach((ret) => {
      (ret.items || []).forEach((item) => {
        returnedByProduct[item.productId] = (returnedByProduct[item.productId] || 0) + parseNumber(item.quantity);
      });
    });
    setReturnItems(
      (sale.items || []).map((item) => {
        const sold = parseNumber(item.quantity);
        const returned = parseNumber(returnedByProduct[item.productId]) || 0;
        return {
          productId: item.productId,
          productName: item.productName,
          unit: item.unit,
          productUnitId: item.productUnitId,
          unitPrice: parseNumber(item.unitPrice),
          sold,
          returned,
          returnable: Math.max(0, sold - returned),
          returnQty: 0,
        };
      }),
    );
    setReturnReason("");
    setReturnOpen(true);
  }

  async function loadFulfilment() {
    if (!sale?.items?.length) {
      setFulfilment({});
      setFulfilmentAllocations([]);
      return;
    }
    setFulfilmentLoading(true);
    try {
      const results = await Promise.all(
        sale.items.map((item) => apiRequest(`/inventory/availability/${item.productId}`).catch(() => null)),
      );
      const map = {};
      sale.items.forEach((item, index) => {
        map[item.productId] = results[index];
      });
      setFulfilment(map);

      const allocData = await apiRequest(`/sales/${id}/fulfilment`).catch(() => null);
      if (allocData) setFulfilmentAllocations(allocData.allocations || []);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setFulfilmentLoading(false);
    }
  }

  function openFulfilDialog(item) {
    const avail = fulfilment[item.productId];
    const warehouses = availabilityRows(avail).filter(
      (w) => !item.unit || w.unit === item.unit,
    );
    const ordered = parseNumber(item.quantity);
    const alreadyFulfilled = parseNumber(item.fulfilledQuantity || 0);
    const remaining = Math.max(0, ordered - alreadyFulfilled);

    const allocations = {};
    warehouses.forEach((w) => {
      const existing = (fulfilmentAllocations || []).find(
        (a) => a.saleItemId === item.saleItemId && Number(a.warehouseId) === Number(w.warehouseId),
      );
      allocations[w.warehouseId] = existing ? parseNumber(existing.quantity) : 0;
    });

    setFulfilItem({ ...item, remaining, warehouses, ordered, alreadyFulfilled });
    setFulfilAllocations(allocations);
    setFulfilScreen(false);
    setFulfilError("");
    setFulfilOpen(true);
  }

  function updateFulfilAllocation(warehouseId, value) {
    const qty = Math.max(0, parseNumber(value) || 0);
    setFulfilAllocations((prev) => ({ ...prev, [warehouseId]: qty }));
  }

  function totalAllocated() {
    return Object.values(fulfilAllocations).reduce((sum, v) => sum + parseNumber(v), 0);
  }

  async function submitFulfilment() {
    if (!fulfilItem) return;
    const total = totalAllocated();
    if (total <= 0) {
      setFulfilError("Please enter a quantity to fulfil.");
      return;
    }
    if (total > fulfilItem.remaining) {
      setFulfilError(`Cannot fulfil more than the remaining ${formatNumber(fulfilItem.remaining)} pieces.`);
      return;
    }
    setFulfilLoading(true);
    setFulfilError("");
    try {
      const entries = Object.entries(fulfilAllocations).filter(([, v]) => parseNumber(v) > 0);
      for (const [warehouseId, qty] of entries) {
        const wh = fulfilItem.warehouses.find((w) => Number(w.warehouseId) === Number(warehouseId));
        if (wh && parseNumber(qty) > parseNumber(wh.quantity)) {
          setFulfilError(`${wh.warehouseName} has only ${formatNumber(wh.quantity)} pieces available.`);
          setFulfilLoading(false);
          return;
        }

        await apiRequest(`/sales/${id}/fulfilment/items`, {
          method: "POST",
          body: JSON.stringify({
            saleItemId: fulfilItem.saleItemId,
            productId: fulfilItem.productId,
            productUnitId: fulfilItem.productUnitId,
            warehouseId: Number(warehouseId),
            quantity: parseNumber(qty),
            includeScreen: fulfilScreen,
            reason: `Fulfilment for ${printRef}`,
          }),
        });
      }
      setMessage(`${formatNumber(total)} ${fulfilItem.unit || "pieces"} fulfilled.`);
      setFulfilOpen(false);
      setRefreshKey((prev) => prev + 1);
      await loadFulfilment();
    } catch (requestError) {
      setFulfilError(requestError.message);
    } finally {
      setFulfilLoading(false);
    }
  }

  async function submitReturn(event) {
    event.preventDefault();
    const invalid = returnItems.find((item) => item.returnQty > item.returnable);
    if (invalid) {
      setError(`Return quantity for ${invalid.productName || `#${invalid.productId}`} cannot exceed the remaining returnable quantity of ${invalid.returnable}.`);
      return;
    }
    setReturnLoading(true);
    setError("");
    try {
      const returnPayload = {
        saleId: sale.saleId,
        reason: returnReason.trim() || null,
        status: "Completed",
        items: returnItems
          .filter((item) => parseNumber(item.returnQty) > 0)
          .map((item) => ({
            productId: Number(item.productId),
            productUnitId: item.productUnitId,
            quantity: parseNumber(item.returnQty),
            unitPrice: parseNumber(item.unitPrice),
            subtotal: parseNumber(item.returnQty) * parseNumber(item.unitPrice),
          })),
      };
      const returnKey = checkoutIdempotencyKey(returnKeyRef, returnPayload, "sales-return");
      const data = await apiRequest("/sales-returns", {
        method: "POST",
        headers: { "Idempotency-Key": returnKey },
        body: JSON.stringify(returnPayload),
      });
      clearCheckoutIdempotencyKey(returnKeyRef, "sales-return");
      setReturnOpen(false);
      setRefreshKey((previous) => previous + 1);
      setMessage(`Return #${data.returnId} created. Inventory restored.`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setReturnLoading(false);
    }
  }

  function printVoucher() {
    const breakdown = voucherBreakdown || {};
    const lines = (sale.items || []).map((item) => `  ${item.productName || item.productId} × ${formatNumber(item.quantity)} @ ${formatCurrency(item.unitPrice)} = ${formatCurrency((item.unitPrice || 0) * item.quantity)}`).join("\n");
    const financial = [
      "",
      "--------------------------------------------------",
      `Voucher Total:                  ${formatCurrency(sale.totalAmount)}`,
      `Previous Outstanding:           ${formatCurrency(breakdown.previousOutstanding || 0)}`,
      `Total Amount Due:               ${formatCurrency(breakdown.amountDue || sale.totalAmount)}`,
      `Payment:                        ${formatCurrency(breakdown.paymentAtVoucher || 0)}`,
      `Customer Balance After Voucher:  ${formatCurrency(breakdown.customerBalanceAfterVoucher || sale.totalAmount)}`,
      `Paid to Date:                   ${formatCurrency(breakdown.paidToDate || 0)}`,
      `Voucher Balance:                ${formatCurrency(breakdown.voucherBalance || sale.totalAmount)}`,
      "--------------------------------------------------",
    ].join("\n");
    const blob = new Blob(
      [`${printRef}\nCustomer: ${sale.customerName || sale.customer?.name || "—"}\nDate: ${formatDate(sale.saleDate)}\nStatus: ${sale.status} | Payment: ${paymentStatus} | Delivery: ${deliveryStatus}\n\nItems:\n${lines}\n${financial}`],
      { type: "text/plain" },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${printRef.replace(/\s/g, "_")}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function printItemList() {
    const lines = (sale?.items || []).map((item) => `  ${item.productName || item.productId} x ${formatNumber(item.quantity)}`).join("\n");
    const blob = new Blob([`${printRef}\nItems:\n${lines}`], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${printRef.replace(/\s/g, "_")}_items.txt`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function switchTab(tab) {
    setActiveTab(tab);
    if (tab === "Fulfilment" && sale && !fulfilment && !fulfilmentLoading) {
      loadFulfilment();
    }
  }

  if (loading) return <LoadingState text="Loading sale..." />;

  const renderTabContent = () => {
    switch (activeTab) {
      case "Overview":
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg bg-slate-50 p-4">
                <p className="text-sm text-slate-600">Sale</p>
                <p className="font-medium text-lg">{formatSaleReference(sale.saleId, sale.saleType)}</p>
                <p className="text-sm text-slate-500">{sale.saleType} • {formatDate(sale.saleDate)}</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-4">
                <p className="text-sm text-slate-600">Status</p>
                <StatusBadge status={sale.status} type="order" />
                {sale.saleType === "Wholesale" && sale.fulfilmentStatus && (
                  <div className="mt-2">
                    <StatusBadge status={sale.fulfilmentStatus} type="fulfilment" />
                  </div>
                )}
              </div>
              <div className="rounded-lg bg-slate-50 p-4">
                <p className="text-sm text-slate-600">Customer</p>
                <p className="font-medium">{sale.customerName || sale.customer?.name || "Walk-in"}</p>
                {sale.customerPhone && <p className="text-sm text-slate-600">{sale.customerPhone}</p>}
                {(sale.customerAddress || sale.shippingAddress) && <p className="text-sm text-slate-600">{sale.customerAddress || sale.shippingAddress}</p>}
              </div>
              <div className="rounded-lg bg-slate-50 p-4">
                <p className="text-sm text-slate-600">Totals</p>
                <p className="font-medium text-lg">{formatCurrency(sale.totalAmount)}</p>
                {parseNumber(sale.discount) > 0 && (
                  <p className="text-xs text-slate-500">
                    Includes discount of {formatCurrency(sale.discount)} (subtotal {formatCurrency(parseNumber(sale.totalAmount) + parseNumber(sale.discount))})
                  </p>
                )}
              </div>
              <div className="rounded-lg bg-slate-50 p-4">
                <SaleStatusIndicators
                  sale={sale}
                  paymentStatus={paymentStatus}
                  deliveries={deliveries}
                  outstandingBalance={sale.customerId ? outstanding : undefined}
                />
              </div>
              <div className="rounded-lg bg-slate-50 p-4 flex flex-col gap-2">
                <Button variant="outline" size="sm" onClick={printVoucher}>Print Voucher</Button>
                {sale.status === "Completed" && (
                  <Button variant="outline" size="sm" onClick={openDelivery}>
                    New Delivery
                  </Button>
                )}
                {sale.customerId && (
                  <Button variant="outline" size="sm" onClick={() => {
                    setPaymentAmount("");
                    setPaymentMethod("Cash");
                    setPaymentReference(`Sale ${printRef}`);
                    setPaymentOpen(true);
                  }}>
                    Record Payment
                  </Button>
                )}
                {sale.status === "Completed" && (
                  <Button variant="outline" size="sm" onClick={openReturn}>
                    Create Sales Return
                  </Button>
                )}
                {sale.status !== "Cancelled" && (
                  <Button variant="ghost" size="sm" onClick={() => setCancelOpen(true)}>Cancel Sale</Button>
                )}
              </div>
            </div>
            {sale.notes && (
              <div className="rounded-lg bg-slate-50 p-4">
                <p className="text-sm text-slate-600">Notes</p>
                <p className="text-sm">{sale.notes}</p>
              </div>
            )}
            {voucherBreakdown && sale.saleType === "Wholesale" && (
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
                <p className="text-sm font-medium text-blue-800">Voucher Financial Summary</p>
                <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <span className="text-blue-700">Voucher Total:</span>
                    <span className="float-right font-medium">{formatCurrency(voucherBreakdown.voucherTotal)}</span>
                  </div>
                  <div>
                    <span className="text-blue-700">Previous Outstanding:</span>
                    <span className="float-right font-medium">{formatCurrency(voucherBreakdown.previousOutstanding)}</span>
                  </div>
                  <div>
                    <span className="text-blue-700 font-medium">Total Amount Due:</span>
                    <span className="float-right font-bold">{formatCurrency(voucherBreakdown.amountDue)}</span>
                  </div>
                  <div>
                    <span className="text-blue-700">Payment at Voucher:</span>
                    <span className="float-right font-medium">{formatCurrency(voucherBreakdown.paymentAtVoucher)}</span>
                  </div>
                  <div className="col-span-2 border-t border-blue-200 pt-2">
                    <span className="text-blue-700 font-medium">Customer Balance After Voucher:</span>
                    <span className="float-right text-lg font-bold">{formatCurrency(voucherBreakdown.customerBalanceAfterVoucher)}</span>
                  </div>
               <div className="col-span-2 border-t border-blue-200 pt-2">
                     <span className="text-blue-700 font-medium">Paid to Date:</span>
                     <span className="float-right font-medium">{formatCurrency(voucherBreakdown.paidToDate)}</span>
                   </div>
                   <div className="col-span-2 border-t border-blue-200 pt-2">
                     <span className="text-blue-700 font-medium">Payment Status:</span>
                     <span className="float-right">
                       <StatusBadge status={voucherBreakdown.paymentStatus || "UNPAID"} type="order" />
                     </span>
                   </div>
                  <div className="col-span-2">
                    <span className="text-blue-700 font-medium">Voucher Balance:</span>
                    <span className="float-right text-lg font-bold">{formatCurrency(voucherBreakdown.voucherBalance)}</span>
                  </div>
                </div>
                {voucherBreakdown.allocations?.length > 0 && (
                  <div className="mt-3">
                    <p className="text-sm font-medium text-blue-800">Later Payments Applied</p>
                    <div className="mt-1 max-h-32 overflow-y-auto rounded-lg border border-blue-200 bg-white">
                      <table className="w-full text-sm">
                        <thead className="bg-blue-50 text-blue-800">
                          <tr>
                            <th className="px-3 py-2">Reference</th>
                            <th className="px-3 py-2 text-right">Amount</th>
                            <th className="px-3 py-2">Method</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-blue-200">
                          {voucherBreakdown.allocations.map((alloc) => (
                            <tr key={alloc.allocationId}>
                              <td className="px-3 py-2">{alloc.reference}</td>
                              <td className="px-3 py-2 text-right">{formatCurrency(alloc.amount)}</td>
                              <td className="px-3 py-2">{alloc.paymentMethod}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      case "Items":
        return (
          <div className="space-y-3">
            <div className="flex justify-end">
              <Button variant="outline" size="sm" onClick={printItemList}>Print Item List</Button>
            </div>
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Product</th>
                  <th className="px-3 py-2 text-right">Unit</th>
                  <th className="px-3 py-2 text-right">Unit Price</th>
                  <th className="px-3 py-2 text-right">Qty</th>
                  <th className="px-3 py-2 text-right">Total</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {items.map((item, index) => (
                  <tr key={item.productId || index}>
                    <td className="px-3 py-2">{item.productName || item.productId}</td>
                    <td className="px-3 py-2 text-right">{item.unit || "—"}</td>
                    <td className="px-3 py-2 text-right">{formatCurrency(item.unitPrice)}</td>
                    <td className="px-3 py-2 text-right">{formatNumber(item.quantity)}</td>
                    <td className="px-3 py-2 text-right">{formatCurrency(item.subtotal)}</td>
                    <td className="px-3 py-2 text-right">
                      {sale?.fulfilmentStatus !== "Fulfilled" && (
                        <Button variant="ghost" size="sm" onClick={() => openProcurement(item)}>Procure</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      case "Payments":
        return paymentsLoading ? (
          <LoadingState text="Loading payments..." />
        ) : !sale.customerId ? (
          <p className="text-sm text-slate-500">Walk-in sale; payment collected in cash at sale time.</p>
        ) : payments.length === 0 ? (
          <p className="text-sm text-slate-500">No payments recorded for this customer.</p>
        ) : (
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Method</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2">Reference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {payments.map((payment) => (
                <tr key={payment.paymentId}>
                  <td className="px-3 py-2">{formatDate(payment.paymentDate)}</td>
                  <td className="px-3 py-2">{payment.paymentMethod}</td>
                  <td className="px-3 py-2 text-right">{formatCurrency(payment.amount)}</td>
                  <td className="px-3 py-2">{payment.referenceNo || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      case "Deliveries":
        return deliveriesLoading ? (
          <LoadingState text="Loading deliveries..." />
        ) : deliveries.length === 0 ? (
          <p className="text-sm text-slate-500">No deliveries for this sale.</p>
        ) : (
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2">Tracking</th>
                <th className="px-3 py-2">Carrier</th>
                <th className="px-3 py-2">Products and quantities</th>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {deliveries.map((delivery) => (
                <tr key={delivery.deliveryId}>
                  <td className="px-3 py-2">{delivery.trackingNumber || "—"}</td>
                  <td className="px-3 py-2">{delivery.carrier || "—"}</td>
                  <td className="px-3 py-2">
                    {delivery.legacyUnallocated ? (
                      <span className="text-amber-700">Unallocated legacy quantity: {delivery.deliveredQuantity} (unit and product unknown)</span>
                    ) : delivery.lineItems.map((line) => (
                      <div key={line.deliveryItemId}>{line.productName}: {line.quantity} {line.unit}</div>
                    ))}
                  </td>
                  <td className="px-3 py-2">{formatDate(delivery.deliveryDate)}</td>
                  <td className="px-3 py-2"><StatusBadge status={delivery.status} type="delivery" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      case "Returns":
        return returnsLoading ? (
          <LoadingState text="Loading returns..." />
        ) : returns.length === 0 ? (
          <p className="text-sm text-slate-500">No returns for this sale.</p>
        ) : (
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2 text-right">Qty</th>
                <th className="px-3 py-2">Reason</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {returns.map((returnItem) => (
                <tr key={returnItem.returnId}>
                  <td className="px-3 py-2">{formatDate(returnItem.returnDate)}</td>
                  <td className="px-3 py-2 text-right">{(returnItem.items || []).reduce((sum, item) => sum + item.quantity, 0)}</td>
                  <td className="px-3 py-2">{returnItem.reason || "—"}</td>
                  <td className="px-3 py-2"><StatusBadge status={returnItem.status} type="status" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      case "Fulfilment":
        if (fulfilmentLoading) return <LoadingState text="Loading fulfilment..." />;
        if (!fulfilment) {
          return (
            <div className="flex items-center justify-center py-8">
              <Button variant="secondary" size="sm" onClick={loadFulfilment}>
                Load fulfilment details
              </Button>
            </div>
          );
        }
        return (
          <div className="space-y-6">
            {sale.items.map((item) => {
              const requested = parseNumber(item.quantity);
              const alreadyFulfilled = parseNumber(item.fulfilledQuantity || 0);
              const remaining = Math.max(0, requested - alreadyFulfilled);
              const avail = fulfilment[item.productId];
              const warehouses = availabilityRows(avail).filter(
                (w) => !item.unit || w.unit === item.unit,
              );
              const itemAllocations = (fulfilmentAllocations || []).filter(
                (a) => a.saleItemId === item.saleItemId,
              );
              return (
                <div key={item.saleItemId || item.productId} className="rounded-lg bg-slate-50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="font-medium">{item.productName || `Product #${item.productId}`}</span>
                    <span className="text-slate-600">{item.unit || "—"}</span>
                  </div>
                  <div className="mt-2 grid grid-cols-1 gap-1 text-sm sm:grid-cols-4">
                    <div><span className="text-slate-600">Ordered: </span><span className="font-medium">{formatNumber(requested)}</span></div>
                    <div><span className="text-slate-600">Fulfilled: </span><span className="font-medium">{formatNumber(alreadyFulfilled)}</span></div>
                    <div><span className="text-slate-600">Remaining: </span><span className={remaining > 0 ? "font-medium text-red-600" : "font-medium text-green-700"}>{formatNumber(remaining)}</span></div>
                    <div><span className="text-slate-600">Stock: </span><span className="font-medium">{formatNumber(warehouses.reduce((sum, w) => sum + parseNumber(w.quantity), 0))}</span></div>
                  </div>
                  {warehouses.length > 0 && (
                    <div className="mt-2 grid grid-cols-1 gap-1 text-xs text-slate-600 sm:grid-cols-2">
                      {warehouses.map((w) => {
                        const alloc = itemAllocations.find((a) => Number(a.warehouseId) === Number(w.warehouseId));
                        return (
                          <span key={w.warehouseId} className="flex items-center gap-2">
                            <StatusBadge status={w.stockStatus} type="availability" />
                            {w.warehouseName}: {formatNumber(w.quantity)} {w.unit}
                            {alloc ? <span className="text-blue-600"> (fulfilled: {formatNumber(alloc.quantity)})</span> : ""}
                          </span>
                        );
                      })}
                    </div>
                  )}
                  {warehouses.length === 0 && (
                    <p className="mt-2 text-xs text-slate-500">No stock recorded for this product.</p>
                  )}
                  {remaining > 0 && warehouses.length > 0 && (
                    <div className="mt-3">
                      <Button variant="primary" size="sm" onClick={() => openFulfilDialog(item)}>
                        Fulfil {formatNumber(remaining)} {item.unit || "pieces"}
                      </Button>
                    </div>
                  )}
                  {remaining === 0 && (
                    <div className="mt-3">
                      <StatusBadge status="Fulfilled" type="fulfilment" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <section>
      <div className="mb-4 flex items-center justify-between">
        <div>
          <Link to="/sales" className="text-sm text-slate-500">Sales</Link>
          {printRef && <span className="mx-2 text-slate-300">/</span>}
          {printRef && <span className="font-medium">{printRef}</span>}
        </div>
        <Link to="/sales">
          <Button variant="secondary" size="sm">Back to Sales</Button>
        </Link>
      </div>

      {message && <Alert type="success" dismissible onDismiss={() => setMessage("")} className="mt-4">{message}</Alert>}
      {error && <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">{error}</Alert>}

      <div className="mt-4 flex gap-1 overflow-x-auto rounded-xl bg-white shadow">
        {TABS.map((tab) => {
          if (tab === "Fulfilment" && sale.saleType !== "Wholesale") return null;
          return (
            <button
              key={tab}
              onClick={() => switchTab(tab)}
              className={`px-4 py-2 text-sm font-medium whitespace-nowrap ${
                activeTab === tab
                  ? "border-b-2 border-blue-600 text-blue-700"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              {tab}
            </button>
          );
        })}
      </div>

      <div className="mt-4 rounded-xl bg-white p-6 shadow min-h-[280px]">
        {renderTabContent()}
      </div>

      <ConfirmationDialog
        isOpen={cancelOpen}
        onClose={() => setCancelOpen(false)}
        onConfirm={cancelSale}
        title="Cancel Sale"
        message={`Mark ${printRef} as cancelled? This cannot be undone.`}
        confirmLabel="Cancel Sale"
        destructive
        loading={cancelLoading}
      />

      <Modal
        isOpen={deliveryOpen}
        onClose={closeDeliveryModal}
        title="New Delivery"
        size="md"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={closeDeliveryModal} disabled={deliveryLoading}>Cancel</Button>
            <Button
              variant="primary"
              size="sm"
              onClick={createDelivery}
              disabled={deliveryLoading || Number(deliveryLineSummary?.legacyUnallocatedQuantity || 0) > 0 || !Object.values(deliveryQuantities).some((quantity) => parseNumber(quantity) > 0)}
            >
              {deliveryLoading ? "Creating..." : "Create"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {Number(deliveryLineSummary?.legacyUnallocatedQuantity || 0) > 0 && (
            <Alert type="warning">This order has {deliveryLineSummary.legacyUnallocatedQuantity} unallocated legacy delivery quantity. Line-level delivery is blocked until its history is reviewed.</Alert>
          )}
          <div className="space-y-2">
            <p className="text-sm font-medium text-slate-700">Quantities by product and unit</p>
            {(deliveryLineSummary?.lines || []).map((line) => (
              <div key={line.saleItemId} className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-[1fr_10rem] sm:items-center">
                <div className="text-sm">
                  <p className="font-medium">{line.productName} ({line.unit})</p>
                  <p className="text-slate-600">Ordered {formatNumber(line.orderedQuantity)} · delivered {formatNumber(line.deliveredQuantity)} · reserved {formatNumber(line.reservedQuantity - line.deliveredQuantity)} · remaining {formatNumber(line.remainingQuantity)} {line.unit}</p>
                </div>
                <Input
                  label={`Quantity (${line.unit})`}
                  type="number"
                  min="0"
                  max={line.remainingQuantity}
                  step="0.001"
                  value={deliveryQuantities[line.saleItemId] || ""}
                  disabled={Number(deliveryLineSummary?.legacyUnallocatedQuantity || 0) > 0 || line.remainingQuantity <= 0}
                  onChange={(event) => setDeliveryQuantities((current) => ({ ...current, [line.saleItemId]: event.target.value }))}
                  containerClassName="mb-0"
                />
              </div>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Delivery Address"
              value={delivery.deliveryAddress || sale.shippingAddress || ""}
              onChange={(event) => setDelivery((previous) => ({ ...previous, deliveryAddress: event.target.value }))}
              placeholder="Where should this be delivered?"
              containerClassName="mb-0 sm:mb-0"
            />
            <Input
              label="Vehicle Type"
              value={delivery.vehicleType}
              onChange={(event) => setDelivery((previous) => ({ ...previous, vehicleType: event.target.value }))}
              placeholder="e.g. Motorcycle, Truck"
              containerClassName="mb-0 sm:mb-0"
            />
          </div>
          <Input
            label="Scheduled delivery time"
            type="datetime-local"
            value={delivery.deliverBy}
            onChange={(event) => setDelivery((previous) => ({ ...previous, deliverBy: event.target.value }))}
            containerClassName="mb-0"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Carrier"
              value={delivery.carrier}
              onChange={(event) => setDelivery((previous) => ({ ...previous, carrier: event.target.value }))}
              containerClassName="mb-0 sm:mb-0"
              placeholder="Carrier name"
            />
          </div>
          <Input
            label="Tracking Number"
            value={delivery.trackingNumber}
            onChange={(event) => setDelivery((previous) => ({ ...previous, trackingNumber: event.target.value }))}
            placeholder="Tracking number (optional)"
            containerClassName="mb-0"
          />
          {deliveryError && <p className="text-sm text-red-600">{deliveryError}</p>}
        </div>
      </Modal>

      <Modal
        isOpen={procurementOpen}
        onClose={() => setProcurementOpen(false)}
        title={procurementItem ? `Procure: ${procurementItem.productName}` : "Procure Stock"}
        size="sm"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setProcurementOpen(false)} disabled={procurementLoading}>Cancel</Button>
            <Button variant="primary" size="sm" onClick={submitProcurement} disabled={procurementLoading || !procurementQuantity || procurementQuantity <= 0}>
              {procurementLoading ? "Procuring..." : "Procure"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-600">Quantity to procure for this line item:</p>
          <Input
            label="Quantity to procure"
            type="number"
            min={1}
            value={procurementQuantity}
            onChange={(event) => setProcurementQuantity(parseNumber(event.target.value) || 0)}
            containerClassName="mb-0"
          />
        </div>
      </Modal>

      <Modal
        isOpen={returnOpen}
        onClose={() => setReturnOpen(false)}
        title="Create Sales Return"
        size="3xl"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setReturnOpen(false)} disabled={returnLoading}>Cancel</Button>
            <Button variant="primary" size="sm" type="submit" disabled={returnLoading || returnItems.every((item) => !parseNumber(item.returnQty))} form="sales-return-form">
              {returnLoading ? "Creating return..." : "Complete Return"}
            </Button>
          </>
        }
      >
        <form id="sales-return-form" onSubmit={submitReturn} className="space-y-4">
          <div className="rounded-lg bg-slate-50 p-4">
            <p className="text-sm">
              <span className="font-medium">Sale: {printRef}</span>
              &nbsp;|&nbsp; Customer: {sale.customerName || "Walk-in"}
            </p>
          </div>

          <label className="block text-sm font-medium text-slate-700">
            Reason
            <textarea
              value={returnReason}
              onChange={(event) => setReturnReason(event.target.value)}
              className="input mt-1"
              rows="2"
              placeholder="Why is the customer returning these items?"
            />
          </label>

          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[700px] text-left">
              <thead className="bg-slate-50 text-sm text-slate-600">
                <tr>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Unit</th>
                  <th className="px-4 py-3 text-right">Sold</th>
                  <th className="px-4 py-3 text-right">Returned</th>
                  <th className="px-4 py-3 text-right">Returnable</th>
                  <th className="px-4 py-3 text-right">Return Qty</th>
                  <th className="px-4 py-3 text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {returnItems.map((item, index) => {
                  const qty = parseNumber(item.returnQty);
                  const over = qty > item.returnable;
                  return (
                    <tr key={item.productId || index} className={over ? "bg-red-50" : ""}>
                      <td className="px-4 py-2">{item.productName || `Product #${item.productId}`}</td>
                      <td className="px-4 py-2 text-right">{item.unit || "—"}</td>
                      <td className="px-4 py-2 text-right">{formatNumber(item.sold)}</td>
                      <td className="px-4 py-2 text-right">{formatNumber(item.returned)}</td>
                      <td className="px-4 py-2 text-right">{formatNumber(item.returnable)}</td>
                      <td className="px-4 py-2 text-right">
                        <Input
                          type="number"
                          min={0}
                          max={item.returnable}
                          aria-label={`Return quantity for ${item.productName || `product ${item.productId}`}`}
                          value={item.returnQty}
                          onChange={(event) => {
                            const value = parseNumber(event.target.value);
                            if (value > item.returnable) {
                              setReturnItems((current) => current.map((i, i2) => (i2 === index ? { ...i, returnQty: item.returnable } : i)));
                            } else {
                              setReturnItems((current) => current.map((i, i2) => (i2 === index ? { ...i, returnQty: event.target.value === "" ? "" : value } : i)));
                            }
                          }}
                          containerClassName="mb-0 w-24"
                        />
                        {over && <p className="text-xs text-red-600">Exceeds returnable of {item.returnable}</p>}
                      </td>
                      <td className="px-4 py-2 text-right">{formatCurrency(qty * parseNumber(item.unitPrice))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end">
            <span className="text-xl font-bold">
              Return Total:{" "}
              {formatCurrency(returnItems.reduce((sum, item) => sum + parseNumber(item.returnQty) * parseNumber(item.unitPrice), 0))}
            </span>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={paymentOpen}
        onClose={() => setPaymentOpen(false)}
        title="Record Payment"
        size="md"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setPaymentOpen(false)} disabled={paymentLoading}>Cancel</Button>
            <Button variant="primary" size="sm" onClick={recordPayment} disabled={paymentLoading || !(parseNumber(paymentAmount) > 0)}>
              {paymentLoading ? "Recording..." : "Record Payment"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="Customer" value={sale.customerName || "—"} disabled containerClassName="mb-0" />
          <Input label="Order reference" value={printRef} disabled containerClassName="mb-0" />
          <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
            <span className="text-slate-600">Outstanding balance</span>
            <span className={parseNumber(outstanding) > 0 ? "text-red-600" : "text-green-700"}>
              {outstanding !== null ? formatCurrency(outstanding) : "—"}
            </span>
          </div>
          <Input
            label="Amount (MMK)"
            type="number"
            min={0}
            step="100"
            max={outstanding !== null && outstanding >= 0 ? outstanding : ""}
            value={paymentAmount}
            onChange={(event) => setPaymentAmount(event.target.value)}
            placeholder="Enter amount"
            error={outstanding !== null && parseNumber(paymentAmount) > outstanding ? "Cannot exceed outstanding balance" : ""}
            helperText={outstanding !== null && parseNumber(paymentAmount) > outstanding ? `Outstanding: ${formatCurrency(outstanding)}` : ""}
          />
          <Input
            label="Reference"
            value={paymentReference}
            onChange={(event) => setPaymentReference(event.target.value)}
            placeholder="Payment reference (optional)"
            containerClassName="mb-0"
          />
          <Select
            label="Method"
            options={[
              { value: "Cash", label: "Cash" },
              { value: "Bank Transfer", label: "Bank Transfer" },
              { value: "Cheque", label: "Cheque" },
              { value: "Other", label: "Other" },
            ]}
            value={paymentMethod}
            onChange={(event) => setPaymentMethod(event.target.value)}
            containerClassName="mb-0"
          />
          <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
            <span className="text-slate-600">Payment</span>
            <span className="font-medium text-blue-700">
              {paymentAmount ? formatCurrency(parseNumber(paymentAmount)) : "—"}
            </span>
          </div>
          {outstanding !== null && parseNumber(paymentAmount) > outstanding && (
            <p className="text-sm text-red-600">
              Payment amount cannot be greater than the outstanding balance of {formatCurrency(outstanding)}.
            </p>
          )}
        </div>
      </Modal>

      <Modal
        isOpen={fulfilOpen}
        onClose={() => { setFulfilOpen(false); setFulfilScreen(false); setFulfilError(""); }}
        title="Fulfil Stock"
        size="md"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => { setFulfilOpen(false); setFulfilScreen(false); setFulfilError(""); }} disabled={fulfilLoading}>Cancel</Button>
            <Button variant="primary" size="sm" onClick={submitFulfilment} disabled={fulfilLoading || totalAllocated() <= 0}>
              {fulfilLoading ? "Fulfilling..." : "Fulfil Stock"}
            </Button>
          </>
        }
      >
        {fulfilItem && (
          <div className="space-y-3">
            <div className="rounded-lg bg-slate-50 p-3 text-sm">
              <p className="font-medium">{fulfilItem.productName}</p>
              <p className="text-slate-600">
                Ordered: {formatNumber(fulfilItem.ordered)} · Already fulfilled: {formatNumber(fulfilItem.alreadyFulfilled)} · Remaining: {formatNumber(fulfilItem.remaining)}
              </p>
            </div>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {fulfilItem.warehouses.map((w) => (
                <div key={w.warehouseId} className="flex flex-col gap-2 text-sm sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1 truncate">
                    <span className="font-medium">{w.warehouseName}</span>
                    <span className="ml-2 text-slate-500">({formatNumber(w.quantity)} available)</span>
                  </div>
                  <Input
                    type="number"
                    min={0}
                    max={Math.min(parseNumber(w.quantity), fulfilItem.remaining)}
                    aria-label={`Quantity to fulfil from ${w.warehouseName}`}
                    value={fulfilAllocations[w.warehouseId] || 0}
                    onChange={(event) => updateFulfilAllocation(w.warehouseId, event.target.value)}
                    containerClassName="mb-0 w-full sm:w-28"
                  />
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
              <span className="text-slate-600">Total to fulfil</span>
              <span className="font-bold">
                {formatNumber(totalAllocated())} / {formatNumber(fulfilItem.remaining)}
              </span>
            </div>
            <div className="flex items-center gap-2 text-sm">
              <input
                id="fulfilScreen"
                type="checkbox"
                checked={fulfilScreen}
                onChange={(event) => setFulfilScreen(event.target.checked)}
                className="h-4 w-4 cursor-pointer rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <label htmlFor="fulfilScreen" className="cursor-pointer text-slate-700">
                Include wire mesh screen
              </label>
            </div>
            {fulfilError && <p className="text-sm text-red-600">{fulfilError}</p>}
          </div>
        )}
      </Modal>
    </section>
  );
}
