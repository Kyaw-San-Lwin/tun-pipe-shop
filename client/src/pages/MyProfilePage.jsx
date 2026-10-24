import { useEffect, useState } from "react";
import { apiRequest } from "../api/client";
import { Alert, Button, Input, LoadingState, PageHeader, StatusBadge } from "../components";

function PasswordField({ label, name, value, onChange, autoComplete, minLength, required = true }) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <Input
        label={label}
        name={name}
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        minLength={minLength}
        value={value}
        onChange={onChange}
        required={required}
        className="pr-20"
        containerClassName="mb-0"
      />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`}
        className="absolute right-2 top-8 rounded-md px-2 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        {visible ? "Hide" : "Show"}
      </button>
    </div>
  );
}

export default function MyProfilePage() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState({ username: "", currentPassword: "" });
  const [password, setPassword] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    apiRequest("/auth/profile")
      .then(({ user: currentUser }) => {
        if (!active) return;
        setUser(currentUser);
        setProfile((current) => ({ ...current, username: currentUser.username }));
      })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function saveProfile(event) {
    event.preventDefault();
    setSavingProfile(true);
    setError("");
    setMessage("");
    try {
      const { user: updatedUser } = await apiRequest("/auth/profile", {
        method: "PUT",
        body: JSON.stringify(profile),
      });
      setUser(updatedUser);
      setProfile({ username: updatedUser.username, currentPassword: "" });
      localStorage.setItem("authUser", JSON.stringify(updatedUser));
      window.dispatchEvent(new CustomEvent("auth:user-updated", { detail: updatedUser }));
      setMessage("Your profile was updated.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSavingProfile(false);
    }
  }

  async function savePassword(event) {
    event.preventDefault();
    setSavingPassword(true);
    setError("");
    setMessage("");
    try {
      await apiRequest("/auth/change-password", {
        method: "POST",
        body: JSON.stringify(password),
      });
      setPassword({ currentPassword: "", newPassword: "", confirmPassword: "" });
      setMessage("Your password was changed.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSavingPassword(false);
    }
  }

  if (loading) return <LoadingState text="Loading your profile..." />;

  return (
    <section className="mx-auto w-full max-w-4xl min-w-0">
      <PageHeader title="My Profile" description="Update your sign-in details." />
      {error && <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">{error}</Alert>}
      {message && <Alert type="success" dismissible onDismiss={() => setMessage("")} className="mt-4">{message}</Alert>}

      <div className="mt-6 flex flex-wrap items-center gap-3 rounded-xl bg-white p-5 shadow-sm">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-100 text-lg font-semibold text-blue-700">
          {user?.username?.charAt(0).toUpperCase() || "U"}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-slate-800">{user?.username}</p>
          <p className="text-sm text-slate-500">Your account role and status are managed by an owner.</p>
        </div>
        <StatusBadge status={user?.role || "Staff"} />
        <StatusBadge status={user?.status || "Active"} />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <form onSubmit={saveProfile} className="min-w-0 space-y-4 rounded-xl bg-white p-5 shadow-sm">
          <div>
            <h2 className="text-lg font-semibold text-slate-800">Sign-in name</h2>
            <p className="mt-1 text-sm text-slate-500">Confirm your current password to change your username.</p>
          </div>
          <Input
            label="Username"
            name="profile-username"
            autoComplete="username"
            maxLength={100}
            value={profile.username}
            onChange={(event) => setProfile((current) => ({ ...current, username: event.target.value }))}
            required
            containerClassName="mb-0"
          />
          <PasswordField
            label="Current password"
            name="profile-current-password"
            autoComplete="current-password"
            value={profile.currentPassword}
            onChange={(event) => setProfile((current) => ({ ...current, currentPassword: event.target.value }))}
          />
          <div className="pt-2">
            <Button type="submit" loading={savingProfile} disabled={savingPassword}>
              {savingProfile ? "Saving..." : "Save profile"}
            </Button>
          </div>
        </form>

        <form onSubmit={savePassword} className="min-w-0 space-y-4 rounded-xl bg-white p-5 shadow-sm">
          <div>
            <h2 className="text-lg font-semibold text-slate-800">Change password</h2>
            <p className="mt-1 text-sm text-slate-500">Use at least 8 characters for your new password.</p>
          </div>
          <PasswordField
            label="Current password"
            name="password-current"
            autoComplete="current-password"
            value={password.currentPassword}
            onChange={(event) => setPassword((current) => ({ ...current, currentPassword: event.target.value }))}
          />
          <PasswordField
            label="New password"
            name="password-new"
            autoComplete="new-password"
            minLength={8}
            value={password.newPassword}
            onChange={(event) => setPassword((current) => ({ ...current, newPassword: event.target.value }))}
          />
          <PasswordField
            label="Confirm new password"
            name="password-confirm"
            autoComplete="new-password"
            minLength={8}
            value={password.confirmPassword}
            onChange={(event) => setPassword((current) => ({ ...current, confirmPassword: event.target.value }))}
          />
          <div className="pt-2">
            <Button type="submit" variant="secondary" loading={savingPassword} disabled={savingProfile}>
              {savingPassword ? "Updating..." : "Change password"}
            </Button>
          </div>
        </form>
      </div>
    </section>
  );
}
