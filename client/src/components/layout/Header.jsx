import Breadcrumbs from "./Breadcrumbs";

export default function Header({ user, onToggleSidebar, sidebarCollapsed, pageTitle, pageDescription }) {
  const displayName = user?.username || "User";
  const displayRole = user?.role || "Staff";

  return (
    <header className="flex h-16 min-w-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-3 sm:gap-4">
        <button
          type="button"
          onClick={onToggleSidebar}
          className="rounded-lg p-1 text-slate-600 hover:bg-slate-100 hover:text-slate-800 lg:hidden"
          aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <span aria-hidden="true" className="text-xl">≡</span>
        </button>
        <div className="min-w-0">
          <Breadcrumbs />
          {pageTitle && (
            <h1 className="mt-1 text-xl font-bold text-slate-800">{pageTitle}</h1>
          )}
        </div>
      </div>

      <div className="flex items-center gap-3">
        {pageDescription && (
          <span className="hidden sm:block text-sm text-slate-500">{pageDescription}</span>
        )}
        <div className="flex shrink-0 items-center gap-2 border-l border-slate-200 pl-3 sm:pl-4">
          <div className="max-w-32 text-right sm:max-w-48">
            <p className="truncate text-sm font-medium text-slate-700">{displayName}</p>
            <p className="text-xs text-slate-500">{displayRole}</p>
          </div>
          <span
            className={`
              flex h-8 w-8 items-center justify-center rounded-full text-sm font-medium
              ${displayRole === "Owner" ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-700"}
            `}
            aria-label={`Role: ${displayRole}`}
          >
            {displayName.charAt(0).toUpperCase()}
          </span>
        </div>
      </div>
    </header>
  );
}
