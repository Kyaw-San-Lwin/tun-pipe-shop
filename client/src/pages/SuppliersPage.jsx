import { useEffect, useState } from "react";
import { apiRequest } from "../api/client";
import { Button, Modal, StatusBadge, Alert, LoadingState, EmptyState, ConfirmationDialog, Input, Select, PageHeader } from "../components";

const blankSupplier = { supplierName: "", phone: "", address: "", status: "Active" };

function SupplierModal({ supplier, onClose, onSave }) {
  const [form, setForm] = useState(supplier || blankSupplier);

  function submit(event) {
    event.preventDefault();
    onSave(form);
  }

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={supplier ? "Edit Supplier" : "Add Supplier"}
      size="lg"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" form="supplier-form">Save</Button>
        </>
      }
    >
      <form id="supplier-form" onSubmit={submit} className="space-y-4">
        <Input
          label="Supplier name"
          value={form.supplierName}
          onChange={(event) => setForm({ ...form, supplierName: event.target.value })}
          required
          containerClassName="mb-0"
        />
        <Input
          label="Phone"
          value={form.phone || ""}
          onChange={(event) => setForm({ ...form, phone: event.target.value })}
          containerClassName="mb-0"
        />
        <label className="block text-sm font-medium text-slate-700">
          Address
          <textarea value={form.address || ""} onChange={(event) => setForm({ ...form, address: event.target.value })} className="input mt-1" rows="3" />
        </label>
        <Select
          label="Status"
          value={form.status}
          onChange={(event) => setForm({ ...form, status: event.target.value })}
          options={[{ value: "Active", label: "Active" }, { value: "Inactive", label: "Inactive" }]}
          containerClassName="mb-0"
        />
      </form>
    </Modal>
  );
}

export default function SuppliersPage() {
  const [suppliers, setSuppliers] = useState([]);
  const [selected, setSelected] = useState(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmConfig, setConfirmConfig] = useState({ title: "", message: "", destructive: false, onConfirm: null });

  async function load() {
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (search) params.set("search", search);
    try {
      const data = await apiRequest(`/suppliers?${params.toString()}`);
      setSuppliers(data.suppliers);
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
    if (search) params.set("search", search);
    apiRequest(`/suppliers?${params.toString()}`)
      .then((data) => { if (active) setSuppliers(data.suppliers); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [search, statusFilter]);

  async function save(form) {
    try {
      await apiRequest(selected ? `/suppliers/${selected.supplierId}` : "/suppliers", { method: selected ? "PUT" : "POST", body: JSON.stringify(form) });
      setMessage(`Supplier ${selected ? "updated" : "created"}.`);
      setOpen(false);
      setSelected(null);
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function toggle(supplier) {
    const status = supplier.status === "Active" ? "Inactive" : "Active";
    setConfirmConfig({
      title: `${status === "Inactive" ? "Deactivate" : "Activate"} ${supplier.supplierName}?`,
      destructive: status === "Inactive",
      onConfirm: async () => {
        try {
          await apiRequest(`/suppliers/${supplier.supplierId}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
          setMessage("Supplier status updated.");
          await load();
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
        title="Suppliers"
        description="Manage supplier information for goods receiving and procurement."
      >
        <Button type="button" variant="primary" onClick={() => { setSelected(null); setOpen(true); }}>
          + Add Supplier
        </Button>
      </PageHeader>

      {message && <Alert type="success" dismissible onDismiss={() => setMessage("")} className="mt-4">{message}</Alert>}
      {error && <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">{error}</Alert>}

      <div className="mt-6 grid gap-3 rounded-xl bg-white p-4 shadow md:grid-cols-2">
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search name or phone"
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
        {loading && <LoadingState text="Loading suppliers..." />}
        {!loading && suppliers.length === 0 && <EmptyState title="No suppliers found" description="Add your first supplier." />}
        {!loading && suppliers.length > 0 && (
          <table className="w-full min-w-[700px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr><th className="px-6 py-4">Name</th><th className="px-6 py-4">Phone</th><th className="px-6 py-4">Address</th><th className="px-6 py-4">Status</th><th className="px-6 py-4">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-700">
              {suppliers.map((supplier) => (
                <tr key={supplier.supplierId}>
                  <td className="px-6 py-4 font-medium">{supplier.supplierName}</td>
                  <td className="px-6 py-4">{supplier.phone || "—"}</td>
                  <td className="px-6 py-4">{supplier.address || "—"}</td>
                  <td className="px-6 py-4"><StatusBadge status={supplier.status} /></td>
                  <td className="px-6 py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button variant="outline" size="sm" onClick={() => { setSelected(supplier); setOpen(true); }}>Edit</Button>
                      <Button variant="destructive" size="sm" onClick={() => toggle(supplier)}>{supplier.status === "Active" ? "Deactivate" : "Activate"}</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {open && <SupplierModal supplier={selected} onClose={() => { setOpen(false); setSelected(null); }} onSave={save} />}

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
