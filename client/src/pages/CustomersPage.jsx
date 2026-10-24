import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/client";
import {
  Button,
  Modal,
  StatusBadge,
  Alert,
  LoadingState,
  EmptyState,
  ConfirmationDialog,
  Input,
  Select,
  PageHeader,
} from "../components";

const blankCustomer = {
  customerName: "",
  phone: "",
  deliveryAddress: "",
  customerType: "Retail",
  status: "Active",
};

function CustomerModal({ customer, onClose, onSave }) {
  const [form, setForm] = useState(customer || blankCustomer);

  function submit(event) {
    event.preventDefault();
    onSave(form);
  }

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={customer ? "Edit Customer" : "Add Customer"}
      size="lg"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            form="customer-form"
          >
            Save
          </Button>
        </>
      }
    >
      <form id="customer-form" onSubmit={submit} className="space-y-4">
        <Input
          label="Customer name"
          value={form.customerName}
          onChange={(event) =>
            setForm({ ...form, customerName: event.target.value })
          }
          required
          containerClassName="mb-0"
        />
        <Input
          label="Phone"
          value={form.phone}
          onChange={(event) => setForm({ ...form, phone: event.target.value })}
          required
          containerClassName="mb-0"
        />
        <label className="block text-sm font-medium text-slate-700">
          Delivery address
          <textarea
            value={form.deliveryAddress || ""}
            onChange={(event) =>
              setForm({ ...form, deliveryAddress: event.target.value })
            }
            className="input mt-1"
            rows="3"
          />
        </label>
        <Select
          label="Customer type"
          value={form.customerType}
          onChange={(event) =>
            setForm({ ...form, customerType: event.target.value })
          }
          options={[
            { value: "Retail", label: "Retail" },
            { value: "Wholesale", label: "Wholesale" },
          ]}
          containerClassName="mb-0"
        />
        <Select
          label="Status"
          value={form.status}
          onChange={(event) => setForm({ ...form, status: event.target.value })}
          options={[
            { value: "Active", label: "Active" },
            { value: "Inactive", label: "Inactive" },
          ]}
          containerClassName="mb-0"
        />
      </form>
    </Modal>
  );
}

export default function CustomersPage() {
  const [customers, setCustomers] = useState([]);
  const [selected, setSelected] = useState(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmConfig, setConfirmConfig] = useState({
    title: "",
    message: "",
    destructive: false,
    onConfirm: null,
  });

  async function load() {
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (typeFilter) params.set("customerType", typeFilter);
    if (search) params.set("search", search);
    try {
      const data = await apiRequest(`/customers?${params.toString()}`);
      setCustomers(data.customers);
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
    if (typeFilter) params.set("customerType", typeFilter);
    if (search) params.set("search", search);
    apiRequest(`/customers?${params.toString()}`)
      .then((data) => {
        if (active) setCustomers(data.customers);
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
  }, [search, statusFilter, typeFilter]);

  async function save(form) {
    try {
      await apiRequest(
        selected ? `/customers/${selected.customerId}` : "/customers",
        { method: selected ? "PUT" : "POST", body: JSON.stringify(form) },
      );
      setMessage(`Customer ${selected ? "updated" : "created"}.`);
      setOpen(false);
      setSelected(null);
      await load();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function toggle(customer) {
    const status = customer.status === "Active" ? "Inactive" : "Active";
    setConfirmConfig({
      title: `${status === "Inactive" ? "Deactivate" : "Activate"} ${customer.customerName}?`,
      destructive: status === "Inactive",
      onConfirm: async () => {
        try {
          await apiRequest(`/customers/${customer.customerId}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status }),
          });
          setMessage("Customer status updated.");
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
        title="Customers"
        description="Manage customer information and transaction history."
      >
        <Button
          type="button"
          variant="primary"
          onClick={() => {
            setSelected(null);
            setOpen(true);
          }}
        >
          + Add Customer
        </Button>
      </PageHeader>

      {message && (
        <Alert
          type="success"
          dismissible
          onDismiss={() => setMessage("")}
          className="mt-4"
        >
          {message}
        </Alert>
      )}
      {error && (
        <Alert
          type="error"
          dismissible
          onDismiss={() => setError("")}
          className="mt-4"
        >
          {error}
        </Alert>
      )}

      <div className="mt-6 grid gap-3 rounded-xl bg-white p-4 shadow md:grid-cols-3">
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search name or phone"
          containerClassName="mb-0"
        />
        <Select
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value)}
          options={[
            { value: "Retail", label: "Retail" },
            { value: "Wholesale", label: "Wholesale" },
          ]}
          placeholder="All customer types"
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
        {loading && <LoadingState text="Loading customers..." />}
        {!loading && customers.length === 0 && (
          <EmptyState
            title="No customers found"
            description="Add your first customer."
          />
        )}
        {!loading && customers.length > 0 && (
          <table className="w-full min-w-[800px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr>
                <th className="px-6 py-4">Name</th>
                <th className="px-6 py-4">Phone</th>
                <th className="px-6 py-4">Type</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-700">
              {customers.map((customer) => (
                <tr key={customer.customerId}>
                  <td className="px-6 py-4">
                    <Link
                      to={`/customers/${customer.customerId}`}
                      className="font-medium text-blue-600 hover:underline"
                    >
                      {customer.customerName}
                    </Link>
                  </td>
                  <td className="px-6 py-4">{customer.phone}</td>
                  <td className="px-6 py-4">{customer.customerType}</td>
                  <td className="px-6 py-4">
                    <StatusBadge status={customer.status} />
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelected(customer);
                        setOpen(true);
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => toggle(customer)}
                    >
                      {customer.status === "Active" ? "Deactivate" : "Activate"}
                    </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {open && (
        <CustomerModal
          customer={selected}
          onClose={() => {
            setOpen(false);
            setSelected(null);
          }}
          onSave={save}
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
