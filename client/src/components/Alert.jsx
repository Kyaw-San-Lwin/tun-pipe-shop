import { useEffect, useRef, useState } from "react";

const icons = {
  success: <path d="m5 12 4 4L19 6" />,
  error: <path d="M12 8v4m0 4h.01M10.3 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.7 3.86a2 2 0 0 0-3.4 0Z" />,
  warning: <path d="M12 9v4m0 4h.01M10.3 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.7 3.86a2 2 0 0 0-3.4 0Z" />,
  info: <><circle cx="12" cy="12" r="10" /><path d="M12 16v-4m0-4h.01" /></>,
};

const variantClasses = {
  success: "alert-success",
  error: "alert-error",
  warning: "alert-warning",
  info: "alert-info",
};

function FeedbackIcon({ type }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 h-5 w-5 shrink-0">
      {icons[type] || icons.info}
    </svg>
  );
}

export default function Alert({ type = "info", children, className = "", dismissible = false, onDismiss }) {
  const [closing, setClosing] = useState(false);
  const dismissalTimer = useRef(null);
  const safeType = variantClasses[type] ? type : "info";
  const role = safeType === "error" ? "alert" : "status";
  const classes = `alert ${variantClasses[safeType]} ${closing ? "alert-closing" : ""} ${className}`;

  useEffect(() => () => clearTimeout(dismissalTimer.current), []);

  function dismiss() {
    if (!onDismiss || closing) return;
    setClosing(true);
    dismissalTimer.current = setTimeout(onDismiss, 140);
  }

  return (
    <div className={classes} role={role} aria-live={safeType === "error" ? "assertive" : "polite"} aria-atomic="true">
      <FeedbackIcon type={safeType} />
      <div className="min-w-0 flex-1">{children}</div>
      {dismissible && (
        <button
          type="button"
          onClick={dismiss}
          disabled={closing}
          className="-mr-1 -mt-1 rounded-md p-1.5 text-current/70 transition hover:bg-black/5 hover:text-current focus-visible:outline-2 focus-visible:outline-offset-2"
          aria-label="Dismiss message"
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-4 w-4"><path d="m5 5 10 10M15 5 5 15" /></svg>
        </button>
      )}
    </div>
  );
}