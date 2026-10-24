const iconChars = {
  dashboard: "📊",
  products: "📦",
  categories: "📁",
  warehouses: "🏭",
  inventory: "📋",
  search: "🔍",
  customers: "👥",
  suppliers: "🚚",
  sales: "💰",
  payments: "💳",
  returns: "🔄",
  deliveries: "📦",
  materialIssues: "📄",
  procurement: "🛒",
  goodsReceiving: "📥",
  forecasting: "🔮",
  reports: "📊",
  users: "👤",
  logout: "🡄",
  chevronLeft: "◀",
};

function getIconChar(name) {
  return iconChars[name] || "";
}

export function TextIcon({ char, className = "", label, ...props }) {
  const resolvedChar = typeof char === "string" && /^[a-z]/.test(char) ? getIconChar(char) : char;
  return (
    <span
      className={`inline-flex items-center justify-center text-center text-sm ${className}`}
      aria-label={label}
      {...props}
    >
      {resolvedChar}
    </span>
  );
}

export function DashboardIcon(props) {
  return <TextIcon char={iconChars.dashboard} {...props} />;
}
export function ProductsIcon(props) {
  return <TextIcon char={iconChars.products} {...props} />;
}
export function CategoriesIcon(props) {
  return <TextIcon char={iconChars.categories} {...props} />;
}
export function WarehousesIcon(props) {
  return <TextIcon char={iconChars.warehouses} {...props} />;
}
export function InventoryIcon(props) {
  return <TextIcon char={iconChars.inventory} {...props} />;
}
export function SearchIcon(props) {
  return <TextIcon char={iconChars.search} {...props} />;
}
export function CustomersIcon(props) {
  return <TextIcon char={iconChars.customers} {...props} />;
}
export function SuppliersIcon(props) {
  return <TextIcon char={iconChars.suppliers} {...props} />;
}
export function SalesIcon(props) {
  return <TextIcon char={iconChars.sales} {...props} />;
}
export function PaymentsIcon(props) {
  return <TextIcon char={iconChars.payments} {...props} />;
}
export function ReturnsIcon(props) {
  return <TextIcon char={iconChars.returns} {...props} />;
}
export function DeliveriesIcon(props) {
  return <TextIcon char={iconChars.deliveries} {...props} />;
}
export function MaterialIssuesIcon(props) {
  return <TextIcon char={iconChars.materialIssues} {...props} />;
}
export function ProcurementIcon(props) {
  return <TextIcon char={iconChars.procurement} {...props} />;
}
export function GoodsReceivingIcon(props) {
  return <TextIcon char={iconChars.goodsReceiving} {...props} />;
}
export function ForecastingIcon(props) {
  return <TextIcon char={iconChars.forecasting} {...props} />;
}
export function ReportsIcon(props) {
  return <TextIcon char={iconChars.reports} {...props} />;
}
export function UsersIcon(props) {
  return <TextIcon char={iconChars.users} {...props} />;
}
export function ProfileIcon(props) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" {...props}>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20c.7-3.5 3.2-5.5 7-5.5s6.3 2 7 5.5" strokeLinecap="round" />
    </svg>
  );
}
export function LogoutIcon(props) {
  return <TextIcon char={iconChars.logout} {...props} />;
}
export function ChevronLeftIcon(props) {
  return <TextIcon char={iconChars.chevronLeft} {...props} />;
}
