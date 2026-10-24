import { useId } from "react";

export default function Input({
  label,
  id,
  error,
  helperText,
  className = "",
  containerClassName = "",
  ...rest
}) {
  const inputClass = "input";
  const errorClass = error ? "input-error" : "";
  const combinedInputClass = `${inputClass} ${errorClass} ${className}`;
  const generatedId = useId();
  const inputId = id || generatedId;
  const accessibleLabel = label || rest["aria-label"] || rest.placeholder || rest.name;
  const describedBy = [rest["aria-describedby"], error && `${inputId}-error`, !error && helperText && `${inputId}-help`]
    .filter(Boolean)
    .join(" ");
  const hasExplicitBottomMargin = containerClassName
    .split(/\s+/)
    .some((token) => token.split(":").at(-1).replace(/^!/, "").startsWith("mb-"));

  return (
    <div className={`${hasExplicitBottomMargin ? "" : "mb-4"} ${containerClassName}`.trim()}>
      {accessibleLabel && (
        <label htmlFor={inputId} className={label ? "block text-sm font-medium text-slate-700" : "sr-only"}>
          {accessibleLabel}
        </label>
      )}
      <input id={inputId} className={combinedInputClass} {...rest} aria-invalid={error ? "true" : rest["aria-invalid"]} aria-describedby={describedBy || undefined} />
      {error && <p id={`${inputId}-error`} role="alert" className="mt-1 text-sm text-red-700">{error}</p>}
      {helperText && !error && <p id={`${inputId}-help`} className="mt-1 text-sm text-slate-600">{helperText}</p>}
    </div>
  );
}
