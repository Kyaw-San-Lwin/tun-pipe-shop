export const staffRestrictedPaths = new Set([
  "/users",
  "/forecasting",
  "/goods-receiving",
  "/external-procurements",
  "/reports",
]);

export function filterNavigationByRole(groups, role) {
  return groups
    .filter((group) => {
      if (group.items.length === 0) return false;
      return group.items.some((item) => {
        if (role !== "Owner" && staffRestrictedPaths.has(item.path)) return false;
        return true;
      });
    })
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (role !== "Owner" && staffRestrictedPaths.has(item.path)) return false;
        return true;
      }),
    }));
}
