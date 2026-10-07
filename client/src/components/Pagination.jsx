export default function Pagination({
  currentPage = 1,
  totalPages = 1,
  totalItems = 0,
  pageSize = 10,
  pageSizeOptions = [10, 25, 50],
  onPageChange,
  onPageSizeChange,
  className = "",
}) {
  if (totalPages <= 1) return null;

  const pages = [];
  const maxVisible = 5;
  let start = Math.max(1, Math.min(currentPage - Math.floor(maxVisible / 2), totalPages - maxVisible + 1));
  start = Math.max(1, start);
  const end = Math.min(start + maxVisible - 1, totalPages);

  for (let i = start; i <= end; i++) {
    pages.push(i);
  }

  return (
    <nav
      className={`flex flex-col items-center justify-between gap-4 px-4 py-4 sm:flex-row sm:py-3 ${className}`}
      aria-label="Pagination"
    >
      <div className="flex items-center gap-2 text-sm text-slate-600">
        <span>Rows per page:</span>
        {onPageSizeChange && (
          <select
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="rounded border border-slate-300 px-2 py-1 text-sm text-slate-800"
            aria-label="Rows per page"
          >
            {pageSizeOptions.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        )}
        <span className="hidden sm:inline">
          {totalItems > 0 && (
            <>
              ({(currentPage - 1) * pageSize + 1}-{Math.min(currentPage * pageSize, totalItems)} of {totalItems})
            </>
          )}
        </span>
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onPageChange?.(1)}
          disabled={currentPage === 1}
          className="rounded-lg border border-slate-300 px-3 py-1 text-sm text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          aria-label="First page"
        >
          ««
        </button>
        <button
          type="button"
          onClick={() => onPageChange?.(currentPage - 1)}
          disabled={currentPage === 1}
          className="rounded-lg border border-slate-300 px-3 py-1 text-sm text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          aria-label="Previous page"
        >
          ‹
        </button>

        {start > 1 && (
          <span className="px-2 text-sm text-slate-500">…</span>
        )}

        {pages.map((page) => (
          <button
            type="button"
            key={page}
            onClick={() => onPageChange?.(page)}
            className={`rounded-lg px-3 py-1 text-sm font-medium ${
              currentPage === page
                ? "bg-blue-600 text-white"
                : "border border-slate-300 text-slate-700 hover:bg-slate-50"
            }`}
            aria-label={`Page ${page}`}
            aria-current={currentPage === page ? "page" : undefined}
          >
            {page}
          </button>
        ))}

        {end < totalPages && (
          <span className="px-2 text-sm text-slate-500">…</span>
        )}

        <button
          type="button"
          onClick={() => onPageChange?.(currentPage + 1)}
          disabled={currentPage === totalPages}
          className="rounded-lg border border-slate-300 px-3 py-1 text-sm text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          aria-label="Next page"
        >
          ›
        </button>
        <button
          type="button"
          onClick={() => onPageChange?.(totalPages)}
          disabled={currentPage === totalPages}
          className="rounded-lg border border-slate-300 px-3 py-1 text-sm text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          aria-label="Last page"
        >
          ››
        </button>
      </div>
    </nav>
  );
}
