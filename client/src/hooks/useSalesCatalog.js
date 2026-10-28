import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "../api/client";
import { getSalesUnits, resolveUnitPrice } from "../utils/salesHelpers";

export default function useSalesCatalog({
  customerType,
  search,
  page,
  pageSize,
  onPageOutOfRange,
} = {}) {
  const [products, setProducts] = useState([]);
  const [productMap, setProductMap] = useState({});
  const [unitsByProduct, setUnitsByProduct] = useState({});
  const [pricingByProduct, setPricingByProduct] = useState({});
  const [customers, setCustomers] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const availabilityCache = useRef({});
  const [availabilityByProduct, setAvailabilityByProduct] = useState({});
  const [loading, setLoading] = useState(true);
  const [pagination, setPagination] = useState(null);
  const [loadingAvailability, setLoadingAvailability] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const customerUrl = customerType
      ? `/customers?status=Active&customerType=${encodeURIComponent(customerType)}`
      : "/customers?status=Active";
    Promise.all([
      apiRequest(customerUrl),
      apiRequest("/warehouses?status=Active"),
    ])
      .then(([customerData, warehouseData]) => {
        if (!active) return;
        setCustomers(customerData.customers || []);
        setWarehouses(warehouseData.warehouses || []);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      });
    return () => {
      active = false;
    };
  }, [customerType]);

  useEffect(() => {
    let active = true;
    const loadData = async () => {
      setLoading(true);
      setError("");
      try {
        const paginated = Number.isInteger(page) && Number.isInteger(pageSize);
        const productParams = new URLSearchParams({ status: "Active" });
        if (paginated) {
          productParams.set("page", String(page));
          productParams.set("pageSize", String(pageSize));
          productParams.set("includeDetails", "true");
          if (search?.trim()) productParams.set("search", search.trim());
        }
        const productData = await apiRequest(
          `/products?${productParams.toString()}`,
        );
        if (!active) return;
        const productList = productData.products || [];
        const productLookup = {};
        productList.forEach((product) => {
          productLookup[product.productId] = product;
        });
        setProducts(productList);
        setProductMap(productLookup);
        setPagination(productData.pagination || null);
        if (
          paginated &&
          productData.pagination?.totalPages > 0 &&
          page > productData.pagination.totalPages
        ) {
          onPageOutOfRange?.(productData.pagination.totalPages);
        }
        if (paginated) {
          const unitsMap = productData.unitsByProduct || {};
          const pricingMap = productData.pricingByProduct || {};
          setUnitsByProduct(unitsMap);
          setPricingByProduct(pricingMap);
          const availabilityMap = productData.availabilityByProduct || {};
          setAvailabilityByProduct(availabilityMap);
          availabilityCache.current = availabilityMap;
          return;
        }

        const unitResults = await Promise.all(
          productList.map((product) =>
            apiRequest(`/products/${product.productId}/units?status=Active`),
          ),
        );
        if (!active) return;
        const unitsMap = {};
        productList.forEach((product, index) => {
          unitsMap[product.productId] = unitResults[index]?.units || [];
        });
        setUnitsByProduct(unitsMap);

        const pricingResults = await Promise.all(
          productList.map((product) =>
            apiRequest(`/products/${product.productId}/pricing`),
          ),
        );
        if (!active) return;
        const pricingMap = {};
        productList.forEach((product, index) => {
          pricingMap[product.productId] =
            pricingResults[index]?.pricingRules || [];
        });
        setPricingByProduct(pricingMap);

        const availabilityResults = await Promise.all(
          productList.map((product) =>
            apiRequest(`/inventory/availability/${product.productId}`).catch(
              () => null,
            ),
          ),
        );
        if (!active) return;
        const availabilityMap = {};
        productList.forEach((product, index) => {
          const data = availabilityResults[index];
          availabilityMap[product.productId] = data;
          availabilityCache.current[product.productId] = data;
        });
        setAvailabilityByProduct(availabilityMap);
      } catch (requestError) {
        if (active) setError(requestError.message);
      } finally {
        if (active) setLoading(false);
      }
    };
    loadData();
    return () => {
      active = false;
    };
  }, [onPageOutOfRange, page, pageSize, search]);

  const fetchAvailability = useCallback(async (productId) => {
    const id = Number(productId);
    if (!id || availabilityCache.current[id]) {
      return availabilityCache.current[id] || null;
    }
    setLoadingAvailability(true);
    try {
      const data = await apiRequest(`/inventory/availability/${id}`);
      availabilityCache.current[id] = data;
      setAvailabilityByProduct((previous) => ({ ...previous, [id]: data }));
      return data;
    } catch (requestError) {
      if (id)
        setError(
          requestError.message || "Could not load product availability.",
        );
      return null;
    } finally {
      setLoadingAvailability(false);
    }
  }, []);

  const getUnitsForProduct = useCallback(
    (productId) => {
      const units = unitsByProduct[Number(productId)] || [];
      return units.filter((u) => u.status === "Active" || !u.status);
    },
    [unitsByProduct],
  );

  const getDefaultUnit = useCallback(
    (productId) => {
      return getSalesUnits(getUnitsForProduct(productId))[0]?.unitName || "";
    },
    [getUnitsForProduct],
  );

  const getPriceForProduct = useCallback(
    (productId, unit, saleType, customerId) => {
      const rules = pricingByProduct[Number(productId)] || [];
      return resolveUnitPrice(rules, unit, saleType, customerId);
    },
    [pricingByProduct],
  );

  const getProduct = useCallback(
    (productId) => productMap[Number(productId)] || null,
    [productMap],
  );

  const getCustomer = useCallback(
    (customerId) =>
      customers.find((c) => c.customerId === Number(customerId)) || null,
    [customers],
  );

  return {
    products,
    productMap,
    unitsByProduct,
    pricingByProduct,
    customers,
    warehouses,
    availabilityByProduct,
    loading,
    loadingAvailability,
    error,
    pagination,
    fetchAvailability,
    getAvailability: (productId) =>
      availabilityByProduct[Number(productId)] || null,
    getAvailabilityCached: (productId) =>
      availabilityCache.current[Number(productId)] || null,
    getUnitsForProduct,
    getDefaultUnit,
    getPriceForProduct,
    getProduct,
    getCustomer,
  };
}
