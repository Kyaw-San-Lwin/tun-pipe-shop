import { useEffect, useState } from "react";
import { Navigate, Outlet, Route, Routes, useNavigate } from "react-router-dom";
import { apiRequest } from "./api/client";
import LoginPage from "./pages/LoginPage";
import ProductsPage from "./pages/ProductsPage";
import ProductDetailsPage from "./pages/ProductDetailsPage";
import DashboardPage from "./pages/DashboardPage";
import WarehousesPage from "./pages/WarehousesPage";
import WarehouseDetailPage from "./pages/WarehouseDetailPage";
import InventoryPage from "./pages/InventoryPage";
import InventoryDetailPage from "./pages/InventoryDetailPage";
import SalesPage from "./pages/SalesPage";
import RetailSalesPage from "./pages/RetailSalesPage";
import RetailSalesListPage from "./pages/RetailSalesListPage";
import WholesaleOrdersPage from "./pages/WholesaleOrdersPage";
import WholesaleOrderPage from "./pages/WholesaleOrderPage";
import SaleDetailPage from "./pages/SaleDetailPage";
import GoodsReceivingPage from "./pages/GoodsReceivingPage";
import PaymentsPage from "./pages/PaymentsPage";
import SalesReturnsPage from "./pages/SalesReturnsPage";
import DeliveriesPage from "./pages/DeliveriesPage";
import MaterialIssuesPage from "./pages/MaterialIssuesPage";
import ExternalProcurementsPage from "./pages/ExternalProcurementsPage";
import CategoriesPage from "./pages/CategoriesPage";
import CustomersPage from "./pages/CustomersPage";
import CustomerProfilePage from "./pages/CustomerProfilePage";
import SuppliersPage from "./pages/SuppliersPage";
import UsersPage from "./pages/UsersPage";
import ProductSearchPage from "./pages/ProductSearchPage";
import ForecastingPage from "./pages/ForecastingPage";
import ReportsPage from "./pages/ReportsPage";
import MyProfilePage from "./pages/MyProfilePage";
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
          <Route path="/material-issues" element={<MaterialIssuesPage />} />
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
  );
}
