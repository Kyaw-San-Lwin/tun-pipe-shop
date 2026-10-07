export const AGG_JOIN =
  "LEFT JOIN (" +
  "  SELECT productId, productUnitId, SUM(quantity) AS totalQuantity, MAX(reorderLevel) AS maxReorderLevel" +
  "  FROM inventory GROUP BY productId, productUnitId" +
  ") agg ON agg.productId = i.productId AND agg.productUnitId = i.productUnitId";

export const AGG_STOCK_STATUS =
  "CASE" +
  "  WHEN COALESCE(agg.totalQuantity, i.quantity) = 0 THEN 'Out of Stock'" +
  "  WHEN COALESCE(agg.totalQuantity, i.quantity) <= COALESCE(agg.maxReorderLevel, i.reorderLevel) THEN 'Low Stock'" +
  "  ELSE 'Available'" +
  "END AS stockStatus";

export const AGG_TOTAL_MATCHES = () =>
  "CASE WHEN COALESCE(agg.totalQuantity, i.quantity) = 0 THEN 'Out of Stock'" +
  " WHEN COALESCE(agg.totalQuantity, i.quantity) <= COALESCE(agg.maxReorderLevel, i.reorderLevel) THEN 'Low Stock'" +
  " ELSE 'Available' END = ?";

export const MAIN_SHOP_JOIN =
  "LEFT JOIN (" +
  "  SELECT iu.productId, iu.productUnitId, SUM(iu.quantity) AS mainShopQuantity" +
  "  FROM inventory iu" +
  "  JOIN warehouse wu ON wu.warehouseId = iu.warehouseId" +
  "  WHERE wu.warehouseType = 'Main Shop'" +
  "  GROUP BY iu.productId, iu.productUnitId" +
  ") mains ON mains.productId = p.productId AND mains.productUnitId = pu.productUnitId";

export const WAREHOUSE_STOCK_JOIN =
  "LEFT JOIN (" +
  "  SELECT iu.productId, iu.productUnitId, SUM(iu.quantity) AS warehouseQuantity" +
  "  FROM inventory iu" +
  "  JOIN warehouse wu ON wu.warehouseId = iu.warehouseId" +
  "  WHERE wu.warehouseType != 'Main Shop'" +
  "  GROUP BY iu.productId, iu.productUnitId" +
  ") ws ON ws.productId = p.productId AND ws.productUnitId = pu.productUnitId";

export const TWO_LEVEL_STATUS_SQL = `
  CASE
    WHEN COALESCE(agg.totalQuantity, 0) = 0 THEN 'Out of Stock'
    WHEN COALESCE(agg.totalQuantity, 0) <= COALESCE(pu.totalReorderLevel, agg.maxReorderLevel, 0) THEN 'Low Total Stock'
    ELSE 'Total Stock OK'
  END AS totalStatus,
  CASE
    WHEN COALESCE(mains.mainShopQuantity, 0) = 0 THEN 'Main Shop Out'
    WHEN COALESCE(mains.mainShopQuantity, 0) <= COALESCE(pu.mainShopReorderLevel, 0)
     AND COALESCE(wms.warehouseQuantity, 0) > 0 THEN 'Replenish Main Shop'
    WHEN COALESCE(mains.mainShopQuantity, 0) <= COALESCE(pu.mainShopReorderLevel, 0)
     AND COALESCE(wms.warehouseQuantity, 0) = 0 THEN 'Main Shop Low No Warehouse Stock'
    ELSE 'Main Shop OK'
  END AS mainShopStatus,
  CASE
    WHEN COALESCE(agg.totalQuantity, 0) = 0 THEN 'Out of Stock'
    WHEN COALESCE(agg.totalQuantity, 0) <= COALESCE(pu.totalReorderLevel, agg.maxReorderLevel, 0)
     AND COALESCE(mains.mainShopQuantity, 0) <= COALESCE(pu.mainShopReorderLevel, 0) THEN 'Low Total Stock + Replenish Main Shop'
    WHEN COALESCE(agg.totalQuantity, 0) <= COALESCE(pu.totalReorderLevel, agg.maxReorderLevel, 0) THEN 'Low Total Stock'
    WHEN COALESCE(mains.mainShopQuantity, 0) <= COALESCE(pu.mainShopReorderLevel, 0)
     AND COALESCE(wms.warehouseQuantity, 0) > 0 THEN 'Replenish Main Shop'
    WHEN COALESCE(mains.mainShopQuantity, 0) <= COALESCE(pu.mainShopReorderLevel, 0) THEN 'Main Shop Low'
    ELSE 'Normal'
  END AS combinedStatus
`;

export function calculateTwoLevelStatus(totalStock, totalReorderLevel, mainShopStock, mainShopReorderLevel, warehouseStock) {
  const t = Number(totalStock) || 0;
  const tr = Number(totalReorderLevel) || 0;
  const m = Number(mainShopStock) || 0;
  const mr = Number(mainShopReorderLevel) || 0;
  const ws = Number(warehouseStock) || 0;

  let totalStatus;
  if (t === 0) {
    totalStatus = "Out of Stock";
  } else if (t <= tr) {
    totalStatus = "Low Total Stock";
  } else {
    totalStatus = "Total Stock OK";
  }

  let mainShopStatus;
  if (m === 0) {
    mainShopStatus = "Main Shop Out";
  } else if (m <= mr && ws > 0) {
    mainShopStatus = "Replenish Main Shop";
  } else if (m <= mr && ws === 0 && t === m) {
    mainShopStatus = "Main Shop Low No Warehouse Stock";
  } else if (m <= mr) {
    mainShopStatus = "Main Shop Low";
  } else {
    mainShopStatus = "Main Shop OK";
  }

  let combinedStatus;
  const isTotalLow = t === 0 || (t <= tr && t > 0);
  const isMainShopLow = m <= mr;
  const canReplenish = ws > 0;

  if (t === 0) {
    combinedStatus = "Out of Stock";
  } else if (isTotalLow && isMainShopLow && canReplenish) {
    combinedStatus = "Low Total Stock + Replenish Main Shop";
  } else if (isTotalLow && isMainShopLow) {
    combinedStatus = "Low Total Stock + Main Shop Low";
  } else if (isTotalLow) {
    combinedStatus = "Low Total Stock";
  } else if (isMainShopLow && canReplenish) {
    combinedStatus = "Replenish Main Shop";
  } else if (isMainShopLow) {
    combinedStatus = "Main Shop Low";
  } else {
    combinedStatus = "Normal";
  }

  return { totalStatus, mainShopStatus, combinedStatus };
}
