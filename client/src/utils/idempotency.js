function storageKey(scope) {
  return `tun-pipe-shop.${scope}-idempotency`;
}

export function checkoutIdempotencyKey(ref, payload, scope = "checkout") {
  const keyName = storageKey(scope);
  const fingerprint = JSON.stringify(payload);
  let saved = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(keyName) || "null");
  } catch {
    // Storage may be disabled; a page-local key is still sufficient.
  }
  if (ref.current?.fingerprint === fingerprint) return ref.current.key;
  if (saved?.fingerprint === fingerprint && typeof saved.key === "string") {
    ref.current = saved;
    return saved.key;
  }
  ref.current = { fingerprint, key: crypto.randomUUID() };
  try {
    sessionStorage.setItem(keyName, JSON.stringify(ref.current));
  } catch {
    // The in-memory key still protects retries for the current page session.
  }
  return ref.current.key;
}

export function clearCheckoutIdempotencyKey(ref, scope = "checkout") {
  const keyName = storageKey(scope);
  const key = ref.current?.key;
  ref.current = null;
  try {
    const saved = JSON.parse(sessionStorage.getItem(keyName) || "null");
    if (!key || saved?.key === key) sessionStorage.removeItem(keyName);
  } catch {
    // Storage may be unavailable; clearing the in-memory key is sufficient.
  }
}
