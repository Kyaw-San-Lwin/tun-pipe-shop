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

  return (
    <div className={`mb-4 ${containerClassName}`}>
      {label && (
        <label htmlFor={id} className="block text-sm font-medium text-slate-700">
          {label}
        </label>
      )}
      <select
        id={id}
        value={value}
        onChange={onChange}
        className={combinedClass}
        {...rest}
      >
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error && <p className="mt-1 text-sm text-red-600">{error}</p>}
      {helperText && !error && <p className="mt-1 text-sm text-slate-500">{helperText}</p>}
    </div>
  );
}
