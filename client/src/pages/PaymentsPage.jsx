import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../api/client";
import { Button, Modal, StatusBadge, Alert, LoadingState, EmptyState, Input, Select, PageHeader } from "../components";
import { checkoutIdempotencyKey, clearCheckoutIdempotencyKey } from "../utils/idempotency";

const validPaymentMethods = ["Cash", "Bank Transfer", "Cheque", "Other"];
const validStatuses = ["Pending", "Completed", "Failed", "Cancelled"];

function PaymentModal({ payment, onClose, onSave, customers, saving }) {
  const [submitError, setSubmitError] = useState("");
  const [formData, setFormData] = useState(payment || {
    customerId: "",
    amount: "",
    paymentMethod: "Cash",
    referenceNo: "",
    status: "Completed",
    notes: "",
  });

  async function submit(event) {
    event.preventDefault();
    setSubmitError("");
    try {
      await onSave(formData);
    } catch (requestError) {
      setSubmitError(requestError.message);
    }
  }

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      closeDisabled={saving}
      title={payment ? "Edit Payment" : "Record Payment"}
      size="md"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" form="payment-form" loading={saving}>
            {saving ? "Saving..." : "Save Payment"}
          </Button>
        </>
      }
    >
      <form id="payment-form" onSubmit={submit} className="space-y-4">
        {submitError && <Alert type="error">{submitError}</Alert>}
        <Select
          label="Customer"
          value={formData.customerId}
          onChange={(event) => setFormData({ ...formData, customerId: event.target.value })}
          options={customers.map((customer) => ({ value: customer.customerId, label: `${customer.customerName} (${customer.customerType})` }))}
          placeholder="Select customer"
          required
          containerClassName="mb-0"
        />

        <Input
          label="Amount (MMK)"
          type="number"
          min="0.01"
          step="0.01"
          value={formData.amount}
          onChange={(event) => setFormData({ ...formData, amount: event.target.value })}
          required
          containerClassName="mb-0"
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Payment method"
            value={formData.paymentMethod}
            onChange={(event) => setFormData({ ...formData, paymentMethod: event.target.value })}
            options={validPaymentMethods.map((method) => ({ value: method, label: method }))}
            containerClassName="mb-0"
          />
          <Select
            label="Status"
            value={formData.status}
            onChange={(event) => setFormData({ ...formData, status: event.target.value })}
            options={validStatuses.map((status) => ({ value: status, label: status }))}
            containerClassName="mb-0"
          />
        </div>

        <Input
          label="Reference number"
          value={formData.referenceNo}
          onChange={(event) => setFormData({ ...formData, referenceNo: event.target.value })}
          placeholder="Cheque no, bank transfer ref, etc."
          containerClassName="mb-0"
        />

        <label className="block text-sm font-medium text-slate-700">
          Notes
          <textarea
            value={formData.notes}
            onChange={(event) => setFormData({ ...formData, notes: event.target.value })}
            className="input mt-1"
            rows="2"
            placeholder="Optional notes"
          />
        </label>
      </form>
    </Modal>
  );
}

export default function PaymentsPage() {
  const [payments, setPayments] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [methodFilter, setMethodFilter] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedPayment, setSelectedPayment] = useState(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const paymentKeyRef = useRef(null);

  useEffect(() => {
    let active = true;
    apiRequest("/customers?status=Active")
      .then((data) => { if (active) setCustomers(data.customers); })
      .catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, []);

  async function load() {
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (methodFilter) params.set("method", methodFilter);
    if (search) params.set("search", search);
    try {
      const data = await apiRequest(`/payments?${params.toString()}`);
      setPayments(data.payments);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (methodFilter) params.set("method", methodFilter);
    if (search) params.set("search", search);
    apiRequest(`/payments?${params.toString()}`)
      .then((data) => { if (active) setPayments(data.payments); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [statusFilter, methodFilter, search]);

  async function save(formData) {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const isEditing = Boolean(selectedPayment);
      const payload = {
        customerId: Number(formData.customerId),
        amount: Number(formData.amount),
        paymentMethod: formData.paymentMethod,
        referenceNo: formData.referenceNo || null,
        status: formData.status,
        notes: formData.notes || null,
      };
      const paymentScope = "payment-create";
      const headers = isEditing ? undefined : {
        "Idempotency-Key": checkoutIdempotencyKey(paymentKeyRef, payload, paymentScope),
      };
      await apiRequest(isEditing ? `/payments/${selectedPayment.paymentId}` : "/payments", {
        method: isEditing ? "PUT" : "POST",
        headers,
        body: JSON.stringify(payload),
      });
      if (!isEditing) clearCheckoutIdempotencyKey(paymentKeyRef, paymentScope);
      setMessage(`Payment ${selectedPayment ? "updated" : "created"}.`);
      setModalOpen(false);
      setSelectedPayment(null);
      await load();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function formatAmount(value) {
    return Number(value || 0).toLocaleString("en-MM");
  }

  return (
    <section>
      <PageHeader
        title="Payments"
        description="Track customer payments and outstanding balances."
      >
        <Button type="button" variant="primary" onClick={() => { setSelectedPayment(null); setModalOpen(true); }}>
          + Record Payment
        </Button>
      </PageHeader>

      {message && <Alert type="success" dismissible onDismiss={() => setMessage("")} className="mt-4">{message}</Alert>}
      {error && <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">{error}</Alert>}

      <div className="mt-6 grid gap-3 rounded-xl bg-white p-4 shadow md:grid-cols-4">
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search customer"
          containerClassName="mb-0"
        />
        <Select
          value={methodFilter}
          onChange={(event) => setMethodFilter(event.target.value)}
          options={validPaymentMethods.map((method) => ({ value: method, label: method }))}
          placeholder="All methods"
          containerClassName="mb-0"
        />
        <Select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          options={validStatuses.map((status) => ({ value: status, label: status }))}
          placeholder="All statuses"
          containerClassName="mb-0"
        />
        <Button variant="secondary" size="sm" onClick={load} className="h-11 self-end">Refresh</Button>
      </div>

      <div className="mt-6 overflow-x-auto rounded-xl bg-white shadow">
        {loading && <LoadingState text="Loading payments..." />}
        {!loading && payments.length === 0 && <EmptyState title="No payments found" description="No payment records exist for the current filters." />}
        {!loading && payments.length > 0 && (
          <table className="w-full min-w-[800px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr>
                <th className="px-6 py-4">Customer</th>
                <th className="px-6 py-4">Date</th>
                <th className="px-6 py-4">Amount</th>
                <th className="px-6 py-4">Method</th>
                <th className="px-6 py-4">Reference</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-700">
              {payments.map((payment) => (
                <tr key={payment.paymentId}>
                  <td className="px-6 py-4 font-medium">{payment.customerName}</td>
                  <td className="px-6 py-4">{new Date(payment.paymentDate).toLocaleDateString()}</td>
                  <td className="px-6 py-4">{formatAmount(payment.amount)} MMK</td>
                  <td className="px-6 py-4">{payment.paymentMethod}</td>
                  <td className="px-6 py-4">{payment.referenceNo || "-"}</td>
                  <td className="px-6 py-4"><StatusBadge status={payment.status} /></td>
                   <td className="px-6 py-4">
                     <Button variant="outline" size="sm" onClick={() => { setSelectedPayment(payment); setModalOpen(true); }}>Edit</Button>
                   </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {modalOpen && (
        <PaymentModal
          key={selectedPayment?.paymentId || "new"}
          payment={selectedPayment}
          onClose={() => { setModalOpen(false); setSelectedPayment(null); }}
          onSave={save}
          customers={customers}
          saving={saving}
        />
      )}
    </section>
  );
}
