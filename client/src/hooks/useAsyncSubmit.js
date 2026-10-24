import { useRef, useState } from "react";

export default function useAsyncSubmit() {
  const pendingRef = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function run(action) {
    if (pendingRef.current) return false;
    pendingRef.current = true;
    setPending(true);
    setError("");
    try {
      await action();
      return true;
    } catch (submitError) {
      setError(submitError?.message || "Could not save your changes. Please try again.");
      return false;
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  return { pending, error, run };
}
