import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiRequest } from "../api/client";
import { Button, Modal, StatusBadge, Alert, LoadingState, EmptyState, ConfirmationDialog, Input, Select, PageHeader } from "../components";

const blankWarehouse = { warehouseName: "", location: "", description: "", warehouseType: "External Storage", status: "Active" };

function SummaryCard({ label, value }) {
  return (
    <div className="text-center">
      <p className="text-3xl font-bold text-slate-800">{value}</p>
      <p className="mt-1 text-sm text-slate-500">{label}</p>
    </div>
  );
}

function WarehouseModal({ warehouse, onClose, onSave }) {
  const [form, setForm] = useState(warehouse || blankWarehouse);

  function submit(event) {
    event.preventDefault();
    onSave(form);
  }

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={warehouse ? "Edit Warehouse" : "Add Warehouse"}
      size="lg"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" form="warehouse-form">Save</Button>
        </>
      }
    >
      <form id="warehouse-form" onSubmit={submit} className="space-y-4">
        <Input
          label="Warehouse name"
          value={form.warehouseName}
          onChange={(event) => setForm({ ...form, warehouseName: event.target.value })}
          required
          containerClassName="mb-0"
        />
        <Input
          label="Location"
          value={form.location}
          onChange={(event) => setForm({ ...form, location: event.target.value })}
          required
          containerClassName="mb-0"
        />
        <label className="block text-sm font-medium text-slate-700">
          Description
          <textarea value={form.description || ""} onChange={(event) => setForm({ ...form, description: event.target.value })} className="input mt-1" rows="3" />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Type"
            value={form.warehouseType}
            onChange={(event) => setForm({ ...form, warehouseType: event.target.value })}
            options={[
              { value: "Main Shop", label: "Main Shop" },
              { value: "External Storage", label: "External Storage" },
            ]}
            containerClassName="mb-0"
          />
          <Select
            label="Status"
            value={form.status}
            onChange={(event) => setForm({ ...form, status: event.target.value })}
            options={[{ value: "Active", label: "Active" }, { value: "Inactive", label: "Inactive" }]}
            containerClassName="mb-0"
          />
        </div>
      </form>
    </Modal>
  );
}

export default function WarehousesPage() {
  const navigate = useNavigate();
  const [warehouses, setWarehouses] = useState([]);
  const [selected, setSelected] = useState(null);
  const [open, setOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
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
    if (typeFilter) params.set("warehouseType", typeFilter);
    try {
      const data = await apiRequest(`/warehouses?${params.toString()}`);
      setWarehouses(data.warehouses);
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
    if (typeFilter) params.set("warehouseType", typeFilter);
    apiRequest(`/warehouses?${params.toString()}`)
      .then((data) => { if (active) setWarehouses(data.warehouses); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [statusFilter, typeFilter]);

  async function save(form) {
    try {
      await apiRequest(selected ? `/warehouses/${selected.warehouseId}` : "/warehouses", { method: selected ? "PUT" : "POST", body: JSON.stringify(form) });
      setMessage(`Warehouse ${selected ? "updated" : "created"}.`);
      setOpen(false);
      setSelected(null);
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function toggle(warehouse) {
    const status = warehouse.status === "Active" ? "Inactive" : "Active";
    setConfirmConfig({
      title: `${status === "Inactive" ? "Deactivate" : "Activate"} ${warehouse.warehouseName}?`,
      destructive: status === "Inactive",
      onConfirm: async () => {
        try {
          await apiRequest(`/warehouses/${warehouse.warehouseId}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
          setMessage("Warehouse status updated.");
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
        title="Warehouses"
        description="Manage the main shop and external storage locations."
      >
        <Button type="button" variant="primary" onClick={() => { setSelected(null); setOpen(true); }}>
          + Add Warehouse
        </Button>
      </PageHeader>

      {message && <Alert type="success" dismissible onDismiss={() => setMessage("")} className="mt-4">{message}</Alert>}
      {error && <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">{error}</Alert>}

      {!warehouses?.length && !loading && (
        <div className="mt-6 grid gap-4 rounded-xl bg-white p-6 shadow sm:grid-cols-3">
          <SummaryCard label="Total Locations" value={0} />
          <SummaryCard label="Main Shop" value={0} />
          <SummaryCard label="External Storage" value={0} />
        </div>
      )}

      {warehouses.length > 0 && (
        <div className="mt-6 grid gap-4 rounded-xl bg-white p-6 shadow sm:grid-cols-3">
          <SummaryCard label="Total Locations" value={warehouses.length} />
          <SummaryCard label="Main Shop" value={warehouses.filter((w) => w.warehouseType === "Main Shop").length} />
          <SummaryCard label="External Storage" value={warehouses.filter((w) => w.warehouseType === "External Storage").length} />
        </div>
      )}

      {message && <Alert type="success" dismissible onDismiss={() => setMessage("")} className="mt-4">{message}</Alert>}
      {error && <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">{error}</Alert>}

      <div className="mt-6 grid gap-3 rounded-xl bg-white p-4 shadow md:grid-cols-2">
        <Select
          value={statusFilter}
          onChange={(event) => { setLoading(true); setStatusFilter(event.target.value); }}
          options={[
            { value: "Active", label: "Active" },
            { value: "Inactive", label: "Inactive" },
          ]}
          placeholder="All statuses"
          containerClassName="mb-0"
        />
        <Select
          value={typeFilter}
          onChange={(event) => { setLoading(true); setTypeFilter(event.target.value); }}
          options={[
            { value: "Main Shop", label: "Main Shop" },
            { value: "External Storage", label: "External Storage" },
          ]}
          placeholder="All warehouse types"
          containerClassName="mb-0"
        />
      </div>

      <div className="mt-6 overflow-x-auto rounded-xl bg-white shadow">
        {loading && <LoadingState text="Loading warehouses..." />}
        {!loading && warehouses.length === 0 && <EmptyState title="No warehouses found" description="No storage locations have been set up yet." />}
        {!loading && warehouses.length > 0 && (
          <table className="w-full min-w-[700px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr><th className="px-6 py-4">Warehouse</th><th className="px-6 py-4">Location</th><th className="px-6 py-4">Type</th><th className="px-6 py-4">Status</th><th className="px-6 py-4">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-700">
              {warehouses.map((warehouse) => (
                <tr key={warehouse.warehouseId}>
                  <td className="px-6 py-4">
                    <button
                      type="button"
                      onClick={() => navigate(`/warehouses/${warehouse.warehouseId}`)}
                      className="font-medium text-blue-600 hover:text-blue-800 hover:underline"
                    >
                      {warehouse.warehouseName}
                    </button>
                  </td>
                  <td className="px-6 py-4">{warehouse.location}</td>
                  <td className="px-6 py-4">{warehouse.warehouseType}</td>
                  <td className="px-6 py-4"><StatusBadge status={warehouse.status} /></td>
                  <td className="px-6 py-4">
                    <Button variant="ghost" size="sm" className="mr-2" onClick={() => { setSelected(warehouse); setOpen(true); }}>Edit</Button>
                    <Button variant="destructive" size="sm" onClick={() => toggle(warehouse)}>{warehouse.status === "Active" ? "Deactivate" : "Activate"}</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {open && <WarehouseModal warehouse={selected} onClose={() => { setOpen(false); setSelected(null); }} onSave={save} />}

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
