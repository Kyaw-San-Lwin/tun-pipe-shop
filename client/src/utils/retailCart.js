export function mergeRetailProductLine(lines, newLine) {
  const existingIndex = lines.findIndex(
    (line) => Number(line.productId) === Number(newLine.productId),
  );
  if (existingIndex >= 0) {
    return lines.map((line, index) => index === existingIndex
      ? { ...line, quantity: String(Math.round((Number(line.quantity || 0) + 1) * 1000) / 1000) }
      : line);
  }
  const emptyIndex = lines.findIndex((line) => !line.productId);
  if (emptyIndex >= 0) {
    return lines.map((line, index) => index === emptyIndex ? newLine : line);
  }
  return [...lines, newLine];
}

export async function runWithProductAddGuard(pendingProducts, productId, operation) {
  const id = Number(productId);
  if (pendingProducts.has(id)) return false;
  pendingProducts.add(id);
  try {
    await operation();
    return true;
  } finally {
    pendingProducts.delete(id);
  }
}
