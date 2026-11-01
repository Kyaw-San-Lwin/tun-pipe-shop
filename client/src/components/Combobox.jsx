import { useEffect, useId, useRef, useState } from "react";
import Input from "./Input";

export default function Combobox({
  label,
  id,
  error,
  helperText,
  options = [],
  placeholder,
  value,
  onChange,
  onInputChange,
  inputValue,
  loading = false,
  errorMessage,
  emptyMessage,
  noOptionsMessage = "No options available",
  clearable = false,
  onClear,
  containerClassName = "",
  inputClassName = "",
  disabled = false,
  required = false,
  ...rest
}) {
  const generatedId = useId();
  const comboboxId = id || generatedId;
  const listboxId = `${comboboxId}-listbox`;
  const containerRef = useRef(null);
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  useEffect(() => {
    function handlePointerDown(event) {
      if (!containerRef.current?.contains(event.target)) {
        setIsOpen(false);
        setHighlightedIndex(-1);
      }
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
    };
  }, []);

  const displayValue = inputValue !== undefined
    ? inputValue
    : (value ? options.find((option) => String(option.value) === String(value))?.label || "" : "");
  const accessibleLabel = label || rest["aria-label"] || placeholder;
  const describedBy = [rest["aria-describedby"], error && `${comboboxId}-error`, !error && helperText && `${comboboxId}-help`]
    .filter(Boolean)
    .join(" ");

  function handleSelect(option) {
    onChange?.({ target: { value: option.value } });
    setIsOpen(false);
    setHighlightedIndex(-1);
  }

  function handleKeyDown(event) {
    if (disabled) return;
    if (!isOpen && (event.key === "ArrowDown" || event.key === "Enter")) {
      setIsOpen(true);
      setHighlightedIndex(options.length ? 0 : -1);
      event.preventDefault();
    } else if (isOpen && event.key === "ArrowDown") {
      event.preventDefault();
      setHighlightedIndex((index) => options.length ? (index + 1) % options.length : -1);
    } else if (isOpen && event.key === "ArrowUp") {
      event.preventDefault();
      setHighlightedIndex((index) => options.length ? (index <= 0 ? options.length - 1 : index - 1) : -1);
    } else if (isOpen && event.key === "Enter" && options[highlightedIndex]) {
      event.preventDefault();
      handleSelect(options[highlightedIndex]);
    } else if (event.key === "Escape") {
      setIsOpen(false);
      setHighlightedIndex(-1);
    }
  }

  const hasExplicitBottomMargin = containerClassName
    .split(/\s+/)
    .some((token) => token && token.split(":").at(-1).replace(/^!/, "").startsWith("mb-"));

  return (
    <div ref={containerRef} className={`${hasExplicitBottomMargin ? "" : "mb-4"} ${containerClassName}`.trim()}>
      {accessibleLabel && <label htmlFor={comboboxId} className={label ? "mb-1 block text-sm font-medium text-slate-700" : "sr-only"}>{accessibleLabel}</label>}
      <div className="relative">
        <Input
          id={comboboxId}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-activedescendant={highlightedIndex >= 0 ? `${listboxId}-option-${highlightedIndex}` : undefined}
          aria-invalid={error ? "true" : rest["aria-invalid"]}
          aria-describedby={describedBy || undefined}
          value={displayValue}
          onChange={(event) => {
            onInputChange?.(event.target.value);
            setIsOpen(true);
            setHighlightedIndex(-1);
          }}
          onFocus={() => {
            if (!disabled) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          disabled={disabled}
          required={required}
          containerClassName="mb-0"
          className={clearable ? `${inputClassName} pr-9` : inputClassName}
          {...rest}
        />
        {clearable && displayValue && !disabled && (
          <button
            type="button"
            aria-label={`Clear ${accessibleLabel || "selection"}`}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onClear?.();
              onInputChange?.("");
              setIsOpen(true);
              setHighlightedIndex(-1);
            }}
          >
            <span aria-hidden="true">×</span>
          </button>
        )}
        {isOpen && (
          <div id={listboxId} role="listbox" className="absolute left-0 right-0 z-[1000] mt-1 max-h-60 w-full overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg">
            {loading ? (
              <div role="status" className="px-3 py-2 text-sm text-slate-500">Searching products…</div>
            ) : errorMessage ? (
              <div role="alert" className="px-3 py-2 text-sm text-red-700">{errorMessage}</div>
            ) : options.length === 0 ? (
              <div className="px-3 py-2 text-sm text-slate-500">{emptyMessage || noOptionsMessage}</div>
            ) : options.map((option, index) => (
              <div
                id={`${listboxId}-option-${index}`}
                key={option.value}
                role="option"
                aria-selected={String(option.value) === String(value)}
                className={`cursor-pointer px-3 py-2 text-sm ${highlightedIndex === index ? "bg-slate-100" : "hover:bg-slate-100"}`}
                onMouseDown={(event) => {
                  event.preventDefault();
                  handleSelect(option);
                }}
                onMouseEnter={() => setHighlightedIndex(index)}
              >{option.label}</div>
            ))}
          </div>
        )}
      </div>
      {error && <p id={`${comboboxId}-error`} role="alert" className="mt-1 text-sm text-red-700">{error}</p>}
      {helperText && !error && <p id={`${comboboxId}-help`} className="mt-1 text-sm text-slate-600">{helperText}</p>}
    </div>
  );
}
