import { useId } from "react";

export default function Select({
  label,
  id,
  error,
  helperText,
  options,
  placeholder,
  value,
  onChange,
  className = "",
  containerClassName = "",
  ...rest
}) {
  const selectClass = "select";
  const errorClass = error ? "input-error" : "";
  const combinedClass = `${selectClass} ${errorClass} ${className}`;
  const generatedId = useId();
  const selectId = id || generatedId;
  const accessibleLabel = label || rest["aria-label"] || placeholder;
  const describedBy = [rest["aria-describedby"], error && `${selectId}-error`, !error && helperText && `${selectId}-help`]
    .filter(Boolean)
    .join(" ");
  const hasExplicitBottomMargin = containerClassName
    .split(/\s+/)
    .some((token) => token.split(":").at(-1).replace(/^!/, "").startsWith("mb-"));

  return (
    <div className={`${hasExplicitBottomMargin ? "" : "mb-4"} ${containerClassName}`.trim()}>
      {accessibleLabel && (
        <label htmlFor={selectId} className={label ? "block text-sm font-medium text-slate-700" : "sr-only"}>
          {accessibleLabel}
        </label>
      )}
      <select
        id={selectId}
        value={value}
        onChange={onChange}
        className={combinedClass}
        {...rest}
        aria-invalid={error ? "true" : rest["aria-invalid"]}
        aria-describedby={describedBy || undefined}
      >
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error && <p id={`${selectId}-error`} role="alert" className="mt-1 text-sm text-red-700">{error}</p>}
      {helperText && !error && <p id={`${selectId}-help`} className="mt-1 text-sm text-slate-600">{helperText}</p>}
    </div>
  );
}
