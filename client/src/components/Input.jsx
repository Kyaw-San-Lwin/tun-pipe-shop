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

  return (
    <div className={`mb-4 ${containerClassName}`}>
      {label && (
        <label htmlFor={id} className="block text-sm font-medium text-slate-700">
          {label}
        </label>
      )}
      <input id={id} className={combinedInputClass} {...rest} />
      {error && <p className="mt-1 text-sm text-red-600">{error}</p>}
      {helperText && !error && <p className="mt-1 text-sm text-slate-500">{helperText}</p>}
    </div>
  );
}
