import { useCallback, useEffect, useState } from "react";
import { apiRequest } from "../api/client";
import { Button, Input, StatusBadge, Alert, LoadingState, EmptyState, PageHeader } from "../components";

function formatNumber(value) {
  return Number(value || 0).toLocaleString("en-MM", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });
}

function formatCurrency(value) {
  return `${Number(value || 0).toLocaleString("en-MM")} MMK`;
}

export default function ProductSearchPage() {
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [selectedProductId, setSelectedProductId] = useState(null);
  const [availability, setAvailability] = useState(null);
  const [pricingRules, setPricingRules] = useState([]);
  const [loading, setLoading] = useState(false);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [error, setError] = useState("");

  const searchProducts = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await apiRequest(`/products?search=${encodeURIComponent(searchTerm.trim())}`);
      setSearchResults(data.products);
    } catch (requestError) {
      setError(requestError.message);
      setSearchResults([]);
    } finally {
      setLoading(false);
    }
  }, [searchTerm]);

  useEffect(() => {
    if (!searchTerm.trim()) {
      return;
    }
    const timeoutId = setTimeout(() => {
      void searchProducts();
    }, 300);
    return () => clearTimeout(timeoutId);
  }, [searchTerm, searchProducts]);

  async function checkAvailability(productId) {
    setSelectedProductId(productId);
    setAvailability(null);
    setPricingRules([]);
    setAvailabilityLoading(true);
    setError("");
    try {
      const [availabilityData, pricingData] = await Promise.all([
        apiRequest(`/inventory/availability/${productId}`),
        apiRequest(`/products/${productId}/pricing`),
      ]);
      setAvailability(availabilityData);
      setPricingRules(pricingData.pricingRules);
    } catch (requestError) {
      setError(requestError.message);
      setAvailability(null);
    } finally {
      setAvailabilityLoading(false);
    }
  }

  const selectedProduct = searchResults.find((p) => p.productId === selectedProductId) || availability?.product;

  return (
    <section>
      <PageHeader
        title="Product Search"
        description="Search for a product to check availability and pricing across all warehouses."
      />

      {error && (
        <div className="mt-4">
          <Alert type="error" dismissible onDismiss={() => setError("")}>{error}</Alert>
        </div>
      )}

      <div className="mt-6">
        <Input
          id="product-search"
          label="Search products"
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          placeholder="Enter product name or ID (e.g. PVC Pipe 1 inch)"
        />
        {loading && <LoadingState text="Searching..." size="sm" className="mt-2" />}
      </div>

      {searchResults.length > 0 && (
        <div className="mt-6 overflow-x-auto rounded-xl bg-white shadow">
          <table className="w-full min-w-[700px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr>
                <th className="px-6 py-4">Product</th>
                <th className="px-6 py-4">Category</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {searchResults.map((product) => (
                <tr key={product.productId}>
                  <td className="px-6 py-4 font-medium">{product.productName}</td>
                  <td className="px-6 py-4">{product.categoryName}</td>
                   <td className="px-6 py-4"><StatusBadge status={product.status} /></td>
                  <td className="px-6 py-4">
                    <Button variant="primary" size="sm" onClick={() => checkAvailability(product.productId)}>
                      Check availability
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(!loading && searchTerm.trim() && searchResults.length === 0) && (
        <EmptyState title="No products found" description={`No results for "${searchTerm}".`} />
      )}

      {availabilityLoading && <LoadingState text="Loading availability..." className="mt-6" />}

      {!availabilityLoading && availability && selectedProduct && (
        <article className="mt-8 rounded-xl bg-white p-6 shadow">
          <h3 className="text-xl font-bold text-slate-800">{availability.product.productName}</h3>
          <p className="mt-1 text-sm text-slate-500">Category: {availability.product.categoryName || "—"}</p>

          <div className="mt-6 overflow-x-auto">
            <table className="w-full min-w-[650px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
                <tr>
                  <th className="px-6 py-4">Warehouse</th>
                  <th className="px-6 py-4">Location</th>
                  <th className="px-6 py-4">Unit</th>
                  <th className="px-6 py-4">Available Qty</th>
                  <th className="px-6 py-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-700">
                {availability.warehouses.length === 0 && (
                  <tr>
                    <td colSpan="5" className="px-6 py-8 text-center text-slate-500">
                      No stock records for this product.
                    </td>
                  </tr>
                )}
                {availability.warehouses.map((wh) => (
                  <tr key={wh.warehouseId}>
                    <td className="px-6 py-4">{wh.warehouseName}</td>
                    <td className="px-6 py-4">{wh.location || "\u2014"}</td>
                    <td className="px-6 py-4">{wh.unit}</td>
                    <td className="px-6 py-4">{formatNumber(wh.quantity)}</td>
                    <td className="px-6 py-4">
                      <StatusBadge status={wh.stockStatus} type="availability" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {availability.totalUnit && (
            <p className="mt-4 text-lg font-semibold text-slate-700">
              Total available: {formatNumber(availability.totalAvailableQuantity)} {availability.totalUnit}
            </p>
          )}

          {!availability.totalUnit && availability.warehouses.length > 0 && (
            <p className="mt-4 text-sm text-amber-700">
              Total available cannot be calculated automatically because the product is stored in
              different incompatible units across warehouses.
            </p>
          )}

          {pricingRules.length > 0 && (
            <div className="mt-6">
              <h4 className="text-md font-semibold text-slate-800">Pricing</h4>
              <table className="mt-2 w-full min-w-[500px] text-left">
                <thead className="bg-slate-50 text-sm text-slate-600">
                  <tr>
                    <th className="px-4 py-2">Sales Unit</th>
                    <th className="px-4 py-2">Type</th>
                    <th className="px-4 py-2">Price</th>
                    <th className="px-4 py-2">Markup</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {pricingRules
                    .filter((rule) => rule.status === "Active")
                    .map((rule) => (
                      <tr key={rule.pricingRuleId}>
                        <td className="px-4 py-2">{rule.salesUnit}</td>
                        <td className="px-4 py-2">
                          {rule.pricingMethod === "Fixed" ? "Retail" : rule.pricingMethod === "WholesaleFixed" ? "Wholesale" : "Markup"}
                        </td>
                        <td className="px-4 py-2">{rule.fixedPrice ? formatCurrency(rule.fixedPrice) : "—"}</td>
                        <td className="px-4 py-2">{rule.markupValue ? `${Number(rule.markupValue).toLocaleString("en-MM")}%` : "—"}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </article>
      )}
    </section>
  );
}
