import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/client";
import { Button, Modal, StatusBadge, Alert, LoadingState, EmptyState, ConfirmationDialog, Input, Select, PageHeader, Pagination } from "../components";
import useAsyncSubmit from "../hooks/useAsyncSubmit";

const emptyProduct = { productName: "", categoryId: "", description: "", status: "Active" };

function ProductModal({ product, categories, onClose, onSave }) {
  const [formData, setFormData] = useState(product ? { ...product, categoryId: String(product.categoryId) } : emptyProduct);
  const { pending, error, run } = useAsyncSubmit();

  function submit(event) {
    event.preventDefault();
    run(() => onSave({ ...formData, categoryId: Number(formData.categoryId) }));
  }

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      closeDisabled={pending}
      title={product ? "Edit Product" : "Add Product"}
      size="lg"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" form="product-form" loading={pending}>{pending ? "Saving..." : "Save"}</Button>
        </>
      }
    >
      <form id="product-form" onSubmit={submit} className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        <Input
          label="Product name"
          value={formData.productName}
          onChange={(event) => setFormData({ ...formData, productName: event.target.value })}
          required
          containerClassName="mb-0"
        />
        <Select
          label="Category"
          value={formData.categoryId}
          onChange={(event) => setFormData({ ...formData, categoryId: event.target.value })}
          options={categories.map((category) => ({ value: category.categoryId, label: category.categoryName }))}
          placeholder="Select a category"
          required
          containerClassName="mb-0"
        />
        <label className="block text-sm font-medium text-slate-700">
          Description
          <textarea value={formData.description || ""} onChange={(event) => setFormData({ ...formData, description: event.target.value })} className="input mt-1" rows="3" />
        </label>
        <Select
          label="Status"
          value={formData.status}
          onChange={(event) => setFormData({ ...formData, status: event.target.value })}
          options={[{ value: "Active", label: "Active" }, { value: "Inactive", label: "Inactive" }]}
          containerClassName="mb-0"
        />
      </form>
    </Modal>
  );
}

export default function ProductsPage() {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmConfig, setConfirmConfig] = useState({ title: "", message: "", destructive: false, onConfirm: null });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [pagination, setPagination] = useState({ currentPage: 1, totalPages: 1, totalItems: 0, pageSize: 25 });

  async function loadProducts() {
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (categoryFilter) params.set("categoryId", categoryFilter);
    if (statusFilter) params.set("status", statusFilter);
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));
    try {
      const data = await apiRequest(`/products?${params.toString()}`);
      setProducts(data.products);
      setPagination(data.pagination || pagination);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    apiRequest("/categories?status=Active")
      .then((data) => { if (active) setCategories(data.categories); })
      .catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(timer);
  }, [search]);

   useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (debouncedSearch) params.set("search", debouncedSearch);
    if (categoryFilter) params.set("categoryId", categoryFilter);
    if (statusFilter) params.set("status", statusFilter);
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    apiRequest(`/products?${params.toString()}`)
      .then((data) => { if (active) { setProducts(data.products); setPagination(data.pagination); } })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [debouncedSearch, categoryFilter, statusFilter, page, pageSize]);

  async function saveProduct(formData) {
    await apiRequest(selectedProduct ? `/products/${selectedProduct.productId}` : "/products", { method: selectedProduct ? "PUT" : "POST", body: JSON.stringify(formData) });
    setMessage(`Product ${selectedProduct ? "updated" : "created"} successfully.`);
    setIsFormOpen(false);
    setSelectedProduct(null);
    await loadProducts();
  }

  async function toggleStatus(product) {
    const status = product.status === "Active" ? "Inactive" : "Active";
    setConfirmConfig({
      title: `${status === "Inactive" ? "Deactivate" : "Activate"} ${product.productName}?`,
      destructive: status === "Inactive",
      onConfirm: async () => {
        try {
          await apiRequest(`/products/${product.productId}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
          setMessage("Product status updated.");
          await loadProducts();
        } catch (requestError) {
          setError(requestError.message);
        }
      },
    });
    setConfirmOpen(true);
  }

  function closeConfirm() {
    setConfirmOpen(false);
  }

  function handleConfirm() {
    if (confirmConfig.onConfirm) confirmConfig.onConfirm();
    closeConfirm();
  }

  return (
    <section>
      <PageHeader
        title="Products"
        description="Manage product information, units and categories."
      >
        <Button type="button" variant="primary" disabled={!categories.length} onClick={() => { setSelectedProduct(null); setIsFormOpen(true); }}>
          + Add Product
        </Button>
      </PageHeader>

      {!categories.length && (
        <Alert type="warning" dismissible onDismiss={() => {}} className="mt-4">
          Create an active category before adding a product.
        </Alert>
      )}
      {message && <Alert type="success" dismissible onDismiss={() => setMessage("")} className="mt-4">{message}</Alert>}
      {error && <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">{error}</Alert>}

      <div className="mt-6 grid gap-3 rounded-xl bg-white p-4 shadow md:grid-cols-3">
        <Input
          value={search}
          onChange={(event) => { setPage(1); setSearch(event.target.value); }}
          placeholder="Search product name"
          containerClassName="mb-0"
        />
        <Select
          value={categoryFilter}
          onChange={(event) => { setPage(1); setCategoryFilter(event.target.value); }}
          options={categories.map((category) => ({ value: category.categoryId, label: category.categoryName }))}
          placeholder="All categories"
          containerClassName="mb-0"
        />
        <Select
          value={statusFilter}
          onChange={(event) => { setPage(1); setStatusFilter(event.target.value); }}
          options={[
            { value: "Active", label: "Active" },
            { value: "Inactive", label: "Inactive" },
          ]}
          placeholder="All statuses"
          containerClassName="mb-0"
        />
      </div>

      <div className="mt-6 overflow-x-auto rounded-xl bg-white shadow">
        {loading && <LoadingState text="Loading products..." />}
        {!loading && products.length === 0 && <EmptyState title="No products found" description="Try a different search term or category." />}
        {!loading && products.length > 0 && (
          <table className="w-full min-w-[850px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr><th className="px-6 py-4">Product</th><th className="px-6 py-4">Category</th><th className="px-6 py-4">Description</th><th className="px-6 py-4">Status</th><th className="px-6 py-4">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {products.map((product) => (
                <tr key={product.productId}>
                  <td className="px-6 py-4 font-medium"><Link to={`/products/${product.productId}`} className="text-blue-600 hover:underline">{product.productName}</Link></td>
                  <td className="px-6 py-4">{product.categoryName}</td>
                  <td className="px-6 py-4">{product.description || "—"}</td>
                  <td className="px-6 py-4"><StatusBadge status={product.status} /></td>
                   <td className="px-6 py-4">
                     <div className="flex flex-wrap items-center gap-2">
                       <Button variant="outline" size="sm" onClick={() => { setSelectedProduct(product); setIsFormOpen(true); }}>Edit</Button>
                       <Button variant="destructive" size="sm" onClick={() => toggleStatus(product)}>{product.status === "Active" ? "Deactivate" : "Activate"}</Button>
                     </div>
                   </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Pagination
        currentPage={pagination.currentPage}
        totalPages={pagination.totalPages}
        totalItems={pagination.totalItems}
        pageSize={pagination.pageSize}
        onPageChange={setPage}
        onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
        className="mt-4 rounded-xl bg-white shadow"
      />

      {isFormOpen && (
        <ProductModal
          product={selectedProduct}
          categories={categories}
          onClose={() => { setIsFormOpen(false); setSelectedProduct(null); }}
          onSave={saveProduct}
        />
      )}

      <ConfirmationDialog
        isOpen={confirmOpen}
        onClose={closeConfirm}
        onConfirm={handleConfirm}
        title={confirmConfig.title}
        message={confirmConfig.message}
        destructive={confirmConfig.destructive}
      />
    </section>
  );
}
