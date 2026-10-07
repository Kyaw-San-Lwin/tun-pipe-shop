import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/client";
import {
  Button, Alert, LoadingState, EmptyState, Input, Select, StatusBadge, PageHeader,
} from "../components";
import { computePaymentStatusFromBalance, formatCurrency, formatDate, formatSaleReference, parseNumber } from "../utils/salesHelpers";

const statusOptions = [
  { value: "Completed", label: "Completed" },
  { value: "Draft", label: "Draft" },
  { value: "Cancelled", label: "Cancelled" },
];

export default function WholesaleOrdersPage() {
  const [orders, setOrders] = useState([]);
  const [outstandingByCustomer, setOutstandingByCustomer] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    params.set("saleType", "Wholesale");
    if (statusFilter) params.set("status", statusFilter);
    if (search) params.set("search", search);
    try {
      const [salesData, balancesData] = await Promise.all([
        apiRequest(`/sales?${params.toString()}`),
        apiRequest("/reports/outstanding-balances"),
      ]);
      setOrders(salesData.sales || []);
      const map = {};
      (balancesData.customers || []).forEach((c) => { map[c.customerId] = parseNumber(c.outstandingBalance); });
      setOutstandingByCustomer(map);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    params.set("saleType", "Wholesale");
    if (statusFilter) params.set("status", statusFilter);
    if (search) params.set("search", search);
    apiRequest(`/sales?${params.toString()}`)
      .then((data) => { if (active) setOrders(data.sales || []); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [statusFilter, search]);

  useEffect(() => {
    let active = true;
    apiRequest("/reports/outstanding-balances")
      .then((data) => {
        if (active) {
          const map = {};
          (data.customers || []).forEach((c) => { map[c.customerId] = parseNumber(c.outstandingBalance); });
          setOutstandingByCustomer(map);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const columns = useMemo(
    () => [
      { key: "saleId", header: "Reference", render: (value, row) => <span className="font-mono">{formatSaleReference(value, row.saleType)}</span> },
      { key: "customerName", header: "Customer", render: (value) => value || "—" },
      { key: "saleDate", header: "Date", render: (value) => formatDate(value) },
      { key: "totalAmount", header: "Total", render: (value) => formatCurrency(value) },
      {
        key: "customerId",
        header: "Payment",
        render: (_value, row) => {
          if (!row.customerId) return <span className="text-slate-400">—</span>;
          const balance = outstandingByCustomer[row.customerId];
          const status = balance !== undefined ? computePaymentStatusFromBalance(balance) : "Outstanding";
          return <StatusBadge status={status} type="payment" />;
        },
      },
      { key: "status", header: "Status", render: (value) => <StatusBadge status={value} type="order" /> },
      {
        key: "actions",
        header: "Actions",
        render: (_value, row) => (
          <Link to={`/sales/wholesale/${row.saleId}`}>
            <Button variant="ghost" size="sm">View</Button>
          </Link>
        ),
      },
    ],
    [outstandingByCustomer],
  );

  return (
    <section>
      <PageHeader
        title="Wholesale Orders"
        description="Wholesale orders are recorded as wholesale sales. Track status, payments and deliveries."
      >
        <div className="flex gap-2">
          <Link to="/sales/wholesale/new">
            <Button variant="primary">+ New Wholesale Order</Button>
          </Link>
          <Button variant="secondary" size="sm" onClick={load}>Refresh</Button>
        </div>
      </PageHeader>

      {error && <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">{error}</Alert>}

      <div className="mt-6 grid gap-3 rounded-xl bg-white p-4 shadow sm:grid-cols-3">
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search customer"
          containerClassName="mb-0"
        />
        <Select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          options={statusOptions}
          placeholder="All statuses"
          containerClassName="mb-0"
        />
        <div className="self-end" />
      </div>

      <div className="mt-6 overflow-x-auto rounded-xl bg-white shadow">
        {loading && <LoadingState text="Loading wholesale orders..." />}
        {!loading && orders.length === 0 && (
          <EmptyState title="No wholesale orders found" description="No wholesale orders match the current filters." />
        )}
        {!loading && orders.length > 0 && (
          <table className="w-full min-w-[860px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr>
                {columns.map((column) => (
                  <th key={column.key || column.header} className="px-6 py-4">{column.header}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-700">
              {orders.map((order) => (
                <tr key={order.saleId}>
                  {columns.map((column) => (
                    <td key={column.key || column.header} className="px-6 py-4">
                      {column.render ? column.render(order[column.key], order) : order[column.key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
