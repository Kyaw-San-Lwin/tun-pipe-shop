import LoadingState from "./LoadingState";
import EmptyState from "./EmptyState";
import Pagination from "./Pagination";

export default function Table({
  columns,
  data,
  rowKey = "id",
  loading = false,
  emptyMessage = "No records found",
  striped = true,
  className = "",
  pagination = {},
}) {
  const getKey = typeof rowKey === "function" ? rowKey : (row) => row[rowKey];
  const {
    currentPage = 1,
    totalPages = 1,
    totalItems = 0,
    pageSize = 10,
    pageSizeOptions = [10, 25, 50],
    onPageChange,
    onPageSizeChange,
  } = pagination || {};
  const showPagination = totalPages > 1;

  if (loading) {
    return (
      <div className={`rounded-xl bg-white shadow ${className}`}>
        <LoadingState />
      </div>
    );
  }

  if (!data || data.length === 0) {
    return (
      <div className={`rounded-xl bg-white shadow ${className}`}>
        <EmptyState title={emptyMessage} />
      </div>
    );
  }

  return (
    <div className={`rounded-xl bg-white shadow ${className}`}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px] text-left">
          <thead className="bg-slate-50 text-sm text-slate-600">
            <tr>
              {columns.map((column) => (
                <th key={column.key || column.header} className="px-6 py-4">
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={`divide-y divide-slate-200 text-slate-700 ${striped ? "" : "divide-0"}`}>
            {data.map((row) => (
              <tr key={getKey(row)}>
                {columns.map((column) => (
                  <td key={column.key || column.header} className="px-6 py-4">
                    {column.render ? column.render(row[column.key], row) : row[column.key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {showPagination && (
        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={totalItems}
          pageSize={pageSize}
          pageSizeOptions={pageSizeOptions}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
        />
      )}
    </div>
  );
}
