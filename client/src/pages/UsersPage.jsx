import { useEffect, useState } from "react";
import { apiRequest } from "../api/client";
import { Button, Modal, StatusBadge, Alert, LoadingState, EmptyState, ConfirmationDialog, Input, Select, PageHeader } from "../components";
import useAsyncSubmit from "../hooks/useAsyncSubmit";

const blankUser = { username: "", password: "", role: "Staff", status: "Active" };

function UserModal({ user, onClose, onSave }) {
  const [form, setForm] = useState(user ? { ...user, password: "" } : blankUser);
  const { pending, error, run } = useAsyncSubmit();

  function submit(event) {
    event.preventDefault();
    run(() => onSave(form));
  }

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      closeDisabled={pending}
      title={user ? "Edit User" : "Create User"}
      size="md"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" form="user-form" loading={pending}>{pending ? "Saving..." : "Save"}</Button>
        </>
      }
    >
      <form id="user-form" onSubmit={submit} className="space-y-4">
        {error && <Alert type="error">{error}</Alert>}
        <Input
          label="Username"
          value={form.username}
          onChange={(event) => setForm({ ...form, username: event.target.value })}
          required
          containerClassName="mb-0"
        />
        {!user && (
          <Input
            label="Password"
            type="password"
            value={form.password}
            onChange={(event) => setForm({ ...form, password: event.target.value })}
            minLength="8"
            required
            containerClassName="mb-0"
          />
        )}
        <Select
          label="Role"
          value={form.role}
          onChange={(event) => setForm({ ...form, role: event.target.value })}
          options={[{ value: "Owner", label: "Owner" }, { value: "Staff", label: "Staff" }]}
          containerClassName="mb-0"
        />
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

export default function UsersPage() {
  const [users, setUsers] = useState([]);
  const [selected, setSelected] = useState(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmConfig, setConfirmConfig] = useState({ title: "", message: "", destructive: false, onConfirm: null });

  async function load() {
    setLoading(true);
    setError("");
    try {
      const data = await apiRequest("/users");
      setUsers(data.users);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    apiRequest("/users")
      .then((data) => { if (active) setUsers(data.users); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function save(form) {
    const body = selected ? { username: form.username, role: form.role, status: form.status } : form;
    await apiRequest(selected ? `/users/${selected.userId}` : "/users", { method: selected ? "PUT" : "POST", body: JSON.stringify(body) });
    setMessage(`User ${selected ? "updated" : "created"}.`);
    setOpen(false);
    setSelected(null);
    await load();
  }

  async function toggle(user) {
    const status = user.status === "Active" ? "Inactive" : "Active";
    setConfirmConfig({
      title: `${status === "Inactive" ? "Deactivate" : "Activate"} ${user.username}?`,
      destructive: status === "Inactive",
      onConfirm: async () => {
        try {
          await apiRequest(`/users/${user.userId}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
          setMessage("User status updated.");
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
        title="Users"
        description="Owner-only user account management."
      >
        <Button type="button" variant="primary" onClick={() => { setSelected(null); setOpen(true); }}>
          + Create User
        </Button>
      </PageHeader>

      {message && <Alert type="success" dismissible onDismiss={() => setMessage("")} className="mt-4">{message}</Alert>}
      {error && <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">{error}</Alert>}

      <div className="mt-6 overflow-x-auto rounded-xl bg-white shadow">
        {loading && <LoadingState text="Loading users..." />}
        {!loading && users.length === 0 && <EmptyState title="No users found" description="No user accounts have been created yet." />}
        {!loading && users.length > 0 && (
          <table className="w-full min-w-[700px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr><th className="px-6 py-4">Username</th><th className="px-6 py-4">Role</th><th className="px-6 py-4">Status</th><th className="px-6 py-4">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {users.map((user) => (
                <tr key={user.userId}>
                  <td className="px-6 py-4 font-medium">{user.username}</td>
                  <td className="px-6 py-4">{user.role}</td>
                  <td className="px-6 py-4"><StatusBadge status={user.status} /></td>
                  <td className="px-6 py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button variant="outline" size="sm" onClick={() => { setSelected(user); setOpen(true); }}>Edit</Button>
                      <Button variant="destructive" size="sm" onClick={() => toggle(user)}>{user.status === "Active" ? "Deactivate" : "Activate"}</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {open && <UserModal user={selected} onClose={() => { setOpen(false); setSelected(null); }} onSave={save} />}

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
