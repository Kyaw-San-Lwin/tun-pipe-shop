import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/client";
import {
  Button, Alert, LoadingState, EmptyState, Input, Select, StatusBadge, PageHeader, Pagination,
} from "../components";
import { computePaymentStatusFromBalance, formatCurrency, formatDate, formatSaleReference, parseNumber } from "../utils/salesHelpers";

export default function RetailSalesListPage() {
  const [sales, setSales] = useState([]);
  const [outstandingByCustomer, setOutstandingByCustomer] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [pagination, setPagination] = useState({ currentPage: 1, totalPages: 1, totalItems: 0, pageSize: 25 });

  const statusOptions = [
    { value: "Completed", label: "Completed" },
    { value: "Draft", label: "Draft" },
    { value: "Cancelled", label: "Cancelled" },
  ];

  async function load() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      params.set("saleType", "Retail");
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));
      if (statusFilter) params.set("status", statusFilter);
      if (search) params.set("search", search);
      const [salesData, balancesData] = await Promise.all([
        apiRequest(`/sales?${params.toString()}`),
        apiRequest("/reports/outstanding-balances"),
      ]);
      setSales(salesData.sales || []);
      setPagination(salesData.pagination);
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
    params.set("saleType", "Retail");
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));
    if (statusFilter) params.set("status", statusFilter);
    if (search) params.set("search", search);
    apiRequest(`/sales?${params.toString()}`)
      .then((data) => { if (active) { setSales(data.sales || []); setPagination(data.pagination); } })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [statusFilter, search, page, pageSize]);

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
      { key: "customerName", header: "Customer", render: (value) => value || "Walk-in" },
      { key: "saleDate", header: "Date", render: (value) => formatDate(value) },
      { key: "saleType", header: "Type", render: (value) => value },
      { key: "totalAmount", header: "Total", render: (value) => formatCurrency(value) },
      {
        key: "customerId",
        header: "Payment",
        render: (_value, row) => {
          if (!row.customerId) return <StatusBadge status="Paid" type="payment" />;
          const balance = outstandingByCustomer[row.customerId];
          const status = balance !== undefined ? computePaymentStatusFromBalance(balance) : "Paid";
          return <StatusBadge status={status} type="payment" />;
        },
      },
      { key: "status", header: "Status", render: (value) => <StatusBadge status={value} type="status" /> },
      {
        key: "actions",
        header: "Actions",
        render: (_value, row) => (
          <div className="flex items-center gap-2">
            <Link to={`/sales/retail/${row.saleId}`}>
              <Button variant="ghost" size="sm">View</Button>
            </Link>
            {row.status === "Completed" && (
              <Link to={`/sales/retail/${row.saleId}#returns`}>
                <Button variant="ghost" size="sm">Return</Button>
              </Link>
            )}
          </div>
        ),
      },
    ],
    [outstandingByCustomer],
  );

  return (
    <section>
      <PageHeader
        title="Retail Sales"
        description="View and manage retail (walk-in) sales transactions."
      >
        <Link to="/sales/retail/new">
          <Button variant="primary">+ New Retail Sale</Button>
        </Link>
      </PageHeader>

      {message && <Alert type="success" dismissible onDismiss={() => setMessage("")} className="mt-4">{message}</Alert>}
      {error && <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">{error}</Alert>}

      <div className="mt-6 grid gap-3 rounded-xl bg-white p-4 shadow md:grid-cols-3">
        <Input
          value={search}
          onChange={(event) => { setPage(1); setSearch(event.target.value); }}
          placeholder="Search customer or reference"
          containerClassName="mb-0"
        />
        <Select
          value={statusFilter}
          onChange={(event) => { setPage(1); setStatusFilter(event.target.value); }}
          options={statusOptions}
          placeholder="All statuses"
          containerClassName="mb-0"
        />
        <Button variant="secondary" size="sm" onClick={load} className="h-fit self-end">Refresh</Button>
      </div>

      <div className="mt-6 overflow-x-auto rounded-xl bg-white shadow">
        {loading && <LoadingState text="Loading retail sales..." />}
        {!loading && sales.length === 0 && (
          <EmptyState title="No retail sales found" description="No retail sales match the current filters." />
        )}
        {!loading && sales.length > 0 && (
          <table className="w-full min-w-[900px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr>
                {columns.map((column) => (
                  <th key={column.key || column.header} className="px-6 py-4">{column.header}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-700">
              {sales.map((sale) => (
                <tr key={sale.saleId}>
                  {columns.map((column) => (
                    <td key={column.key || column.header} className="px-6 py-4">
                      {column.render ? column.render(sale[column.key], sale) : sale[column.key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Pagination currentPage={pagination.currentPage} totalPages={pagination.totalPages} totalItems={pagination.totalItems} pageSize={pagination.pageSize} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} className="mt-4 rounded-xl bg-white shadow" />
    </section>
  );
}
