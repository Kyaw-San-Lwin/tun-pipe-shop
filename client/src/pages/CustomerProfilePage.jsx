import { useEffect, useRef, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { apiRequest } from "../api/client";
import {
  Button, Alert, LoadingState, EmptyState, StatusBadge, Modal, Input, Select, Pagination,
} from "../components";
import {
  formatCurrency, formatDate, parseNumber,
} from "../utils/salesHelpers";
import { checkoutIdempotencyKey, clearCheckoutIdempotencyKey } from "../utils/idempotency";

const TABS = [
  { key: "purchases", label: "Purchases" },
  { key: "payments", label: "Payments" },
  { key: "statement", label: "Statement" },
];

export default function CustomerProfilePage() {
  const paymentKeyRef = useRef(null);
  const { id } = useParams();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState("purchases");

  const [customer, setCustomer] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [purchases, setPurchases] = useState([]);
  const [purchasesLoading, setPurchasesLoading] = useState(true);
  const [purchasesPagination, setPurchasesPagination] = useState({});

  const [payments, setPayments] = useState([]);
  const [paymentsLoading, setPaymentsLoading] = useState(true);
  const [paymentsPagination, setPaymentsPagination] = useState({});

  const [statement, setStatement] = useState([]);
  const [statementLoading, setStatementLoading] = useState(true);
  const [statementPagination, setStatementPagination] = useState({});

  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [paymentReference, setPaymentReference] = useState("");
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [outstandingVouchers, setOutstandingVouchers] = useState([]);

  const [recordOpen, setRecordOpen] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const data = await apiRequest(`/customers/${id}/profile`);
      setCustomer(data.customer);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadPurchases(page = 1) {
    setPurchasesLoading(true);
    try {
      const data = await apiRequest(`/customers/${id}/purchases?limit=25&offset=${(page - 1) * 25}`);
      setPurchases(data.purchases || []);
      setPurchasesPagination(data.pagination || {});
    } catch {
      setPurchases([]);
    } finally {
      setPurchasesLoading(false);
    }
  }

  async function loadPayments(page = 1) {
    setPaymentsLoading(true);
    try {
      const data = await apiRequest(`/customers/${id}/payments?limit=25&offset=${(page - 1) * 25}`);
      setPayments(data.payments || []);
      setPaymentsPagination(data.pagination || {});
    } catch {
      setPayments([]);
    } finally {
      setPaymentsLoading(false);
    }
  }

  async function loadStatement(page = 1) {
    setStatementLoading(true);
    try {
      const data = await apiRequest(`/customers/${id}/statement?limit=50&offset=${(page - 1) * 50}`);
      setStatement(data.statement || []);
      setStatementPagination(data.pagination || {});
    } catch {
      setStatement([]);
    } finally {
      setStatementLoading(false);
    }
  }

  async function loadOutstandingVouchers() {
    try {
      const data = await apiRequest(`/customers/${id}/outstanding-vouchers`);
      setOutstandingVouchers(data.vouchers || []);
    } catch {
      setOutstandingVouchers([]);
    }
  }

  useEffect(() => {
    let active = true;
    async function fetchCustomer() {
      await loadAll();
      if (!active) return;
      if (activeTab === "purchases") await loadPurchases();
      if (activeTab === "payments") await loadPayments();
      if (activeTab === "statement") await loadStatement();
    }
    fetchCustomer();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, activeTab]);

  function openRecordPayment() {
    setPaymentAmount("");
    setPaymentMethod("Cash");
    setPaymentReference("");
    setRecordOpen(true);
    loadOutstandingVouchers();
  }

  async function submitPayment() {
    const amount = parseNumber(paymentAmount);
    if (!(amount > 0)) {
      setError("Payment amount must be greater than zero.");
      return;
    }
    if (customer && amount > outstanding) {
      setError(`Payment amount cannot exceed the outstanding balance of ${formatCurrency(outstanding)}.`);
      return;
    }
    setPaymentLoading(true);
    setError("");
    try {
      // FIFO allocation across outstanding vouchers
      const allocations = [];
      let remaining = amount;
      for (const v of outstandingVouchers) {
        if (remaining <= 0) break;
        const apply = Math.min(remaining, Number(v.voucherBalance));
        if (apply > 0) {
          allocations.push({ saleId: v.saleId, amount: Number(apply.toFixed(2)) });
          remaining = Number((remaining - apply).toFixed(2));
        }
      }
      const payload = {
        amount,
        paymentMethod,
        referenceNo: paymentReference.trim() || `Payment for ${customer?.customerName || "customer"}`,
        allocations,
      };
      const paymentScope = `customer-payment-${id}`;
      const idempotencyKey = checkoutIdempotencyKey(paymentKeyRef, payload, paymentScope);
      const data = await apiRequest(`/customers/${id}/payments`, {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(payload),
      });
      clearCheckoutIdempotencyKey(paymentKeyRef, paymentScope);
      const count = data.allocations?.length || 0;
      setMessage(`Payment of ${formatCurrency(amount)} recorded. Applied to ${count} voucher${count !== 1 ? "s" : ""}.`);
      setRecordOpen(false);
      await loadAll();
      if (activeTab === "payments") loadPayments();
      if (activeTab === "purchases") loadPurchases();
      if (activeTab === "statement") loadStatement();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setPaymentLoading(false);
    }
  }

  if (loading) return <LoadingState text="Loading customer..." />;

  const outstanding = parseNumber(customer?.customerOutstandingBalance);

  return (
    <section>
      <div className="mb-4 flex items-center justify-between">
        <div>
          <Link to="/customers" className="text-sm text-slate-500">Customers</Link>
          <span className="mx-2 text-slate-300">/</span>
          <span className="font-medium">{customer?.customerName || "Customer"}</span>
        </div>
        <div className="flex gap-2">
          <Button variant="primary" size="sm" onClick={() => navigate(`/sales/wholesale/new?customer=${id}`)}>
            New Wholesale Order
          </Button>
          {customer?.customerType === "Wholesale" && (
            <Button variant="secondary" size="sm" onClick={openRecordPayment}>
              Record Payment
            </Button>
          )}
        </div>
      </div>

      {message && <Alert type="success" dismissible onDismiss={() => setMessage("")} className="mt-4">{message}</Alert>}
      {error && <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">{error}</Alert>}

      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <div className="rounded-xl bg-white p-6 shadow">
          <p className="text-sm text-slate-600">Customer</p>
          <p className="text-xl font-bold">{customer?.customerName || "—"}</p>
          <p className="text-sm text-slate-500">{customer?.phone || "—"}</p>
          <p className="text-sm text-slate-500">{customer?.deliveryAddress || "—"}</p>
          <div className="mt-2 flex items-center gap-2">
            <StatusBadge status={customer?.customerType || "Retail"} type="order" />
            <StatusBadge status={customer?.status || "Active"} type="status" />
          </div>
        </div>

        <div className="rounded-xl bg-white p-6 shadow">
          <p className="text-sm text-slate-600">Current Outstanding</p>
          <p className={`text-3xl font-bold ${outstanding > 0 ? "text-red-600" : "text-green-700"}`}>
            {formatCurrency(outstanding)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Last purchase: {customer?.lastPurchaseDate ? formatDate(customer?.lastPurchaseDate) : "—"}
          </p>
          <p className="text-xs text-slate-500">
            Last payment: {customer?.lastPaymentDate ? formatDate(customer?.lastPaymentDate) : "—"}
          </p>
        </div>

        <div className="rounded-xl bg-white p-6 shadow">
          <p className="text-sm text-slate-600">Recent Activity (30 days)</p>
          <p className="text-sm">
            Purchases: <span className="font-medium">{formatCurrency(customer?.recentPurchaseTotal || 0)}</span>
          </p>
          <p className="text-sm">
            Payments: <span className="font-medium">{formatCurrency(customer?.recentPaymentTotal || 0)}</span>
          </p>
        </div>
      </div>

      <div className="mt-6 flex gap-1 overflow-x-auto rounded-xl bg-white shadow">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`px-4 py-2 text-sm font-medium whitespace-nowrap ${
              activeTab === tab.key
                ? "border-b-2 border-blue-600 text-blue-700"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="mt-4 rounded-xl bg-white p-6 shadow min-h-[280px]">
        {activeTab === "purchases" && (
          <div>
            {purchasesLoading ? (
              <LoadingState text="Loading purchases..." />
            ) : purchases.length === 0 ? (
              <EmptyState title="No purchases recorded yet." description="Wholesale vouchers will appear here." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[800px] text-left text-sm">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Voucher</th>
                      <th className="px-3 py-2 text-right">Voucher Total</th>
                      <th className="px-3 py-2 text-right">Paid to Date</th>
                      <th className="px-3 py-2 text-right">Voucher Balance</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {purchases.map((purchase) => (
                      <tr key={purchase.saleId}>
                        <td className="px-3 py-2">{formatDate(purchase.saleDate)}</td>
                        <td className="px-3 py-2 font-medium">{purchase.reference}</td>
                        <td className="px-3 py-2 text-right">{formatCurrency(purchase.voucherTotal)}</td>
                        <td className="px-3 py-2 text-right">{formatCurrency(purchase.paidToDate)}</td>
                        <td className="px-3 py-2 text-right">{formatCurrency(purchase.voucherBalance)}</td>
                        <td className="px-3 py-2"><StatusBadge status={purchase.paymentStatus} type="order" /></td>
                        <td className="px-3 py-2">
                          <Button variant="ghost" size="sm" onClick={() => navigate(`/sales/wholesale/${purchase.saleId}`)}>
                            View
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {purchasesPagination.totalPages > 1 && (
                  <div className="mt-4">
                    <Pagination
                      currentPage={purchasesPagination.currentPage}
                      totalPages={purchasesPagination.totalPages}
                      onPageChange={(page) => loadPurchases(page)}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === "payments" && (
          <div>
            {paymentsLoading ? (
              <LoadingState text="Loading payments..." />
            ) : payments.length === 0 ? (
              <EmptyState title="No payments recorded yet." description="Payments will appear here." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] text-left text-sm">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Reference</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2">Method</th>
                      <th className="px-3 py-2">Applied To</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {payments.map((payment) => (
                      <tr key={payment.paymentId}>
                        <td className="px-3 py-2">{formatDate(payment.paymentDate)}</td>
                        <td className="px-3 py-2 font-medium">{payment.reference}</td>
                        <td className="px-3 py-2 text-right">{formatCurrency(payment.amount)}</td>
                        <td className="px-3 py-2">{payment.paymentMethod}</td>
                        <td className="px-3 py-2">{payment.appliedTo}</td>
                        <td className="px-3 py-2"><StatusBadge status={payment.status} type="status" /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {paymentsPagination.totalPages > 1 && (
                  <div className="mt-4">
                    <Pagination
                      currentPage={paymentsPagination.currentPage}
                      totalPages={paymentsPagination.totalPages}
                      onPageChange={(page) => loadPayments(page)}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === "statement" && (
          <div>
            {statementLoading ? (
              <LoadingState text="Loading statement..." />
            ) : statement.length === 0 ? (
              <EmptyState title="No transactions recorded yet." description="The account statement will appear here." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] text-left text-sm">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2">Reference</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {statement.map((row) => (
                      <tr key={`${row.type}-${row.reference}-${row.date}`}>
                        <td className="px-3 py-2">{formatDate(row.date)}</td>
                        <td className="px-3 py-2 capitalize">{row.type}</td>
                        <td className="px-3 py-2 font-medium">{row.label || row.reference}</td>
                        <td className={`px-3 py-2 text-right ${row.amount > 0 ? "text-red-600" : "text-green-700"}`}>
                          {row.amount > 0 ? `+${formatCurrency(row.amount)}` : `-${formatCurrency(Math.abs(row.amount))}`}
                        </td>
                        <td className="px-3 py-2 text-right font-medium">{formatCurrency(row.balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {statementPagination.totalPages > 1 && (
                  <div className="mt-4">
                    <Pagination
                      currentPage={statementPagination.currentPage}
                      totalPages={statementPagination.totalPages}
                      onPageChange={(page) => loadStatement(page)}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <Modal
        isOpen={recordOpen}
        onClose={() => setRecordOpen(false)}
        title="Record Payment"
        size="md"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
            <span className="text-slate-600">Customer</span>
            <span className="font-medium">{customer?.customerName || "—"}</span>
          </div>
          <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
            <span className="text-slate-600">Current Outstanding</span>
            <span className={outstanding > 0 ? "text-red-600" : "text-green-700"}>
              {formatCurrency(outstanding)}
            </span>
          </div>
          <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
            <span className="text-slate-600">Payment</span>
            <span className="font-medium">{formatCurrency(parseNumber(paymentAmount))}</span>
          </div>
          <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
            <span className="text-slate-600">New Outstanding</span>
            <span className={outstanding - parseNumber(paymentAmount) > 0 ? "text-red-600" : "text-green-700"}>
              {formatCurrency(outstanding - parseNumber(paymentAmount))}
            </span>
          </div>
          <Input
            label="Amount (MMK)"
            type="number"
            min={0}
            max={outstanding || ""}
            step="100"
            value={paymentAmount}
            onChange={(event) => setPaymentAmount(event.target.value)}
            containerClassName="mb-0"
          />
          {parseNumber(paymentAmount) > outstanding && (
            <p className="text-sm text-red-600">
              Payment cannot exceed the outstanding balance of {formatCurrency(outstanding)}.
            </p>
          )}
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
          <Input
            label="Reference"
            value={paymentReference}
            onChange={(event) => setPaymentReference(event.target.value)}
            containerClassName="mb-0"
          />
          {outstandingVouchers.length > 0 && (
            <div>
              <p className="text-sm font-medium text-slate-700">Outstanding Vouchers</p>
              <div className="mt-2 max-h-40 overflow-y-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Voucher</th>
                      <th className="px-3 py-2 text-right">Voucher Total</th>
                      <th className="px-3 py-2 text-right">Voucher Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {outstandingVouchers.map((v) => (
                      <tr key={v.saleId}>
                        <td className="px-3 py-2">{v.reference}</td>
                        <td className="px-3 py-2 text-right">{formatCurrency(v.voucherTotal)}</td>
                        <td className="px-3 py-2 text-right">{formatCurrency(v.voucherBalance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setRecordOpen(false)} disabled={paymentLoading}>Cancel</Button>
          <Button variant="primary" onClick={submitPayment} disabled={paymentLoading || !(parseNumber(paymentAmount) > 0)}>
            {paymentLoading ? "Recording..." : "Record Payment"}
          </Button>
        </div>
      </Modal>
    </section>
  );
}
