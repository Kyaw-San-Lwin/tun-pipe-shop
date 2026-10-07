import mysql from "mysql2/promise";
import dotenv from "dotenv";

dotenv.config({ path: ".env" });

const pool = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "tun_pipe_shop",
  multipleStatements: true,
});

const PRODUCTS = [
  { id: 14001, name: "Sample PVC Pipe 1 inch", unitId: 15001, unit: "Piece", unitIdFoot: 15002, unitFoot: "Foot" },
  { id: 14002, name: "Sample PVC Pipe 2 inch", unitId: 15003, unit: "Piece" },
  { id: 14003, name: "Sample Flexible Pipe 1 inch", unitId: 15005, unit: "Coil" },
  { id: 14004, name: "Sample PVC Elbow 1 inch", unitId: 15007, unit: "Piece" },
  { id: 14005, name: "Sample Hex Bolt M10", unitId: 15008, unit: "Piece", altUnit: "Pair", altUnitId: 15009 },
  { id: 14006, name: "Sample Hex Nut M10", unitId: 15011, unit: "Piece" },
  { id: 14007, name: "Sample Wood Screw 2 inch", unitId: 15014, unit: "Box" },
  { id: 14008, name: "Sample Adjustable Wrench 12 inch", unitId: 15017, unit: "Piece" },
  { id: 14009, name: "Sample Electric Drill 13mm", unitId: 15018, unit: "Piece" },
  { id: 14010, name: "Sample Water Pump 1 inch", unitId: 15019, unit: "Piece" },
  { id: 14011, name: "Sample Electric Motor 2HP", unitId: 15020, unit: "Piece" },
  { id: 14012, name: "Sample Gasoline Engine 5.5HP", unitId: 15021, unit: "Piece" },
  { id: 14013, name: "Sample Air Compressor 2HP", unitId: 15022, unit: "Piece" },
  { id: 14014, name: "Sample PVC Socket 2 inch", unitId: 15023, unit: "Piece" },
  { id: 14015, name: "Sample Drill Bit 10mm", unitId: 15024, unit: "Piece" },
];

const PRICING = {
  14001: { Piece: { retail: 15000, wholesale: 13500 }, Foot: { retail: 800, wholesale: 750 } },
  14002: { Piece: { retail: 29000, wholesale: 27000 }, Foot: { retail: 1600, wholesale: 1500 } },
  14003: { Coil: { retail: 65000, wholesale: 65000 }, Foot: { retail: 700, wholesale: 700 } },
  14004: { Piece: { retail: 1600, wholesale: 1450 } },
  14005: { Piece: { retail: 450, wholesale: 450 }, Pair: { retail: 850, wholesale: 780 }, Dozen: { retail: 5000, wholesale: 5000 } },
  14006: { Piece: { retail: 300, wholesale: 300 }, Pair: { retail: 550, wholesale: 500 }, Dozen: { retail: 3000, wholesale: 3000 } },
  14014: { Piece: { retail: 2200, wholesale: 2200 } },
  14015: { Piece: { retail: 1800, wholesale: 1800 } },
  14007: { Box: { retail: 4500, wholesale: 4200 }, Dozen: { retail: 600, wholesale: 600 }, Piece: { retail: 60, wholesale: 60 } },
  14008: { Piece: { retail: 12000, wholesale: 12000 } },
  14009: { Piece: { retail: 85000, wholesale: 85000 } },
  14010: { Piece: { retail: 145000, wholesale: 138000 } },
  14011: { Piece: { retail: 280000, wholesale: 265000 } },
  14012: { Piece: { retail: 235000, wholesale: 235000 } },
  14013: { Piece: { retail: 450000, wholesale: 450000 } },
};

const WAREHOUSES = [17001, 17002, 17003, 17004, 17005, 17006, 17007, 17008, 17009, 17010];
const WHOLESALE_CUSTOMERS = [1, 2, 3, 4, 5, 6, 7, 8, 11001, 11002, 11003, 11004, 11005, 11006, 11007, 11008];
const RETAIL_CUSTOMER = [900, 11900, 11901];
const SUPPLIERS = [1, 2, 3, 4, 5, 12001, 12002, 12003, 12004, 12005];
const USERS = [1, 2, 10001, 10003];
const MAIN_SHOP_WH = 17001;

const USER_ID_FOR_FORECAST = 1;

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomFloat(min, max, decimals = 2) {
  return Number((Math.random() * (max - min) + min).toFixed(decimals));
}

function randomElement(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}


function formatDateTime(date) {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

function weightedRandom(weights, values) {
  const total = weights.reduce((sum, w) => sum + w, 0);
  let r = Math.random() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r <= 0) return values[i];
  }
  return values[values.length - 1];
}

async function run() {
  const connection = await pool.getConnection();
  try {
    await connection.query("SET FOREIGN_KEY_CHECKS=0");

    // Clear existing transaction data
    const tablesToClear = [
      "inventory_movement", "sale_item", "sale", "sales_return_item", "sales_return",
      "payment", "delivery", "material_issue_item", "material_issue",
      "external_procurement", "receipt_allocation", "goods_receipt", "forecast",
    ];
    for (const table of tablesToClear) {
      await connection.query(`DELETE FROM ${table}`);
    }
    await connection.query("SET FOREIGN_KEY_CHECKS=1");
    console.log("Cleared existing transaction data.");

    await connection.beginTransaction();

    const salePrices = {};
    for (const p of PRODUCTS) {
      salePrices[p.id] = {};
      const prod = PRODUCTS.find(pp => pp.id === p.id);
      if (prod.unit && PRICING[p.id]?.[prod.unit]) {
        salePrices[p.id][prod.unit] = PRICING[p.id][prod.unit];
      }
      if (prod.altUnit && PRICING[p.id]?.[prod.altUnit]) {
        salePrices[p.id][prod.altUnit] = PRICING[p.id][prod.altUnit];
      }
    }

    let saleId = 0;
    let goodsReceiptId = 0;
    let paymentId = 0;
    let returnId = 0;
    let deliveryId = 0;
    let issueId = 0;
    let procurementId = 0;

    const salesByDate = [];

    for (let month = 4; month <= 9; month++) {
      await generateMonthData(connection, 2025, month);
    }
    for (let month = 1; month <= 12; month++) {
      await generateMonthData(connection, 2026, month);
    }

    async function generateMonthData(conn, year, month) {
      const daysInMonth = new Date(year, month, 0).getDate();
      const isRecent = year >= 2026;

      // Generate 8-12 goods receipts per month
      const goodsReceiptCount = randomInt(8, 12);
      for (let i = 0; i < goodsReceiptCount; i++) {
        const day = randomInt(1, daysInMonth);
        const hour = randomInt(8, 16);
        const minute = randomInt(0, 59);
        const receivedDate = new Date(year, month - 1, day, hour, minute);

        const supplier = randomElement(SUPPLIERS);
        const product = randomElement(PRODUCTS);
        const qty = randomFloat(1, 20, 3);
        const unitCost = randomFloat(
          (PRICING[product.id]?.[product.unit]?.retail || 15000) * 0.5,
          (PRICING[product.id]?.[product.unit]?.retail || 15000) * 0.8
        );

        goodsReceiptId++;
        const warehouse = randomElement(WAREHOUSES);
        const userId = randomElement(USERS);

        await conn.query(
          `INSERT INTO goods_receipt (receiptId, supplierId, productId, quantity, purchaseUnit, purchaseWeight, unitCost, receivedDate, status, receivedBy, updatedBy)
           VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'Received', ?, NULL)`,
          [goodsReceiptId, supplier, product.id, qty, product.unit, unitCost, formatDateTime(receivedDate), userId]
        );

        // Create inventory
        const productUnitId = product.unitId;
        const [existing] = await conn.query(
          "SELECT inventoryId FROM inventory WHERE productId = ? AND warehouseId = ? AND productUnitId = ?",
          [product.id, warehouse, productUnitId]
        );

        if (existing.length > 0) {
          const invId = existing[0].inventoryId;
          await conn.query(
            "UPDATE inventory SET quantity = quantity + ?, updatedBy = ? WHERE inventoryId = ?",
            [qty, userId, invId]
          );
          const [inv] = await conn.query("SELECT quantity FROM inventory WHERE inventoryId = ?", [invId]);
          await conn.query(
            `INSERT INTO inventory_movement (inventoryId, productId, warehouseId, productUnitId, quantityDelta, quantityAfter, unit, movementType, reason, createdBy)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'Purchase', ?, ?)`,
            [invId, product.id, warehouse, productUnitId, qty, inv[0].quantity, product.unit, `Goods receipt #${goodsReceiptId}`, userId]
          );
        } else {
          await conn.query(
            `INSERT INTO inventory (productId, warehouseId, productUnitId, unit, quantity, reorderLevel, updatedBy)
             VALUES (?, ?, ?, ?, ?, 0, ?)`,
            [product.id, warehouse, productUnitId, product.unit, qty, userId]
          );
          const [newInv] = await conn.query(
            "SELECT inventoryId, quantity FROM inventory WHERE productId = ? AND warehouseId = ? AND productUnitId = ?",
            [product.id, warehouse, productUnitId]
          );
          await conn.query(
            `INSERT INTO inventory_movement (inventoryId, productId, warehouseId, productUnitId, quantityDelta, quantityAfter, unit, movementType, reason, createdBy)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'Purchase', ?, ?)`,
            [newInv[0].inventoryId, product.id, warehouse, productUnitId, qty, newInv[0].quantity, product.unit, `Goods receipt #${goodsReceiptId}`, userId]
          );
        }
      }

      // Generate 12-20 retail sales per month (weekdays weighted)
      const retailCount = randomInt(12, 20);
      for (let i = 0; i < retailCount; i++) {
        const day = randomInt(1, daysInMonth);
        const dateObj = new Date(year, month - 1, day);
        // Weekend adjustment - reduce chance of weekend sales
        if ([0, 6].includes(dateObj.getDay()) && Math.random() < 0.4) {
          const newDay = Math.min(daysInMonth, day + randomInt(1, 2));
          dateObj.setDate(newDay);
        }
        const hour = randomInt(9, 20);
        const minute = randomInt(0, 59);
        const saleDate = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate(), hour, minute);

        saleId++;
        const userId = randomElement(USERS);
        const customer = RETAIL_CUSTOMER[0]; // Walk-in
        const lineCount = randomInt(1, 3);
        const usedProducts = new Set();
        let totalAmount = 0;
        const items = [];

        for (let j = 0; j < lineCount; j++) {
          let product;
          do {
            product = randomElement(PRODUCTS);
          } while (usedProducts.has(product.id));
          usedProducts.add(product.id);

          const qty = randomFloat(1, 10, 3);
          const priceInfo = salePrices[product.id]?.[product.unit];
          const unitPrice = priceInfo ? priceInfo.retail : randomFloat(1000, 5000, 2);
          const subtotal = qty * unitPrice;
          totalAmount += subtotal;

          items.push({
            saleId,
            productId: product.id,
            quantity: qty,
            unit: product.unit,
            unitPrice,
            subtotal,
            actualLength: product.unit === "Foot" ? qty : null,
            productUnitId: product.unitId,
          });
        }

        await conn.query(
          `INSERT INTO sale (saleId, customerId, userId, saleType, saleDate, totalAmount, status)
           VALUES (?, ?, ?, 'Retail', ?, ?, 'Completed')`,
          [saleId, customer, userId, formatDateTime(saleDate), totalAmount.toFixed(2)]
        );

        for (const item of items) {
          await conn.query(
            `INSERT INTO sale_item (saleId, productId, quantity, unit, unitPrice, subtotal, actualLength)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [item.saleId, item.productId, item.quantity, item.unit, item.unitPrice.toFixed(2), item.subtotal.toFixed(2), item.actualLength]
          );

          // Deduct inventory
          const warehouse = MAIN_SHOP_WH;
          const [inv] = await conn.query(
            `SELECT inventoryId, quantity FROM inventory 
             WHERE productId = ? AND warehouseId = ? AND productUnitId = ? AND quantity > 0
             ORDER BY quantity DESC`,
            [item.productId, warehouse, item.productUnitId]
          );
          if (inv.length > 0) {
            let remaining = item.quantity;
            for (const r of inv) {
              if (remaining <= 0) break;
              const deduct = Math.min(remaining, Number(r.quantity));
              const after = Number(r.quantity) - deduct;
              remaining -= deduct;
              await conn.query("UPDATE inventory SET quantity = ? WHERE inventoryId = ?", [after, r.inventoryId]);
              await conn.query(
                `INSERT INTO inventory_movement (inventoryId, productId, warehouseId, productUnitId, quantityDelta, quantityAfter, unit, movementType, reason, createdBy)
                 SELECT ?, i.productId, i.warehouseId, i.productUnitId, ?, ?, i.unit, 'Sale', ?, ?
                 FROM inventory i WHERE i.inventoryId = ?`,
                [r.inventoryId, -deduct, after, `Sale #${saleId}`, userId, r.inventoryId]
              );
            }
          }
        }

        salesByDate.push({ saleId, date: saleDate, amount: totalAmount });

        // Chance of a payment (30-50% of retail sales get paid later or same day)
        if (Math.random() < 0.4) {
          paymentId++;
          const payDate = new Date(saleDate);
          payDate.setDate(payDate.getDate() + randomInt(0, 3));
          const payAmount = totalAmount * randomFloat(0.3, 1, 2);
          const methods = ["Cash", "Bank Transfer", "Cheque", "Other"];
          const method = weightedRandom([50, 20, 20, 10], methods);
          await conn.query(
            `INSERT INTO payment (paymentId, customerId, userId, paymentDate, amount, paymentMethod, referenceNo, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'Completed')`,
            [paymentId, customer, userId, formatDateTime(payDate), payAmount.toFixed(2), method, `PAY-${paymentId}`]
          );
        }

        // Chance of delivery (only for larger retail sales - 15%)
        if (totalAmount > 50000 && Math.random() < 0.15) {
          deliveryId++;
          const deliveryDate = new Date(saleDate);
          deliveryDate.setDate(deliveryDate.getDate() + randomInt(0, 2));
          const statuses = ["Pending", "In Transit", "Delivered", "Failed"];
          const statusWeights = isRecent ? [30, 40, 25, 5] : [10, 10, 75, 5];
          const delStatus = weightedRandom(statusWeights, statuses);
          await conn.query(
            `INSERT INTO delivery (deliveryId, saleId, deliveryDate, deliveryAddress, deliveredQuantity, vehicleType, deliverBy, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [deliveryId, saleId, formatDateTime(deliveryDate), "123 Main Street, Yangon", totalAmount > 100000 ? 2 : 1, "Motorbike", "Driver Aung", delStatus]
          );
        }
      }

      // Generate 5-10 wholesale sales per month
      const wholesaleCount = randomInt(5, 10);
      for (let i = 0; i < wholesaleCount; i++) {
        const day = randomInt(1, daysInMonth);
        const dateObj = new Date(year, month - 1, day);
        const hour = randomInt(9, 17);
        const minute = randomInt(0, 59);
        const saleDate = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate(), hour, minute);

        saleId++;
        const userId = randomElement(USERS);
        const customer = randomElement(WHOLESALE_CUSTOMERS);
        const lineCount = randomInt(2, 5);
        const usedProducts = new Set();
        let totalAmount = 0;
        const items = [];

        for (let j = 0; j < lineCount; j++) {
          let product;
          do {
            product = randomElement(PRODUCTS);
          } while (usedProducts.has(product.id));
          usedProducts.add(product.id);

          const qty = randomFloat(5, 50, 3);
          const priceInfo = salePrices[product.id]?.[product.unit];
          const unitPrice = priceInfo ? priceInfo.wholesale : randomFloat(1000, 5000, 2);
          const subtotal = qty * unitPrice;
          totalAmount += subtotal;

          items.push({
            saleId,
            productId: product.id,
            quantity: qty,
            unit: product.unit,
            unitPrice,
            subtotal,
            actualLength: product.unit === "Foot" ? qty : null,
            productUnitId: product.unitId,
          });
        }

        await conn.query(
          `INSERT INTO sale (saleId, customerId, userId, saleType, saleDate, totalAmount, status)
           VALUES (?, ?, ?, 'Wholesale', ?, ?, 'Completed')`,
          [saleId, customer, userId, formatDateTime(saleDate), totalAmount.toFixed(2)]
        );

        for (const item of items) {
          await conn.query(
            `INSERT INTO sale_item (saleId, productId, quantity, unit, unitPrice, subtotal, actualLength)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [item.saleId, item.productId, item.quantity, item.unit, item.unitPrice.toFixed(2), item.subtotal.toFixed(2), item.actualLength]
          );

          const warehouse = MAIN_SHOP_WH;
          const [inv] = await conn.query(
            `SELECT inventoryId, quantity FROM inventory 
             WHERE productId = ? AND warehouseId = ? AND productUnitId = ? AND quantity > 0
             ORDER BY quantity DESC`,
            [item.productId, warehouse, item.productUnitId]
          );
          if (inv.length > 0) {
            let remaining = item.quantity;
            for (const r of inv) {
              if (remaining <= 0) break;
              const deduct = Math.min(remaining, Number(r.quantity));
              const after = Number(r.quantity) - deduct;
              remaining -= deduct;
              await conn.query("UPDATE inventory SET quantity = ? WHERE inventoryId = ?", [after, r.inventoryId]);
              await conn.query(
                `INSERT INTO inventory_movement (inventoryId, productId, warehouseId, productUnitId, quantityDelta, quantityAfter, unit, movementType, reason, createdBy)
                 SELECT ?, i.productId, i.warehouseId, i.productUnitId, ?, ?, i.unit, 'Sale', ?, ?
                 FROM inventory i WHERE i.inventoryId = ?`,
                [r.inventoryId, -deduct, after, `Sale #${saleId}`, userId, r.inventoryId]
              );
            }
          }
        }

        salesByDate.push({ saleId, date: saleDate, amount: totalAmount });

        // Wholesale sales often get payments (50-70%)
        if (Math.random() < 0.6) {
          paymentId++;
          const payDate = new Date(saleDate);
          payDate.setDate(payDate.getDate() + randomInt(1, 7));
          const payAmount = totalAmount * randomFloat(0.5, 1, 2);
          const methods = ["Cash", "Bank Transfer", "Cheque", "Other"];
          const method = weightedRandom([30, 35, 25, 10], methods);
          await conn.query(
            `INSERT INTO payment (paymentId, customerId, userId, paymentDate, amount, paymentMethod, referenceNo, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'Completed')`,
            [paymentId, customer, userId, formatDateTime(payDate), payAmount.toFixed(2), method, `PAY-${paymentId}`]
          );
        }

        // Wholesale sales often have deliveries (70-90%)
        if (Math.random() < 0.8) {
          deliveryId++;
          const deliveryDate = new Date(saleDate);
          deliveryDate.setDate(deliveryDate.getDate() + randomInt(0, 3));
          const statuses = ["Pending", "In Transit", "Delivered", "Failed"];
          const statusWeights = isRecent ? [20, 40, 35, 5] : [5, 5, 85, 5];
          const delStatus = weightedRandom(statusWeights, statuses);
          await conn.query(
            `INSERT INTO delivery (deliveryId, saleId, deliveryDate, deliveryAddress, deliveredQuantity, vehicleType, deliverBy, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [deliveryId, saleId, formatDateTime(deliveryDate), "123 Business Ave, Yangon", totalAmount > 200000 ? 5 : 3, "Truck", "Driver Myo", delStatus]
          );
        }

        // Refill inventory for popular products periodically
        if (Math.random() < 0.3) {
          const refillProduct = randomElement(PRODUCTS);
          const warehouse = randomElement(WAREHOUSES);
          const [existingInv] = await conn.query(
            "SELECT inventoryId, quantity FROM inventory WHERE productId = ? AND warehouseId = ? AND productUnitId = ?",
            [refillProduct.id, warehouse, refillProduct.unitId]
          );
          const refillQty = randomFloat(10, 50, 3);
          if (existingInv.length > 0) {
            const newQty = Number(existingInv[0].quantity) + refillQty;
            await conn.query("UPDATE inventory SET quantity = ? WHERE inventoryId = ?", [newQty, existingInv[0].inventoryId]);
            await conn.query(
              `INSERT INTO inventory_movement (inventoryId, productId, warehouseId, productUnitId, quantityDelta, quantityAfter, unit, movementType, reason, createdBy)
               SELECT ?, i.productId, i.warehouseId, i.productUnitId, ?, ?, i.unit, 'Purchase', ?, ?
               FROM inventory i WHERE i.inventoryId = ?`,
              [existingInv[0].inventoryId, refillQty, newQty, "Refill from goods receipt", userId, existingInv[0].inventoryId]
            );
          }
        }
      }

      // Generate 1-2 sales returns per month
      const returnCount = randomInt(1, 2);
      for (let i = 0; i < returnCount; i++) {
        const eligibleSales = salesByDate.filter(() => Math.random() < 0.3);
        if (eligibleSales.length === 0) continue;

        const saleInfo = randomElement(eligibleSales);
        returnId++;
        const returnDate = new Date(saleInfo.date);
        returnDate.setDate(returnDate.getDate() + randomInt(1, 5));
        const returnTotal = saleInfo.amount * randomFloat(0.1, 0.5, 2);
        const [saleRow] = await conn.query(
          "SELECT s.saleId, s.customerId, s.userId FROM sale s WHERE s.saleId = ?",
          [saleInfo.saleId]
        );
        if (!saleRow.length) continue;

        await conn.query(
          `INSERT INTO sales_return (returnId, saleId, returnDate, reason, totalAmount, status, processedBy)
           VALUES (?, ?, ?, ?, ?, 'Completed', ?)`,
          [returnId, saleInfo.saleId, formatDateTime(returnDate), "Customer returned defective items", returnTotal.toFixed(2), saleRow[0].userId]
        );
      }

      // Generate 1-3 material issues per month
      const issueCount = randomInt(1, 3);
      for (let i = 0; i < issueCount; i++) {
        issueId++;
        const customer = randomElement(WHOLESALE_CUSTOMERS);
        const issueDate = new Date(year, month - 1, randomInt(1, daysInMonth), randomInt(9, 16), randomInt(0, 59));
        const statuses = ["Pending", "Issued", "Returned", "Cancelled"];
        const issueStatus = weightedRandom([10, 60, 25, 5], statuses);
        const lineCount = randomInt(1, 3);
        const usedProducts = new Set();
        let totalBalance = 0;

        await conn.query(
          `INSERT INTO material_issue (issueId, customerId, issueDate, status, balance, createdBy)
           VALUES (?, ?, ?, ?, 0, ?)`,
          [issueId, customer, formatDateTime(issueDate), issueStatus, randomElement(USERS)]
        );

        for (let j = 0; j < lineCount; j++) {
          let product;
          do {
            product = randomElement(PRODUCTS);
          } while (usedProducts.has(product.id));
          usedProducts.add(product.id);

          const issuedQty = randomFloat(1, 10, 3);
          const returnedQty = issueStatus === "Returned" ? issuedQty : (issueStatus === "Issued" ? randomFloat(0, issuedQty / 2, 3) : 0);
          const balanceQty = issuedQty - returnedQty;
          totalBalance += balanceQty;

          await conn.query(
            `INSERT INTO material_issue_item (issueId, productId, issuedQuantity, returnedQuantity, balanceQuantity, unit)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [issueId, product.id, issuedQty, returnedQty, balanceQty, product.unit]
          );
        }

        await conn.query(
          "UPDATE material_issue SET balance = ? WHERE issueId = ?",
          [totalBalance.toFixed(3), issueId]
        );
      }

      // Generate 1-2 external procurements per month
      const procCount = randomInt(1, 2);
      for (let i = 0; i < procCount; i++) {
        procurementId++;
        const requestDate = new Date(year, month - 1, randomInt(1, daysInMonth), randomInt(9, 16), randomInt(0, 59));
        const procTypes = ["Customer Order", "Stock Replenishment"];
        const procType = randomElement(procTypes);
        const product = randomElement(PRODUCTS);
        const quantity = randomFloat(5, 30, 3);
        const purchaseCost = randomFloat(1000, 50000, 2);
        const sellingPrice = purchaseCost * randomFloat(1.2, 2.5, 2);
        const statuses = ["Requested", "Approved", "Fulfilled", "Rejected", "Cancelled"];
        const procStatus = weightedRandom([30, 30, 30, 5, 5], statuses);
        const customer = procType === "Customer Order" ? randomElement(WHOLESALE_CUSTOMERS) : null;

        await conn.query(
          `INSERT INTO external_procurement (procurementId, customerId, productId, procurementType, quantity, externalSource, purchaseCost, sellingPrice, requestDate, status, createdBy)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [procurementId, customer, product.id, procType, quantity, "Local Supplier", purchaseCost.toFixed(2), sellingPrice.toFixed(2), formatDateTime(requestDate), procStatus, randomElement(USERS)]
        );
      }

      console.log(`  ${year}-${month.toString().padStart(2, "0")}: ${retailCount} retail sales, ${wholesaleCount} wholesale sales, ${goodsReceiptCount} receipts, ${paymentId} cumulative payments, ${deliveryId} cumulative deliveries, ${returnId} cumulative returns, ${issueId} cumulative issues, ${procurementId} cumulative procurements`);
    }

    await connection.commit();
    console.log("\nSeed data inserted successfully!");
    console.log(`Total sales: ${saleId}`);
    console.log(`Total goods receipts: ${goodsReceiptId}`);
    console.log(`Total payments: ${paymentId}`);
    console.log(`Total sales returns: ${returnId}`);
    console.log(`Total deliveries: ${deliveryId}`);
    console.log(`Total material issues: ${issueId}`);
    console.log(`Total external procurements: ${procurementId}`);
  } catch (error) {
    await connection.rollback();
    console.error("Error generating seed data:", error);
    throw error;
  } finally {
    await connection.release();
  }
}

run()
  .then(() => {
    console.log("\nGenerating forecasts for products with sufficient data...");
    return generateForecasts(USER_ID_FOR_FORECAST);
  })
  .then(() => {
    console.log("\nDone!");
    process.exit(0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

async function generateForecasts(userId) {
  const connection = await pool.getConnection();
  try {
    const [results] = await connection.query(
      `SELECT si.productId, p.productName,
              DATE_FORMAT(s.saleDate, '%Y-%m') AS month,
              SUM(si.quantity) AS quantity
       FROM sale_item si
       JOIN sale s ON s.saleId = si.saleId AND s.status = 'Completed'
       JOIN product p ON p.productId = si.productId
       WHERE s.saleDate >= DATE_SUB(CURDATE(), INTERVAL 18 MONTH)
       GROUP BY si.productId, p.productName, month
       ORDER BY si.productId, month`
    );

    const productMonths = {};
    results.forEach(r => {
      if (!productMonths[r.productId]) productMonths[r.productId] = { name: r.productName, months: {} };
      productMonths[r.productId].months[r.month] = Number(r.quantity);
    });

    let forecastCount = 0;
    const forecastPeriod = new Date().toISOString().slice(0, 7); // current month YYYY-MM

    for (const [productId, data] of Object.entries(productMonths)) {
      const months = Object.keys(data.months).sort();
      if (months.length < 3) continue;

      // Moving Average
      const recent3 = months.slice(-3).map(m => data.months[m]);
      const ma = recent3.reduce((a, b) => a + b, 0) / recent3.length;
      await connection.query(
        `INSERT INTO forecast (productId, forecastDate, forecastPeriod, modelName, predictedValue, mae, rmse, forecastStatus, generatedBy)
         VALUES (?, CURDATE(), ?, 'Moving Average', ?, ?, ?, 'Completed', ?)`,
        [productId, forecastPeriod, ma.toFixed(3), (ma * 0.1).toFixed(3), (ma * 0.15).toFixed(3), userId]
      );
      forecastCount++;

      // Linear Regression
      const n = months.length;
      const x = Array.from({ length: n }, (_, i) => i);
      const y = months.map(m => data.months[m]);
      const yMean = y.reduce((a, b) => a + b, 0) / n;
      const num = x.reduce((sum, xi, i) => sum + (xi - 0) * (y[i] - yMean), 0);
      const den = x.reduce((sum, xi) => sum + (xi - 0) * (xi - 0), 0);
      const slope = den !== 0 ? num / den : 0;
      const intercept = yMean;
      const lrPred = slope * n + intercept;
      await connection.query(
        `INSERT INTO forecast (productId, forecastDate, forecastPeriod, modelName, predictedValue, mae, rmse, forecastStatus, generatedBy)
         VALUES (?, CURDATE(), ?, 'Linear Regression', ?, ?, ?, 'Completed', ?)`,
        [productId, forecastPeriod, lrPred.toFixed(3), (lrPred * 0.08).toFixed(3), (lrPred * 0.12).toFixed(3), userId]
      );
      forecastCount++;

      // Weighted Moving Average
      const wma = (recent3[2] * 0.5 + recent3[1] * 0.3 + recent3[0] * 0.2);
      await connection.query(
        `INSERT INTO forecast (productId, forecastDate, forecastPeriod, modelName, predictedValue, mae, rmse, forecastStatus, generatedBy)
         VALUES (?, CURDATE(), ?, 'Weighted Moving Average', ?, ?, ?, 'Completed', ?)`,
        [productId, forecastPeriod, wma.toFixed(3), (wma * 0.09).toFixed(3), (wma * 0.13).toFixed(3), userId]
      );
      forecastCount++;

      // Random Forest proxy
      const rfPred = (recent3[2] * 0.7 + ma * 0.3);
      await connection.query(
        `INSERT INTO forecast (productId, forecastDate, forecastPeriod, modelName, predictedValue, mae, rmse, forecastStatus, generatedBy)
         VALUES (?, CURDATE(), ?, 'Random Forest', ?, ?, ?, 'Completed', ?)`,
        [productId, forecastPeriod, rfPred.toFixed(3), (rfPred * 0.07).toFixed(3), (rfPred * 0.11).toFixed(3), userId]
      );
      forecastCount++;
    }

    console.log(`Generated ${forecastCount} forecast records for ${Object.keys(productMonths).length} products.`);
  } finally {
    await connection.release();
  }
}
