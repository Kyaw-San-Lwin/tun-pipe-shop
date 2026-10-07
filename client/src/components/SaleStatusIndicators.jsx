import StatusBadge from "./StatusBadge";
import { computePaymentStatusFromBalance, formatCurrency, parseNumber } from "../utils/salesHelpers";

export default function SaleStatusIndicators({ sale, paymentStatus, deliveries, outstandingBalance }) {
  if (!sale) return null;

  const status = paymentStatus || (outstandingBalance !== undefined && outstandingBalance !== null ? computePaymentStatusFromBalance(outstandingBalance) : "Outstanding");

  const deliveryStatus = deliveries?.length > 0 ? deliveries[deliveries.length - 1].status : "Not Assigned";

  const orderedBadges = [
    { label: "Order", value: sale.status, type: "status" },
    { label: "Payment", value: status, type: "payment" },
    { label: "Delivery", value: deliveryStatus, type: "delivery" },
  ];

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl bg-white px-4 py-3 shadow">
      <span className="text-sm font-medium text-slate-500">Status:</span>
      {orderedBadges.map((badge) => (
        <span key={badge.label} className="inline-flex items-center gap-1.5 text-sm">
          <span className="font-medium text-slate-600">{badge.label}:</span>
          <StatusBadge status={badge.value} type={badge.type} />
        </span>
      ))}
      {outstandingBalance !== undefined && outstandingBalance !== null && (
        <>
          <span className="text-sm font-medium text-slate-500">Outstanding:</span>
          <span className={`text-sm font-semibold ${parseNumber(outstandingBalance) > 0 ? "text-red-600" : "text-green-700"}`}>
            {formatCurrency(outstandingBalance)}
          </span>
        </>
      )}
    </div>
  );
}
