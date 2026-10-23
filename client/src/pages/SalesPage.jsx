import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/client";
import {
  Button,
  Alert,
  LoadingState,
  EmptyState,
  PageHeader,
} from "../components";
import {
  formatCurrency,
  formatDate,
  formatSaleReference,
  getSaleDetailPath,
  SALE_TERM_MAP,
} from "../utils/salesHelpers";

function StatCard({ title, value, icon: Icon }) {
  return (
    <div className="rounded-xl bg-white p-4 shadow">
      <div className="flex items-center gap-3">
        {Icon && <span className="text-slate-400">{Icon}</span>}
        <div>
          <p className="text-sm font-medium text-slate-500">{title}</p>
          <p className="text-xl font-bold text-slate-800">{value}</p>
        </div>
      </div>
    </div>
  );
}

export default function SalesPage() {
  const [summary, setSummary] = useState(null);
  const [recentSales, setRecentSales] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([apiRequest("/dashboard/summary"), apiRequest("/sales/recent")])
      .then(([summaryData, salesData]) => {
        if (!active) return;
        setSummary(summaryData?.summary || null);
        setRecentSales(salesData?.sales?.slice(0, 10) || []);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (error) {
    return (
      <section>
        <PageHeader
          title="Sales"
          description="Process retail and wholesale sales, track payments and deliveries."
        />
        <Alert
          type="error"
          dismissible
          onDismiss={() => setError("")}
          className="mt-4"
        >
          {error}
        </Alert>
      </section>
    );
  }

  return (
    <section>
      <PageHeader
        title="Sales"
        description="Process retail and wholesale sales, track payments and deliveries."
      >
        <div className="flex gap-2">
          <Link to="/sales/retail/new">
            <Button variant="primary">New Retail Sale</Button>
          </Link>
          <Link to="/sales/wholesale/new">
            <Button variant="secondary">New Wholesale Order</Button>
          </Link>
        </div>
      </PageHeader>

      {loading && (
        <LoadingState text="Loading sales overview..." className="mt-4" />
      )}

      {!loading && (
        <div className="mt-6 grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            title="Today's sales"
            value={formatCurrency(summary?.todaySalesTotal)}
          />
          <StatCard
            title="Today's transactions"
            value={summary?.todaySalesCount}
          />
          <StatCard
            title="This month"
            value={formatCurrency(summary?.monthSalesTotal)}
          />
          <StatCard
            title="Retail total"
            value={formatCurrency(summary?.retailSalesTotal)}
          />
          <StatCard
            title="Wholesale total"
            value={formatCurrency(summary?.wholesaleSalesTotal)}
          />
          <StatCard
            title="Pending deliveries"
            value={summary?.pendingDeliveries}
          />
          <StatCard
            title="Returns (value)"
            value={formatCurrency(summary?.totalReturns)}
          />
        </div>
      )}

      <div className="mt-8 rounded-xl bg-white p-6 shadow">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-800">
            Quick Actions
          </h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Link to="/sales/retail/new" className="block">
            <Button variant="primary" className="w-full justify-start">
              New Retail Sale (POS)
            </Button>
          </Link>
          <Link to="/sales/wholesale/new" className="block">
            <Button variant="secondary" className="w-full justify-start">
              New Wholesale Order
            </Button>
          </Link>
          <Link to="/sales/retail" className="block">
            <Button variant="secondary" className="w-full justify-start">
              Retail Sales History
            </Button>
          </Link>
          <Link to="/sales/wholesale" className="block">
            <Button variant="secondary" className="w-full justify-start">
              Wholesale Orders
            </Button>
          </Link>
          <Link to="/payments" className="block">
            <Button variant="secondary" className="w-full justify-start">
              Record Customer Payment
            </Button>
          </Link>
          <Link to="/deliveries" className="block">
            <Button variant="secondary" className="w-full justify-start">
              Create Delivery
            </Button>
          </Link>
          <Link to="/sales-returns" className="block">
            <Button variant="secondary" className="w-full justify-start">
              Process Return
            </Button>
          </Link>
        </div>
      </div>

      <div className="mt-8 rounded-xl bg-white p-6 shadow">
        <h2 className="mb-4 text-lg font-semibold text-slate-800">
          Recent Sales
        </h2>
        {!loading && recentSales.length === 0 && (
          <EmptyState
            title="No sales yet"
            description="No sales have been recorded."
          />
        )}
        {!loading && recentSales.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left">
              <thead className="bg-slate-50 text-sm text-slate-600">
                <tr>
                  <th className="px-6 py-4">Reference</th>
                  <th className="px-6 py-4">Customer</th>
                  <th className="px-6 py-4">Date</th>
                  <th className="px-6 py-4">Type</th>
                  <th className="px-6 py-4">Total</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-700">
                {recentSales.map((sale) => (
                  <tr key={sale.saleId}>
                    <td className="px-6 py-4 font-mono">
                      {formatSaleReference(sale.saleId, sale.saleType)}
                    </td>
                    <td className="px-6 py-4">
                      {sale.customerName || "Walk-in"}
                    </td>
                    <td className="px-6 py-4">{formatDate(sale.saleDate)}</td>
                    <td className="px-6 py-4">
                      {SALE_TERM_MAP[sale.saleType] || sale.saleType}
                    </td>
                    <td className="px-6 py-4 font-medium">
                      {formatCurrency(sale.totalAmount)}
                    </td>
                    <td className="px-6 py-4">{sale.status}</td>
                    <td className="px-6 py-4">
                      <Link to={getSaleDetailPath(sale)}>
                        <Button variant="ghost" size="sm">
                          View
                        </Button>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="mt-8 rounded-xl bg-white p-6 shadow">
        <h2 className="mb-2 text-lg font-semibold text-slate-800">
          Sales Guide
        </h2>
        <p className="text-sm text-slate-600">
          Backend fact: there is no separate Order entity. A wholesale order is
          a Sale with saleType "Wholesale". Stock is deducted when fulfilment is
          committed (not at sale creation). Payments are recorded at the customer
          level (not per sale).
        </p>
      </div>
    </section>
  );
}
