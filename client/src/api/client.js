const configuredApiUrl = import.meta.env.VITE_API_URL || "/api";
const API_URL = configuredApiUrl.replace(/\/$/, "");

export async function apiRequest(path, options = {}) {
  const token = localStorage.getItem("authToken");
  const headers = new Headers(options.headers);

  if (options.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  });

  if (response.status === 204) {
    return null;
  }

  const contentType = response.headers.get("Content-Type") || "";
  let data;
  if (contentType.includes("application/json")) {
    try {
      data = await response.json();
    } catch {
      throw new Error("Server returned an invalid JSON response.");
    }
  } else if (response.ok) {
    throw new Error("Server returned an unexpected response.");
  } else {
    data = {};
  }

  if (!response.ok) {
    // Only 401 means this session is no longer authenticated. A 403 may be a
    // valid signed-in user's permission denial and must not discard their token.
    if (response.status === 401 && path !== "/auth/login") {
      localStorage.removeItem("authToken");
      localStorage.removeItem("authUser");
      window.dispatchEvent(new CustomEvent("auth:expired"));
    }
    throw new Error(data.message || `Request failed with status ${response.status}.`);
  }

  return data;
}
