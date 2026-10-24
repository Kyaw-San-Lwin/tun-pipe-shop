function FileTextIcon({ className = "" }) {
  return <span aria-hidden="true" className={`inline-flex items-center justify-center text-current ${className}`}>📄</span>;
}

export default function EmptyState({
  title = "No data found",
  description,
  icon: Icon = FileTextIcon,
  className = "",
  children,
}) {
  return (
    <div className={`flex flex-col items-center justify-center py-12 text-center text-slate-500 ${className}`}>
      <Icon className="h-12 w-12 text-slate-300" />
      <h3 className="mt-4 text-lg font-medium text-slate-700">{title}</h3>
      {description && <p className="mt-2 text-sm text-slate-500">{description}</p>}
      {children}
    </div>
  );
}
