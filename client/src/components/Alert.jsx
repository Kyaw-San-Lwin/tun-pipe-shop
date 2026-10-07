function XIcon() {
  return <span aria-hidden="true" className="text-current">✕</span>;
}

const variantClasses = {
  success: "alert-success",
  error: "alert-error",
  warning: "alert-warning",
  info: "alert-info",
};

export default function Alert({ type = "info", children, className = "", dismissible = false, onDismiss }) {
  const classes = `alert ${variantClasses[type] || variantClasses.info} ${className}`;

  return (
    <div className={classes}>
      <div className="flex-1">{children}</div>
      {dismissible && (
        <button
          type="button"
          onClick={onDismiss}
          className="ml-2 rounded-lg p-1 text-slate-500 hover:bg-slate-200/50"
          aria-label="Dismiss"
        >
          <XIcon />
        </button>
      )}
    </div>
  );
}
