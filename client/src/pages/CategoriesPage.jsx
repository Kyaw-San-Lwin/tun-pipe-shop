import { useEffect, useState } from "react";
import { apiRequest } from "../api/client";
import { Button, Modal, StatusBadge, Alert, LoadingState, EmptyState, ConfirmationDialog, Input, Select, PageHeader } from "../components";

const emptyCategory = { categoryName: "", description: "", status: "Active" };

function CategoryModal({ category, onClose, onSave }) {
  const [formData, setFormData] = useState(category || emptyCategory);

  function submit(event) {
    event.preventDefault();
    onSave(formData);
  }

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={category ? "Edit Category" : "Add Category"}
      size="lg"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" form="category-form">Save</Button>
        </>
      }
    >
      <form id="category-form" onSubmit={submit} className="space-y-4">
        <Input
          label="Category name"
          value={formData.categoryName}
          onChange={(event) => setFormData({ ...formData, categoryName: event.target.value })}
          required
          containerClassName="mb-0"
        />
        <label className="block text-sm font-medium text-slate-700">
          Description
          <textarea
            value={formData.description || ""}
            onChange={(event) => setFormData({ ...formData, description: event.target.value })}
            className="input mt-1"
            rows="3"
          />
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

export default function CategoriesPage() {
   const [categories, setCategories] = useState([]);
   const [selectedCategory, setSelectedCategory] = useState(null);
   const [isFormOpen, setIsFormOpen] = useState(false);
   const [loading, setLoading] = useState(true);
   const [error, setError] = useState("");
   const [message, setMessage] = useState("");
   const [confirmOpen, setConfirmOpen] = useState(false);
   const [search, setSearch] = useState("");
   const [statusFilter, setStatusFilter] = useState("");
   const [confirmConfig, setConfirmConfig] = useState({ title: "", message: "", destructive: false, onConfirm: null });

  async function loadCategories() {
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (statusFilter) params.set("status", statusFilter);
    try {
      const data = await apiRequest(`/categories?${params.toString()}`);
      setCategories(data.categories);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (statusFilter) params.set("status", statusFilter);
    apiRequest(`/categories?${params.toString()}`)
      .then((data) => { if (active) { setCategories(data.categories); setLoading(false); } })
      .catch((requestError) => { if (active) { setError(requestError.message); setLoading(false); } });
    return () => { active = false; };
  }, [search, statusFilter]);

  async function saveCategory(formData) {
    try {
      const path = selectedCategory ? `/categories/${selectedCategory.categoryId}` : "/categories";
      await apiRequest(path, { method: selectedCategory ? "PUT" : "POST", body: JSON.stringify(formData) });
      setMessage(`Category ${selectedCategory ? "updated" : "created"} successfully.`);
      setIsFormOpen(false);
      setSelectedCategory(null);
      await loadCategories();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function toggleStatus(category) {
    const status = category.status === "Active" ? "Inactive" : "Active";
    setConfirmConfig({
      title: `${status === "Inactive" ? "Deactivate" : "Activate"} ${category.categoryName}?`,
      destructive: status === "Inactive",
      onConfirm: async () => {
        try {
          await apiRequest(`/categories/${category.categoryId}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
          setMessage("Category status updated.");
          await loadCategories();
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
        title="Categories"
        description="Organise products into categories."
      >
        <Button type="button" variant="primary" onClick={() => { setSelectedCategory(null); setIsFormOpen(true); }}>
          + Add Category
        </Button>
      </PageHeader>

      {message && <Alert type="success" dismissible onDismiss={() => setMessage("")}>{message}</Alert>}
      {error && <Alert type="error" dismissible onDismiss={() => setError("")}>{error}</Alert>}

      <div className="mt-6 grid gap-3 rounded-xl bg-white p-4 shadow md:grid-cols-2">
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search category name"
          containerClassName="mb-0"
        />
        <Select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          options={[
            { value: "Active", label: "Active" },
            { value: "Inactive", label: "Inactive" },
          ]}
          placeholder="All statuses"
          containerClassName="mb-0"
        />
      </div>

      <div className="mt-6 overflow-x-auto rounded-xl bg-white shadow">
        {loading && <LoadingState text="Loading categories..." />}
        {!loading && categories.length === 0 && <EmptyState title="No categories yet" description="Add your first category." />}
        {!loading && categories.length > 0 && (
          <table className="w-full min-w-[700px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr><th className="px-6 py-4">Name</th><th className="px-6 py-4">Description</th><th className="px-6 py-4">Status</th><th className="px-6 py-4">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {categories.map((category) => (
                <tr key={category.categoryId}>
                  <td className="px-6 py-4 font-medium">{category.categoryName}</td>
                  <td className="px-6 py-4">{category.description || "—"}</td>
                  <td className="px-6 py-4"><StatusBadge status={category.status} /></td>
                    <td className="px-6 py-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <Button variant="outline" size="sm" onClick={() => { setSelectedCategory(category); setIsFormOpen(true); }}>Edit</Button>
                        <Button variant="destructive" size="sm" onClick={() => toggleStatus(category)}>{category.status === "Active" ? "Deactivate" : "Activate"}</Button>
                      </div>
                    </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {isFormOpen && (
        <CategoryModal
          category={selectedCategory}
          onClose={() => { setIsFormOpen(false); setSelectedCategory(null); }}
          onSave={saveCategory}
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
