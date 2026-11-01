export const staffRestrictedPaths = new Set([
  "/users",
  "/forecasting",
  "/goods-receiving",
  "/external-procurements",
  "/reports",
]);

const materialIssueAllowedRoles = new Set(["Owner", "Staff"]);

function canViewNavigationItem(item, role) {
  if (item.path === "/material-issues" && !materialIssueAllowedRoles.has(role)) return false;
  if (role !== "Owner" && staffRestrictedPaths.has(item.path)) return false;
  return true;
}

export function filterNavigationByRole(groups, role) {
  return groups
    .filter((group) => {
      if (group.items.length === 0) return false;
      return group.items.some((item) => canViewNavigationItem(item, role));
    })
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => canViewNavigationItem(item, role)),
    }));
}
