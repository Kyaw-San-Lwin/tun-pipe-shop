const statusConfig = {
  status: {
    Active: { class: "badge-green", text: "Active" },
    Inactive: { class: "badge-red", text: "Inactive" },
    Draft: { class: "badge-amber", text: "Draft" },
    Completed: { class: "badge-green", text: "Completed" },
    Cancelled: { class: "badge-slate", text: "Cancelled" },
    Received: { class: "badge-amber", text: "Received" },
    Allocated: { class: "badge-green", text: "Allocated" },
    Pending: { class: "badge-blue", text: "Pending" },
    Requested: { class: "badge-amber", text: "Requested" },
    Approved: { class: "badge-blue", text: "Approved" },
    Fulfilled: { class: "badge-green", text: "Fulfilled" },
     "Partially Fulfilled": { class: "badge-cyan", text: "Partially Fulfilled" },
    Rejected: { class: "badge-red", text: "Rejected" },
    "In Transit": { class: "badge-amber", text: "In Transit" },
    Delivered: { class: "badge-green", text: "Delivered" },
    Issued: { class: "badge-amber", text: "Issued" },
    Returned: { class: "badge-green", text: "Returned" },
    Open: { class: "badge-amber", text: "Open" },
    Closed: { class: "badge-slate", text: "Closed" },
    "Partially Returned": { class: "badge-cyan", text: "Partially Returned" },
     "Failed": { class: "badge-red", text: "Failed" },
     "Insufficient Data": { class: "badge-amber", text: "Insufficient Data" },
   },
   availability: {
    Available: { class: "badge-green", text: "In Stock" },
    "Low Stock": { class: "badge-amber", text: "Low Stock" },
    "Out of Stock": { class: "badge-red", text: "Out of Stock" },
    "Total Stock OK": { class: "badge-green", text: "Total Stock OK" },
    "Low Total Stock": { class: "badge-amber", text: "Low Total Stock" },
    "Main Shop OK": { class: "badge-green", text: "Main Shop OK" },
    "Replenish Main Shop": { class: "badge-cyan", text: "Replenish Main Shop" },
    "Main Shop Low": { class: "badge-amber", text: "Main Shop Low" },
    "Main Shop Out": { class: "badge-red", text: "Main Shop Out" },
    "Main Shop Low No Warehouse Stock": { class: "badge-red", text: "Main Shop Low / No Warehouse Stock" },
    "Low Total Stock + Replenish Main Shop": { class: "badge-red", text: "Low Total + Replenish" },
    "Low Total Stock + Main Shop Low": { class: "badge-red", text: "Low Total + Main Shop Low" },
    "Normal": { class: "badge-green", text: "Normal" },
  },
  payment: {
    Paid: { class: "badge-green", text: "Paid" },
    "Partially Paid": { class: "badge-cyan", text: "Partially Paid" },
    Outstanding: { class: "badge-red", text: "Outstanding" },
    Pending: { class: "badge-blue", text: "Pending" },
    Completed: { class: "badge-green", text: "Completed" },
    Failed: { class: "badge-red", text: "Failed" },
    Cancelled: { class: "badge-slate", text: "Cancelled" },
  },
   delivery: {
     Pending: { class: "badge-blue", text: "Pending" },
     "In Transit": { class: "badge-amber", text: "In Transit" },
     "In Progress": { class: "badge-cyan", text: "In Progress" },
     Completed: { class: "badge-green", text: "Completed" },
     Delivered: { class: "badge-green", text: "Delivered" },
     "Partially Delivered": { class: "badge-cyan", text: "Partially Delivered" },
     "Legacy deliveries unallocated": { class: "badge-amber", text: "Legacy quantity unallocated" },
     "Not Assigned": { class: "badge-slate", text: "Not Assigned" },
     Failed: { class: "badge-red", text: "Failed" },
   },
   order: {
     Draft: { class: "badge-amber", text: "Draft" },
     Confirmed: { class: "badge-blue", text: "Confirmed" },
     "In Progress": { class: "badge-cyan", text: "In Progress" },
     Completed: { class: "badge-green", text: "Completed" },
     Cancelled: { class: "badge-slate", text: "Cancelled" },
   },
material: {
      Pending: { class: "badge-blue", text: "Pending" },
      Issued: { class: "badge-amber", text: "Issued" },
      Open: { class: "badge-amber", text: "Open" },
      "Partially Returned": { class: "badge-cyan", text: "Partially Returned" },
      Returned: { class: "badge-green", text: "Returned" },
      Closed: { class: "badge-slate", text: "Closed" },
    },
    fulfilment: {
      Pending: { class: "badge-blue", text: "Pending" },
      "Partially Fulfilled": { class: "badge-cyan", text: "Partially Fulfilled" },
      Fulfilled: { class: "badge-green", text: "Fulfilled" },
    },
  };

export default function StatusBadge({ status, type = "status", className = "" }) {
  const typeMap = statusConfig[type] || statusConfig.status;
  const config = typeMap[status] || { class: "badge-slate", text: status };
  const classes = `badge ${config.class} ${className}`;

  return <span className={classes}>{config.text}</span>;
}
