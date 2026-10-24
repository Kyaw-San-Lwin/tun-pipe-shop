import { useEffect, useRef, useId } from "react";

function XIcon() {
  return <span aria-hidden="true" className="text-current">✕</span>;
}

export default function Modal({ isOpen, onClose, title, children, size = "lg", actions, className = "", closeDisabled = false }) {
  const sizeClasses = {
    sm: "max-w-sm",
    md: "max-w-md",
    lg: "max-w-lg",
    xl: "max-w-xl",
    "2xl": "max-w-2xl",
    "3xl": "max-w-3xl",
    "4xl": "max-w-4xl",
  };

  const contentRef = useRef(null);
  const titleId = useId();
  const previouslyFocusedRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;

    previouslyFocusedRef.current = document.activeElement;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const timer = setTimeout(() => {
      contentRef.current?.focus();
    }, 50);

    return () => {
      clearTimeout(timer);
      document.body.style.overflow = originalOverflow;
      previouslyFocusedRef.current?.focus?.();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    function handleEscape(event) {
      if (event.key === "Escape" && !closeDisabled) {
        onClose();
        return;
      }

      if (event.key === "Tab") {
        const focusable = contentRef.current?.querySelectorAll(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (!focusable?.length) {
          event.preventDefault();
          contentRef.current?.focus();
          return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && (document.activeElement === first || !contentRef.current?.contains(document.activeElement))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !contentRef.current?.contains(document.activeElement))) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [isOpen, onClose, closeDisabled]);

  function handleOverlayClick(event) {
    if (event.target === event.currentTarget && !closeDisabled) {
      onClose();
    }
  }

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-2 sm:p-4"
      onClick={handleOverlayClick}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div
        ref={contentRef}
        tabIndex={-1}
        className={`flex w-full flex-col rounded-xl bg-white shadow-xl ${sizeClasses[size]} max-h-[90dvh] outline-none ${className}`}
      >
        <div className="flex flex-shrink-0 items-center justify-between p-4 sm:p-6">
          <h3 id={titleId} className="text-lg font-bold text-slate-800 sm:text-xl">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            disabled={closeDisabled}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close"
          >
            <XIcon />
          </button>
        </div>
        <div className="overflow-y-auto px-4 py-4 sm:px-6 sm:py-4 flex-1 min-h-0">
          {children}
        </div>
        {actions && (
          <div className="flex flex-shrink-0 justify-end gap-2 px-4 pb-4 pt-2 sm:gap-3 sm:px-6 sm:pb-6 sm:pt-2">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}
