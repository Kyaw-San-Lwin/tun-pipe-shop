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
