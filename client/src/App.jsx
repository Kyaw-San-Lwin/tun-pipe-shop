import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Outlet, Route, Routes, useNavigate } from "react-router-dom";
import { apiRequest } from "./api/client";
const LoginPage = lazy(() => import("./pages/LoginPage"));
const ProductsPage = lazy(() => import("./pages/ProductsPage"));
const ProductDetailsPage = lazy(() => import("./pages/ProductDetailsPage"));
const DashboardPage = lazy(() => import("./pages/DashboardPage"));
const WarehousesPage = lazy(() => import("./pages/WarehousesPage"));
const WarehouseDetailPage = lazy(() => import("./pages/WarehouseDetailPage"));
const InventoryPage = lazy(() => import("./pages/InventoryPage"));
const InventoryDetailPage = lazy(() => import("./pages/InventoryDetailPage"));
const SalesPage = lazy(() => import("./pages/SalesPage"));
const RetailSalesPage = lazy(() => import("./pages/RetailSalesPage"));
const RetailSalesListPage = lazy(() => import("./pages/RetailSalesListPage"));
const WholesaleOrdersPage = lazy(() => import("./pages/WholesaleOrdersPage"));
const WholesaleOrderPage = lazy(() => import("./pages/WholesaleOrderPage"));
const SaleDetailPage = lazy(() => import("./pages/SaleDetailPage"));
const GoodsReceivingPage = lazy(() => import("./pages/GoodsReceivingPage"));
const PaymentsPage = lazy(() => import("./pages/PaymentsPage"));
const SalesReturnsPage = lazy(() => import("./pages/SalesReturnsPage"));
const DeliveriesPage = lazy(() => import("./pages/DeliveriesPage"));
const MaterialIssuesPage = lazy(() => import("./pages/MaterialIssuesPage"));
const ExternalProcurementsPage = lazy(() => import("./pages/ExternalProcurementsPage"));
const CategoriesPage = lazy(() => import("./pages/CategoriesPage"));
const CustomersPage = lazy(() => import("./pages/CustomersPage"));
const CustomerProfilePage = lazy(() => import("./pages/CustomerProfilePage"));
const SuppliersPage = lazy(() => import("./pages/SuppliersPage"));
const UsersPage = lazy(() => import("./pages/UsersPage"));
const ProductSearchPage = lazy(() => import("./pages/ProductSearchPage"));
const ForecastingPage = lazy(() => import("./pages/ForecastingPage"));
const ReportsPage = lazy(() => import("./pages/ReportsPage"));
const MyProfilePage = lazy(() => import("./pages/MyProfilePage"));
import { AppLayout } from "./components/layout";

function getAuthUser() {
  try {
    return JSON.parse(localStorage.getItem("authUser") || "null");
  } catch {
    return null;
  }
}

function RequireAuth() {
  return localStorage.getItem("authToken") ? (
    <Outlet />
  ) : (
    <Navigate to="/login" replace />
  );
}

function RequireOwner() {
  const [authorized, setAuthorized] = useState(null);

  useEffect(() => {
    let active = true;
    apiRequest("/auth/profile")
      .then(({ user }) => {
        if (active) setAuthorized(user?.role === "Owner");
      })
      .catch(() => {
        if (active) setAuthorized(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (authorized === null)
    return <p className="text-slate-600">Checking access...</p>;
  return authorized ? <Outlet /> : <Navigate to="/" replace />;
}

function RequireMaterialIssueAccess() {
  const [authorized, setAuthorized] = useState(null);

  useEffect(() => {
    let active = true;
    apiRequest("/auth/profile")
      .then(({ user }) => {
        if (active) setAuthorized(["Owner", "Staff"].includes(user?.role));
      })
      .catch(() => {
        if (active) setAuthorized(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (authorized === null)
    return <p className="text-slate-600">Checking access...</p>;
  return authorized ? <Outlet /> : <Navigate to="/" replace />;
}

function AuthenticatedLayout() {
  const [currentUser, setCurrentUser] = useState(getAuthUser);
  const navigate = useNavigate();

  useEffect(() => {
    const handleAuthExpired = () => {
      setCurrentUser(null);
      navigate("/login", { replace: true });
    };
    const handleUserUpdated = (event) => {
      const updatedUser = event.detail;
      if (!updatedUser) return;
      setCurrentUser(updatedUser);
      localStorage.setItem("authUser", JSON.stringify(updatedUser));
    };
    window.addEventListener("auth:expired", handleAuthExpired);
    window.addEventListener("auth:user-updated", handleUserUpdated);
    return () => {
      window.removeEventListener("auth:expired", handleAuthExpired);
      window.removeEventListener("auth:user-updated", handleUserUpdated);
    };
  }, [navigate]);

  useEffect(() => {
    let active = true;
    apiRequest("/auth/profile")
      .then(({ user }) => {
        if (!active) return;
        setCurrentUser(user);
        localStorage.setItem("authUser", JSON.stringify(user));
      })
      .catch(() => {
        if (active) setCurrentUser(null);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <AppLayout
      user={currentUser}
      onLogout={() => {
        localStorage.removeItem("authToken");
        localStorage.removeItem("authUser");
        setCurrentUser(null);
        navigate("/login", { replace: true });
      }}
    />
  );
}

export default function App() {
  return (
    <Suspense fallback={<div role="status" className="p-6 text-slate-600">Loading page…</div>}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<RequireAuth />}>
          <Route element={<AuthenticatedLayout />}>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/profile" element={<MyProfilePage />} />
            <Route path="/categories" element={<CategoriesPage />} />
            <Route path="/products" element={<ProductsPage />} />
            <Route path="/products/:id" element={<ProductDetailsPage />} />
            <Route path="/product-search" element={<ProductSearchPage />} />
            <Route path="/customers" element={<CustomersPage />} />
            <Route path="/customers/:id" element={<CustomerProfilePage />} />
            <Route path="/suppliers" element={<SuppliersPage />} />
            <Route path="/warehouses" element={<WarehousesPage />} />
            <Route path="/warehouses/:id" element={<WarehouseDetailPage />} />
            <Route path="/warehouses/:id/inventory" element={<WarehousesPage />} />
            <Route path="/inventory" element={<InventoryPage />} />
            <Route path="/inventory/product" element={<Navigate to="/inventory" replace />} />
            <Route path="/inventory/product/:productId" element={<InventoryDetailPage />} />
            <Route path="/sales" element={<SalesPage />} />
            <Route path="/sales/retail" element={<RetailSalesListPage />} />
            <Route path="/sales/retail/new" element={<RetailSalesPage />} />
            <Route path="/sales/wholesale" element={<WholesaleOrdersPage />} />
            <Route path="/sales/wholesale/new" element={<WholesaleOrderPage />} />
            <Route path="/sales/:type/:id" element={<SaleDetailPage />} />
            <Route path="/payments" element={<PaymentsPage />} />
            <Route path="/sales-returns" element={<SalesReturnsPage />} />
            <Route path="/deliveries" element={<DeliveriesPage />} />
            <Route element={<RequireMaterialIssueAccess />}>
              <Route path="/material-issues" element={<MaterialIssuesPage />} />
            </Route>
            <Route element={<RequireOwner />}>
              <Route path="/external-procurements" element={<ExternalProcurementsPage />} />
            </Route>
            <Route element={<RequireOwner />}>
              <Route path="/users" element={<UsersPage />} />
            </Route>
            <Route element={<RequireOwner />}>
              <Route path="/forecasting" element={<ForecastingPage />} />
            </Route>
            <Route element={<RequireOwner />}>
              <Route path="/reports" element={<ReportsPage />} />
            </Route>
            <Route element={<RequireOwner />}>
              <Route path="/goods-receiving" element={<GoodsReceivingPage />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </Suspense>
  );
}
