import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiRequest } from "../api/client";
import { Button, Input, Alert } from "../components";

export default function LoginPage() {
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);
    try {
      const { token, user } = await apiRequest("/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
      localStorage.setItem("authToken", token);
      localStorage.setItem("authUser", JSON.stringify(user));
      navigate("/");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-xl bg-white p-8 shadow"
      >
        <h1 className="text-2xl font-bold text-slate-800">Tun Pipe Shop</h1>
        <p className="mt-1 text-slate-500">Retail &amp; Wholesale Management System</p>

        {error && (
          <div className="mt-4">
            <Alert type="error" dismissible onDismiss={() => setError("")}>
              {error}
            </Alert>
          </div>
        )}

        <Input
          id="username"
          label="Username"
          type="text"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          placeholder="Enter username"
          required
          autoComplete="username"
          containerClassName="mt-6"
        />

        <label htmlFor="password" className="mt-4 block text-sm font-medium text-slate-700">Password</label>
        <div className="relative mt-1">
          <input
            id="password"
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="input"
            placeholder="Enter password"
            required
            autoComplete="current-password"
          />
            <button
              type="button"
              onClick={() => setShowPassword((current) => !current)}
              className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-slate-500 hover:text-slate-800"
              aria-label={showPassword ? "Hide password" : "Show password"}
              title={showPassword ? "Hide password" : "Show password"}
            >
              <span aria-hidden="true" className="text-xl">
                {showPassword ? "🙈" : "👁"}
              </span>
            </button>
        </div>

        <Button
          type="submit"
          variant="primary"
          disabled={isSubmitting}
          className="mt-6 w-full"
        >
          {isSubmitting ? "Signing in..." : "Login"}
        </Button>
      </form>
    </main>
  );
}
