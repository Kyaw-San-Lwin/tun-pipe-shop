import pool from "../config/db.js";
import { addStock, resolveInventoryQuantity } from "../services/stockService.js";
import { hashLogicalRequest, isValidIdempotencyKey } from "../utils/idempotency.js";

const validStatuses = ["Received", "Allocated", "Cancelled"];
const validReceivingStatuses = ["Awaiting Collection", "In Transit", "Partially Received", "Received"];
const validTransportationMethods = ["Shop Own Vehicle", "Cargo Gate Service"];
const MAX_RECEIPT_LINES = 100;
const MAX_QUANTITY = 2147483647;

function isMissingReceiptBatchSchema(error) {
  const message = String(error?.sqlMessage || error?.message || "").toLowerCase();
  return (error?.code === "ER_NO_SUCH_TABLE" && message.includes("goods_receipt_batch"))
    || (error?.code === "ER_BAD_FIELD_ERROR" && message.includes("batchid"));
}

function isMissingCargoTrackingSchema(error) {
  const message = String(error?.sqlMessage || error?.message || "").toLowerCase();
  return error?.code === "ER_BAD_FIELD_ERROR"
    && /cargogatename|cargogatereference|cargoarrivaldate|transportationmethod|transportationdate|transportationcost|vehicleinformation|transportationnotes|shoparrivaldate|receivingstatus|confirmedby|confirmedat|expectedquantity|linenotes/.test(message);
}

function isMissingReceiptStatusHistorySchema(error) {
  const message = String(error?.sqlMessage || error?.message || "").toLowerCase();
  return error?.code === "ER_NO_SUCH_TABLE" && message.includes("goods_receipt_status_history");
}

export function isValidReceivingTransition(current, next) {
  if (current === "Awaiting Collection") return next === "In Transit";
  if (current === "In Transit") return next === "Partially Received" || next === "Received";
  if (current === "Partially Received") return next === "In Transit" || next === "Partially Received" || next === "Received";
  return false;
}

export function validateReceivedLineQuantities(lines, items, status) {
  if (!Array.isArray(lines) || !lines.length || !Array.isArray(items) || items.length !== lines.length) {
    return { error: "The confirmation must include each product line exactly once." };
  }
  const receivedById = new Map();
  for (const item of items) {
    const id = positiveId(item?.receiptId);
    const quantity = Number(item?.receivedQuantity);
    if (!id || receivedById.has(id) || !Number.isInteger(quantity) || quantity < 0) {
      return { error: "Each product line needs a unique ID and a non-negative whole received quantity." };
    }
    receivedById.set(id, quantity);
  }
  let totalExpected = 0;
  let totalReceived = 0;
  let priorReceived = 0;
  const updates = [];
  for (const line of lines) {
    const id = Number(line.receiptId);
    if (!receivedById.has(id)) return { error: "The confirmation contains an unknown or missing product line." };
    const expected = Number(line.expectedQuantity);
    const received = receivedById.get(id);
    if (received > expected) return { error: `Received quantity cannot exceed the expected quantity of ${expected}.` };
    if (received < Number(line.quantity)) return { error: "Confirmed received quantities cannot be reduced." };
    totalExpected += expected;
    totalReceived += received;
    priorReceived += Number(line.quantity);
    updates.push({ id, received });
  }
  if (status === "Received" && totalReceived !== totalExpected) {
    return { error: "Mark the batch Received only when all expected quantities have been confirmed at the shop." };
  }
  if (status === "Partially Received" && totalReceived >= totalExpected) {
    return { error: "Use Received when all expected quantities have arrived." };
  }
  if (status === "Partially Received" && totalReceived <= priorReceived) {
    return { error: "A partial receiving update must confirm additional goods." };
  }
  if (totalReceived <= 0) return { error: "At least one received product quantity is required." };
  return { updates, totalExpected, totalReceived };
}

function positiveId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
}

function normalizeReceivedDate(value) {
  if (value == null || value === "") return new Date().toISOString().slice(0, 19).replace("T", " ");
  if (typeof value !== "string") return null;
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText = "00", minuteText = "00", secondText = "00"] = match;
  const [year, month, day, hour, minute, second] = [yearText, monthText, dayText, hourText, minuteText, secondText].map(Number);
  const calendarDate = new Date(Date.UTC(year, month - 1, day));
  if (calendarDate.getUTCFullYear() !== year || calendarDate.getUTCMonth() !== month - 1 || calendarDate.getUTCDate() !== day
    || hour > 23 || minute > 59 || second > 59) return null;
  return `${yearText}-${monthText}-${dayText} ${hourText}:${minuteText}:${secondText}`;
}

function normalizeReceiptItems(data) {
  const items = Array.isArray(data.items) ? data.items : [data];
  if (items.length === 0) return { error: "Add at least one product line." };
  if (items.length > MAX_RECEIPT_LINES) return { error: `A goods receipt can contain up to ${MAX_RECEIPT_LINES} product lines.` };

  const merged = new Map();
  for (const item of items) {
    if (!item || !positiveId(item.productId)) return { error: "Each line must have a valid product." };
    if (!positiveId(item.productUnitId)) return { error: "Each line must have a valid purchase unit." };
    const quantity = Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > MAX_QUANTITY) {
      return { error: "Each received quantity must be a positive whole number." };
    }
    if (item.unitCost == null || item.unitCost === "") return { error: "Each product line requires a unit cost." };
    const unitCost = Number(item.unitCost);
    const unitCostCents = Math.round(unitCost * 100);
    if (!Number.isFinite(unitCost) || unitCost < 0 || unitCost > 9999999999.99
      || Math.abs(unitCost * 100 - unitCostCents) > 0.000001) {
      return { error: "Each unit cost must be a non-negative amount with no more than two decimal places." };
    }
    const purchaseWeight = item.purchaseWeight == null || item.purchaseWeight === "" ? null : Number(item.purchaseWeight);
    if (purchaseWeight != null && (!Number.isFinite(purchaseWeight) || purchaseWeight < 0 || purchaseWeight > 9999999999.99
      || Math.abs(purchaseWeight * 100 - Math.round(purchaseWeight * 100)) > 0.000001)) {
      return { error: "Purchase weight must be a non-negative number." };
    }
    if (item.lineNotes != null && (typeof item.lineNotes !== "string" || item.lineNotes.trim().length > 500)) {
      return { error: "Product line notes must be 500 characters or fewer." };
    }
    const lineNotes = item.lineNotes?.trim() || null;
    const key = `${Number(item.productId)}:${Number(item.productUnitId)}:${unitCostCents}:${lineNotes || ""}`;
    const current = merged.get(key);
    const combinedQuantity = (current?.quantity || 0) + quantity;
    if (combinedQuantity > MAX_QUANTITY) return { error: "Combined quantity exceeds the supported limit for a product line." };
    if (current) {
      current.quantity = combinedQuantity;
      if (current.purchaseWeight != null || purchaseWeight != null) {
        current.purchaseWeight = Number(current.purchaseWeight || 0) + Number(purchaseWeight || 0);
        if (current.purchaseWeight > 9999999999.99) return { error: "Combined purchase weight exceeds the supported limit." };
      }
    } else {
      merged.set(key, {
        productId: Number(item.productId),
        productUnitId: Number(item.productUnitId),
        quantity,
        unitCostCents,
        unitCost: unitCostCents / 100,
        purchaseWeight,
        lineNotes,
      });
    }
  }
  return { items: [...merged.values()] };
}

export function validateGoodsReceipt(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return "A goods receipt request is required.";
  if (!positiveId(data.supplierId)) return "A valid supplier is required.";
  const normalized = normalizeReceiptItems(data);
  if (normalized.error) return normalized.error;
  if (data.status !== undefined) return "Receiving status is assigned by the server and cannot be supplied by the client.";
  if (data.receivedDate != null && data.receivedDate !== "" && !normalizeReceivedDate(data.receivedDate)) return "Receiving date must be a valid date and time.";
  if (data.notes != null && (typeof data.notes !== "string" || data.notes.trim().length > 500)) return "Notes must be 500 characters or fewer.";
  if (typeof data.cargoGateName !== "string" || !data.cargoGateName.trim() || data.cargoGateName.trim().length > 150) return "Cargo gate name is required and must be 150 characters or fewer.";
  if (data.cargoGateReference != null && (typeof data.cargoGateReference !== "string" || data.cargoGateReference.trim().length > 100)) return "Cargo gate reference must be 100 characters or fewer.";
  if (!normalizeReceivedDate(data.cargoArrivalDate)) return "Cargo arrival date must be valid.";
  if (!validTransportationMethods.includes(data.transportationMethod)) return "Select Shop Own Vehicle or Cargo Gate Service.";
  if (data.transportationDate != null && data.transportationDate !== "" && !normalizeReceivedDate(data.transportationDate)) return "Transportation date must be valid.";
  if (data.transportationCost != null && data.transportationCost !== "") {
    const cost = Number(data.transportationCost);
    if (!Number.isFinite(cost) || cost < 0 || cost > 9999999999.99 || Math.abs(cost * 100 - Math.round(cost * 100)) > 0.000001) return "Transportation cost must be non-negative and use no more than two decimal places.";
  }
  if (data.vehicleInformation != null && (typeof data.vehicleInformation !== "string" || data.vehicleInformation.trim().length > 255)) return "Vehicle information must be 255 characters or fewer.";
  if (data.transportationNotes != null && (typeof data.transportationNotes !== "string" || data.transportationNotes.trim().length > 500)) return "Transportation notes must be 500 characters or fewer.";
  return null;
}

export function validateReceiptAllocation(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return { status: 400, message: "An allocation request is required." };
  if (!positiveId(data.productId)) return { status: 400, message: "A valid product is required." };
  const quantity = Number(data.quantity);
  if (!Number.isInteger(quantity) || quantity <= 0 || quantity > MAX_QUANTITY) return { status: 400, message: "Quantity must be a positive whole number." };
  if (typeof data.destinationType !== "string" || !data.destinationType.trim()) return { status: 400, message: "A destination type is required." };
  const destinationType = data.destinationType.trim().toLowerCase();
  if (!["warehouse", "customer"].includes(destinationType)) return { status: 400, message: "Destination type must be Warehouse or Customer." };
  if (destinationType === "customer") {
    return {
      status: 409,
      code: "DIRECT_DELIVERY_NOT_INTEGRATED",
      message: "Direct customer delivery is unavailable until it can be linked to a sale or existing order and delivery record. No allocation was saved.",
    };
  }
  if (!positiveId(data.warehouseId)) return { status: 400, message: "A valid warehouse is required." };
  return null;
}

export async function listGoodsReceipts(req, res, next) {
  try {
    const { status, search = "" } = req.query;
    if (typeof search !== "string") return res.status(400).json({ message: "Search must be a string." });
    if (search.length > 100) return res.status(400).json({ message: "Search must be 100 characters or fewer." });
    const conditions = [];
    const values = [];
    if (status) {
      if (!validStatuses.includes(status)) return res.status(400).json({ message: "Invalid status filter." });
      conditions.push("gr.status = ?");
      values.push(status);
    }
    if (search.trim()) {
      conditions.push("(s.supplierName LIKE ? OR p.productName LIKE ?)");
      values.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const selectReceipts = (schema) => {
      const withBatches = schema !== "legacy";
      const withCargo = schema === "modern";
      return `SELECT gr.receiptId, ${withBatches ? "gr.batchId" : "NULL AS batchId"}, gr.supplierId, s.supplierName, gr.productId, p.productName,
              gr.quantity, pu.unitName AS purchaseUnit, gr.purchaseWeight, gr.unitCost, gr.receivedDate, gr.status,
              gr.receivedBy, u.username AS receivedByName, gr.quantity * gr.unitCost AS lineSubtotal,
              ${withCargo ? "COALESCE(gr.expectedQuantity, gr.quantity)" : "gr.quantity"} * gr.unitCost AS expectedLineSubtotal,
              ${withBatches ? "gb.notes" : "NULL"} AS batchNotes,
              ${withCargo ? "gb.cargoGateName, gb.cargoGateReference, gb.cargoArrivalDate, gb.transportationMethod, gb.transportationDate, gb.transportationCost, gb.vehicleInformation, gb.transportationNotes, gb.shopArrivalDate, gb.receivingStatus, gb.confirmedBy, gb.confirmedAt, gr.expectedQuantity, gr.lineNotes" : "NULL AS cargoGateName, NULL AS cargoGateReference, NULL AS cargoArrivalDate, NULL AS transportationMethod, NULL AS transportationDate, NULL AS transportationCost, NULL AS vehicleInformation, NULL AS transportationNotes, NULL AS shopArrivalDate, 'Received' AS receivingStatus, NULL AS confirmedBy, NULL AS confirmedAt, gr.quantity AS expectedQuantity, NULL AS lineNotes"}
       FROM goods_receipt gr
       ${withBatches ? "LEFT JOIN goods_receipt_batch gb ON gb.batchId = gr.batchId" : ""}
       JOIN supplier s ON s.supplierId = gr.supplierId
       JOIN product p ON p.productId = gr.productId
       JOIN product_unit pu ON pu.productUnitId = gr.productUnitId
       JOIN user u ON u.userId = gr.receivedBy
       ${where}
       ORDER BY gr.receivedDate DESC, gr.receiptId DESC`;
    };
    let receipts;
    try {
      [receipts] = await pool.execute(selectReceipts("modern"), values);
    } catch (error) {
      if (isMissingCargoTrackingSchema(error)) {
        try {
          [receipts] = await pool.execute(selectReceipts("batch"), values);
        } catch (batchError) {
          if (!isMissingReceiptBatchSchema(batchError)) throw batchError;
          [receipts] = await pool.execute(selectReceipts("legacy"), values);
        }
      } else if (isMissingReceiptBatchSchema(error)) {
        [receipts] = await pool.execute(selectReceipts("legacy"), values);
      } else throw error;
    }
    const batchesById = new Map();
    for (const line of receipts) {
      const groupKey = line.batchId == null ? `legacy-${line.receiptId}` : `batch-${line.batchId}`;
      let batch = batchesById.get(groupKey);
      if (!batch) {
        const referenceId = line.batchId ?? line.receiptId;
        batch = {
          batchId: line.batchId,
          receiptReference: `GR-${String(referenceId).padStart(6, "0")}`,
          supplierId: line.supplierId,
          supplierName: line.supplierName,
          receivedDate: line.receivedDate,
          receivedBy: line.receivedBy,
          receivedByName: line.receivedByName,
          notes: line.batchNotes || null,
          cargoGateName: line.cargoGateName,
          cargoGateReference: line.cargoGateReference,
          cargoArrivalDate: line.cargoArrivalDate,
          transportationMethod: line.transportationMethod,
          transportationDate: line.transportationDate,
          transportationCost: line.transportationCost,
          vehicleInformation: line.vehicleInformation,
          transportationNotes: line.transportationNotes,
          shopArrivalDate: line.shopArrivalDate,
          receivingStatus: line.receivingStatus || "Received",
          confirmedBy: line.confirmedBy,
          confirmedAt: line.confirmedAt,
          expectedQuantity: line.expectedQuantity,
          lines: [],
          totalProducts: 0,
          grandTotal: 0,
          statuses: new Set(),
        };
        batchesById.set(groupKey, batch);
      }
      batch.lines.push(line);
      batch.totalProducts += 1;
      batch.grandTotal += Math.round(Number(line.expectedLineSubtotal) * 100) / 100;
      batch.statuses.add(line.status);
    }
    const batches = [...batchesById.values()].map((batch) => ({
      ...batch,
      status: batch.statuses.size === 1 ? [...batch.statuses][0] : "Partially Allocated",
      statuses: undefined,
      grandTotal: Math.round(batch.grandTotal * 100) / 100,
    }));
    return res.json({ receipts, batches });
  } catch (error) {
    return next(error);
  }
}

export async function getGoodsReceipt(req, res, next) {
  try {
    const receiptId = positiveId(req.params.id);
    if (!receiptId) return res.status(400).json({ message: "Invalid receipt identifier." });
    let selectedLine;
    try {
      [[selectedLine]] = await pool.execute("SELECT receiptId, batchId FROM goods_receipt WHERE receiptId = ?", [receiptId]);
    } catch (error) {
      if (!isMissingReceiptBatchSchema(error)) throw error;
      [[selectedLine]] = await pool.execute("SELECT receiptId, NULL AS batchId FROM goods_receipt WHERE receiptId = ?", [receiptId]);
    }
    if (!selectedLine) return res.status(404).json({ message: "Goods receipt not found." });
    const lineCondition = selectedLine.batchId == null ? "gr.receiptId = ?" : "gr.batchId = ?";
    const lineParameter = selectedLine.batchId ?? receiptId;
    const lineSql = (schema) => `SELECT gr.receiptId, gr.supplierId, s.supplierName, gr.productId, p.productName,
              ${selectedLine.batchId == null ? "NULL AS batchId" : "gr.batchId"}, gr.quantity,
              ${schema === "modern" ? "gr.expectedQuantity, gr.lineNotes" : "gr.quantity AS expectedQuantity, NULL AS lineNotes"},
              pu.unitName AS purchaseUnit, gr.purchaseWeight, gr.unitCost,
              gr.quantity * gr.unitCost AS lineSubtotal, gr.receivedDate, gr.status,
              ${schema === "modern" ? "COALESCE(gr.expectedQuantity, gr.quantity)" : "gr.quantity"} * gr.unitCost AS expectedLineSubtotal,
              gr.receivedBy, u.username AS receivedByName, gr.productUnitId
       FROM goods_receipt gr
       JOIN supplier s ON s.supplierId = gr.supplierId
       JOIN product p ON p.productId = gr.productId
       JOIN product_unit pu ON pu.productUnitId = gr.productUnitId
       JOIN user u ON u.userId = gr.receivedBy
       WHERE ${lineCondition}
       ORDER BY gr.receiptId`;
    let receipts;
    try {
      [receipts] = await pool.execute(lineSql("modern"), [lineParameter]);
    } catch (error) {
      if (!isMissingCargoTrackingSchema(error)) throw error;
      [receipts] = await pool.execute(lineSql("legacy"), [lineParameter]);
    }
    const receiptIds = receipts.map((receipt) => receipt.receiptId);
    const placeholders = receiptIds.map(() => "?").join(", ");
    const [allocations] = await pool.execute(
      `SELECT ra.allocationId, ra.receiptId, ra.productId, p.productName, ra.destinationType,
              ra.warehouseId, w.warehouseName, ra.customerId, c.customerName,
              ra.quantity, ra.allocatedDate
       FROM receipt_allocation ra
       JOIN product p ON p.productId = ra.productId
       LEFT JOIN warehouse w ON w.warehouseId = ra.warehouseId
       LEFT JOIN customer c ON c.customerId = ra.customerId
       WHERE ra.receiptId IN (${placeholders})
       ORDER BY ra.allocatedDate DESC`,
      receiptIds,
    );
    let batchRows = [];
    let statusHistory = [];
    if (selectedLine.batchId != null) {
      try {
        [batchRows] = await pool.execute(
          `SELECT b.batchId, b.supplierId, b.receivedDate, b.notes, b.receivedBy,
                  cargoGateName, cargoGateReference, cargoArrivalDate, transportationMethod,
                  transportationDate, transportationCost, vehicleInformation, transportationNotes,
                  shopArrivalDate, receivingStatus, confirmedBy, confirmedAt,
                  confirmer.username AS confirmedByName
             FROM goods_receipt_batch b
             LEFT JOIN user confirmer ON confirmer.userId = b.confirmedBy
            WHERE b.batchId = ?`,
          [selectedLine.batchId],
        );
      } catch (error) {
        if (isMissingCargoTrackingSchema(error)) {
          [batchRows] = await pool.execute("SELECT batchId, supplierId, receivedDate, notes, receivedBy, 'Received' AS receivingStatus FROM goods_receipt_batch WHERE batchId = ?", [selectedLine.batchId]);
        } else if (!isMissingReceiptBatchSchema(error)) throw error;
      }
      try {
        [statusHistory] = await pool.execute(
          `SELECT h.statusHistoryId, h.fromStatus, h.toStatus, h.changedAt,
                  h.transportationDate, h.shopArrivalDate, h.receivedQuantities,
                  u.username AS changedByName
             FROM goods_receipt_status_history h
             JOIN user u ON u.userId = h.changedBy
            WHERE h.batchId = ? ORDER BY h.changedAt, h.statusHistoryId`,
          [selectedLine.batchId],
        );
      } catch (error) {
        if (!isMissingReceiptStatusHistorySchema(error)) throw error;
      }
    }
    const lines = receipts.map((receipt) => ({
      ...receipt,
      receivingStatus: batchRows[0]?.receivingStatus || "Received",
      allocations: allocations.filter((allocation) => Number(allocation.receiptId) === Number(receipt.receiptId)),
    }));
    const firstLine = lines.find((line) => Number(line.receiptId) === receiptId) || lines[0];
    const batch = {
      ...(batchRows[0] || {}),
      receiptReference: `GR-${String(selectedLine.batchId ?? receiptId).padStart(6, "0")}`,
      supplierId: firstLine.supplierId,
      supplierName: firstLine.supplierName,
      receivedDate: batchRows[0]?.receivedDate || firstLine.receivedDate,
      receivedBy: batchRows[0]?.receivedBy || firstLine.receivedBy,
      receivedByName: firstLine.receivedByName,
      notes: batchRows[0]?.notes || null,
      cargoGateName: batchRows[0]?.cargoGateName || null,
      cargoGateReference: batchRows[0]?.cargoGateReference || null,
      cargoArrivalDate: batchRows[0]?.cargoArrivalDate || null,
      transportationMethod: batchRows[0]?.transportationMethod || null,
      transportationDate: batchRows[0]?.transportationDate || null,
      transportationCost: batchRows[0]?.transportationCost ?? null,
      vehicleInformation: batchRows[0]?.vehicleInformation || null,
      transportationNotes: batchRows[0]?.transportationNotes || null,
      shopArrivalDate: batchRows[0]?.shopArrivalDate || null,
      receivingStatus: batchRows[0]?.receivingStatus || "Received",
      confirmedByName: batchRows[0]?.confirmedByName || null,
      confirmedAt: batchRows[0]?.confirmedAt || null,
      statusHistory,
      lines,
      totalProducts: lines.length,
      grandTotal: Math.round(lines.reduce((sum, line) => sum + Number(line.expectedLineSubtotal), 0) * 100) / 100,
      status: new Set(lines.map((line) => line.status)).size === 1 ? lines[0].status : "Partially Allocated",
    };
    return res.json({ receipt: firstLine, batch, lines });
  } catch (error) {
    return next(error);
  }
}

export async function updateGoodsReceiptStatus(req, res, next) {
  const receiptId = positiveId(req.params.id);
  if (!receiptId) return res.status(400).json({ message: "Invalid receipt identifier." });
  const { status, shopArrivalDate } = req.body || {};
  if (!validReceivingStatuses.includes(status)) return res.status(400).json({ message: "Choose a valid receiving status." });
  if (status === "Partially Received" || status === "Received") {
    if (!normalizeReceivedDate(shopArrivalDate)) return res.status(400).json({ message: "Actual shop arrival date is required to confirm received goods." });
    if (!Array.isArray(req.body.items)) return res.status(400).json({ message: "Confirm the received quantity for every product line." });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[receiptLine]] = await connection.execute(
      "SELECT receiptId, batchId FROM goods_receipt WHERE receiptId = ? FOR UPDATE",
      [receiptId],
    );
    if (!receiptLine) {
      await connection.rollback();
      return res.status(404).json({ message: "Goods receipt not found." });
    }
    if (!receiptLine.batchId) {
      await connection.rollback();
      return res.status(409).json({ message: "Legacy receipts do not have cargo tracking. Create a new tracked receipt to use this workflow." });
    }
    let batch;
    try {
      [[batch]] = await connection.execute(
        "SELECT batchId, receivingStatus FROM goods_receipt_batch WHERE batchId = ? FOR UPDATE",
        [receiptLine.batchId],
      );
    } catch (error) {
      if (isMissingCargoTrackingSchema(error)) {
        await connection.rollback();
        return res.status(503).json({ message: "Cargo tracking schema is not installed. Apply migration 0012_goods_receipt_cargo_tracking.sql to the intended database." });
      }
      throw error;
    }
    if (!batch) {
      await connection.rollback();
      return res.status(404).json({ message: "Goods receipt batch not found." });
    }

    const current = batch.receivingStatus;
    if (!isValidReceivingTransition(current, status)) {
      await connection.rollback();
      return res.status(409).json({ message: `Cannot change receiving status from ${current} to ${status}.` });
    }

    const now = new Date().toISOString().slice(0, 19).replace("T", " ");
    if (status === "In Transit") {
      const transportDate = req.body.transportationDate
        ? normalizeReceivedDate(req.body.transportationDate)
        : now;
      if (!transportDate) {
        await connection.rollback();
        return res.status(400).json({ message: "Transportation date must be valid." });
      }
      await connection.execute(
        "UPDATE goods_receipt_batch SET receivingStatus = 'In Transit', transportationDate = ? WHERE batchId = ?",
        [transportDate, receiptLine.batchId],
      );
      await connection.execute(
        `INSERT INTO goods_receipt_status_history
          (batchId, fromStatus, toStatus, changedBy, changedAt, transportationDate)
         VALUES (?, ?, 'In Transit', ?, ?, ?)`,
        [receiptLine.batchId, current, req.user.userId, now, transportDate],
      );
    } else {
      const [lines] = await connection.execute(
        `SELECT receiptId, COALESCE(expectedQuantity, quantity) AS expectedQuantity, quantity
           FROM goods_receipt WHERE batchId = ? ORDER BY receiptId FOR UPDATE`,
        [receiptLine.batchId],
      );
      const validatedQuantities = validateReceivedLineQuantities(lines, req.body.items, status);
      if (validatedQuantities.error) {
        await connection.rollback();
        const conflict = /cannot be reduced|additional goods/.test(validatedQuantities.error);
        return res.status(conflict ? 409 : 400).json({ message: validatedQuantities.error });
      }
      for (const item of validatedQuantities.updates) {
        const [[allocated]] = await connection.execute(
          "SELECT COALESCE(SUM(quantity), 0) AS quantity FROM receipt_allocation WHERE receiptId = ?",
          [item.id],
        );
        if (item.received < Number(allocated.quantity)) {
          await connection.rollback();
          return res.status(409).json({ message: "Received quantity cannot be lower than quantities already allocated to warehouses." });
        }
      }

      const arrivedAt = normalizeReceivedDate(shopArrivalDate);
      for (const item of validatedQuantities.updates) {
        const [[allocation]] = await connection.execute(
          "SELECT COALESCE(SUM(quantity), 0) AS quantity FROM receipt_allocation WHERE receiptId = ?",
          [item.id],
        );
        const lineStatus = item.received > 0 && Number(allocation.quantity) === item.received ? "Allocated" : "Received";
        await connection.execute(
          "UPDATE goods_receipt SET quantity = ?, receivedDate = ?, status = ?, updatedBy = ? WHERE receiptId = ?",
          [item.received, arrivedAt, lineStatus, req.user.userId, item.id],
        );
      }
      await connection.execute(
        `UPDATE goods_receipt_batch
            SET receivingStatus = ?, shopArrivalDate = ?, confirmedBy = ?, confirmedAt = ?
          WHERE batchId = ?`,
        [status, arrivedAt, req.user.userId, now, receiptLine.batchId],
      );
      await connection.execute(
        `INSERT INTO goods_receipt_status_history
          (batchId, fromStatus, toStatus, changedBy, changedAt, shopArrivalDate, receivedQuantities)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [receiptLine.batchId, current, status, req.user.userId, now, arrivedAt,
          JSON.stringify(validatedQuantities.updates.map(({ id, received }) => ({ receiptId: id, receivedQuantity: received })))],
      );
    }
    await connection.commit();
    return res.json({ batchId: receiptLine.batchId, receivingStatus: status });
  } catch (error) {
    await connection.rollback();
    if (isMissingReceiptStatusHistorySchema(error)) {
      return res.status(503).json({ message: "Receiving status history schema is not installed. Apply migration 0013_goods_receipt_status_history.sql to the intended database." });
    }
    if (["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(error.code)) {
      error.statusCode = 503;
      error.message = "The receiving status update was rolled back because of database contention. Retry the action.";
    }
    return next(error);
  } finally {
    connection.release();
  }
}

export async function createGoodsReceipt(req, res, next) {
  const idempotencyKey = req.get("Idempotency-Key");
  if (!isValidIdempotencyKey(idempotencyKey)) {
    return res.status(400).json({ message: "A valid Idempotency-Key header is required." });
  }
  const data = req.body;
  const message = validateGoodsReceipt(data);
  if (message) return res.status(400).json({ message });

  const normalizedItems = normalizeReceiptItems(data).items;
  const normalizedRequest = {
    supplierId: Number(data.supplierId),
    receivedDate: normalizeReceivedDate(data.receivedDate || data.cargoArrivalDate),
    notes: data.notes?.trim() || null,
    cargoGateName: data.cargoGateName.trim(),
    cargoGateReference: data.cargoGateReference?.trim() || null,
    cargoArrivalDate: normalizeReceivedDate(data.cargoArrivalDate),
    transportationMethod: data.transportationMethod,
    transportationDate: normalizeReceivedDate(data.transportationDate),
    transportationCost: data.transportationCost !== "" && data.transportationCost != null ? Number(data.transportationCost) : null,
    vehicleInformation: data.vehicleInformation?.trim() || null,
    transportationNotes: data.transportationNotes?.trim() || null,
    items: normalizedItems.map(({ productId, productUnitId, quantity, unitCostCents, purchaseWeight, lineNotes }) => ({
      productId, productUnitId, quantity, unitCostCents, purchaseWeight, lineNotes,
    })),
  };
  const requestHash = hashLogicalRequest(normalizedRequest);
  const connection = await pool.getConnection();
  let transactionStarted = false;
  try {
    await connection.beginTransaction();
    transactionStarted = true;

    try {
      await connection.execute(
        `INSERT INTO goods_receipt_idempotency (userId, idempotencyKey, requestHash)
         VALUES (?, ?, ?)`,
        [req.user.userId, idempotencyKey, requestHash],
      );
    } catch (error) {
      if (error.code !== "ER_DUP_ENTRY") throw error;
      await connection.rollback();
      transactionStarted = false;
      const [[previous]] = await connection.execute(
        `SELECT requestHash, responseStatus, responseBody
           FROM goods_receipt_idempotency WHERE userId = ? AND idempotencyKey = ?`,
        [req.user.userId, idempotencyKey],
      );
      if (!previous) throw error;
      if (previous.requestHash !== requestHash) {
        return res.status(409).json({ message: "This Idempotency-Key was already used with a different goods receipt request." });
      }
      if (!previous.responseStatus || !previous.responseBody) {
        return res.status(503).json({ message: "The original goods receipt result is not available yet. Retry with the same Idempotency-Key." });
      }
      const responseBody = typeof previous.responseBody === "string"
        ? JSON.parse(previous.responseBody)
        : previous.responseBody;
      res.set("Idempotency-Replayed", "true");
      return res.status(Number(previous.responseStatus)).json(responseBody);
    }

    const [supplierCheck] = await connection.execute(
      "SELECT supplierId FROM supplier WHERE supplierId = ? AND status = 'Active'",
      [normalizedRequest.supplierId],
    );
    if (!supplierCheck[0]) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(400).json({ message: "The selected supplier is not active." });
    }

    for (const item of normalizedItems) {
      const [productCheck] = await connection.execute(
        "SELECT productId FROM product WHERE productId = ? AND status = 'Active' FOR UPDATE",
        [item.productId],
      );
      if (!productCheck[0]) {
        await connection.rollback();
        transactionStarted = false;
        return res.status(400).json({ message: "A selected product is not active." });
      }

      const [unitCheck] = await connection.execute(
        "SELECT productUnitId FROM product_unit WHERE productUnitId = ? AND productId = ? AND isPurchaseUnit = 1 AND status = 'Active' FOR UPDATE",
        [item.productUnitId, item.productId],
      );
      if (!unitCheck[0]) {
        await connection.rollback();
        transactionStarted = false;
        return res.status(400).json({ message: "A selected unit is not configured as an active purchase unit for its product." });
      }
    }

    const batchDate = normalizedRequest.receivedDate;
    const [batchResult] = await connection.execute(
      `INSERT INTO goods_receipt_batch
        (supplierId, receivedDate, notes, receivedBy, cargoGateName, cargoGateReference, cargoArrivalDate,
         transportationMethod, transportationDate, transportationCost, vehicleInformation, transportationNotes, receivingStatus)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [normalizedRequest.supplierId, batchDate, normalizedRequest.notes, req.user.userId,
        normalizedRequest.cargoGateName, normalizedRequest.cargoGateReference, normalizedRequest.cargoArrivalDate,
        normalizedRequest.transportationMethod, normalizedRequest.transportationDate, normalizedRequest.transportationCost,
        normalizedRequest.vehicleInformation, normalizedRequest.transportationNotes,
        "Awaiting Collection"],
    );

    for (const item of normalizedItems) {
      const stockSnapshot = await resolveInventoryQuantity(connection, item);
      await connection.execute(
        `INSERT INTO goods_receipt
          (batchId, supplierId, productId, productUnitId, inventoryUnitId, inventoryUnitsPerUnit, inventoryTrackingStatus,
           quantity, expectedQuantity, lineNotes, purchaseWeight, unitCost, receivedDate, status, receivedBy, updatedBy)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Received', ?, ?)`,
        [batchResult.insertId, normalizedRequest.supplierId, item.productId, item.productUnitId,
          stockSnapshot.inventoryUnitId, stockSnapshot.inventoryUnitsPerUnit, stockSnapshot.trackingStatus,
          0, item.quantity, item.lineNotes, item.purchaseWeight, item.unitCost, batchDate, req.user.userId, req.user.userId],
      );
    }

    const [receiptRows] = await connection.execute(
      `SELECT gr.receiptId, gr.batchId, gr.supplierId, s.supplierName, gr.productId, p.productName,
              gr.productUnitId, gr.quantity, gr.expectedQuantity, gr.lineNotes, pu.unitName AS purchaseUnit, gr.purchaseWeight, gr.unitCost,
              gr.quantity * gr.unitCost AS lineSubtotal, COALESCE(gr.expectedQuantity, gr.quantity) * gr.unitCost AS expectedLineSubtotal,
              gr.receivedDate, gr.status, gr.receivedBy,
              u.username AS receivedByName
       FROM goods_receipt gr
       JOIN supplier s ON s.supplierId = gr.supplierId
       JOIN product p ON p.productId = gr.productId
       JOIN product_unit pu ON pu.productUnitId = gr.productUnitId
       JOIN user u ON u.userId = gr.receivedBy
       WHERE gr.batchId = ? ORDER BY gr.receiptId`,
      [batchResult.insertId],
    );
    const batch = {
      batchId: batchResult.insertId,
      receiptReference: `GR-${String(batchResult.insertId).padStart(6, "0")}`,
      supplierId: normalizedRequest.supplierId,
      supplierName: receiptRows[0].supplierName,
      receivedDate: batchDate,
      receivedBy: req.user.userId,
      receivedByName: receiptRows[0].receivedByName,
      notes: normalizedRequest.notes,
      cargoGateName: normalizedRequest.cargoGateName,
      cargoGateReference: normalizedRequest.cargoGateReference,
      cargoArrivalDate: normalizedRequest.cargoArrivalDate,
      transportationMethod: normalizedRequest.transportationMethod,
      transportationDate: normalizedRequest.transportationDate,
      transportationCost: normalizedRequest.transportationCost,
      vehicleInformation: normalizedRequest.vehicleInformation,
      transportationNotes: normalizedRequest.transportationNotes,
      receivingStatus: "Awaiting Collection",
      totalProducts: receiptRows.length,
      grandTotal: Math.round(receiptRows.reduce((sum, line) => sum + Number(line.expectedLineSubtotal), 0) * 100) / 100,
      status: "Received",
    };
    const responseBody = { receipt: receiptRows[0], batch, receipts: receiptRows };
    await connection.execute(
      `UPDATE goods_receipt_idempotency
          SET receiptId = ?, responseStatus = 201, responseBody = ?
        WHERE userId = ? AND idempotencyKey = ? AND requestHash = ?`,
      [receiptRows[0].receiptId, JSON.stringify(responseBody), req.user.userId, idempotencyKey, requestHash],
    );
    await connection.commit();
    transactionStarted = false;
    return res.status(201).json(responseBody);
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    if (["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(error.code)) {
      error.statusCode = 503;
      error.message = "The goods receipt was rolled back because of database contention. Retry with the same Idempotency-Key.";
    }
    return next(error);
  } finally {
    connection.release();
  }
}

export async function createReceiptAllocation(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const receiptId = positiveId(req.params.id);
    if (!receiptId) return res.status(400).json({ message: "Invalid receipt identifier." });

    const data = req.body;
    const allocationError = validateReceiptAllocation(data);
    if (allocationError) return res.status(allocationError.status).json({ code: allocationError.code, message: allocationError.message });
    const quantity = Number(data.quantity);
    const destinationType = data.destinationType.trim().toLowerCase();

    await connection.beginTransaction();
    let receipt;
    try {
      [[receipt]] = await connection.execute(
        "SELECT receiptId, batchId, productId, productUnitId, inventoryUnitId, inventoryUnitsPerUnit, inventoryTrackingStatus, quantity, status FROM goods_receipt WHERE receiptId = ? FOR UPDATE",
        [receiptId],
      );
    } catch (error) {
      if (!isMissingReceiptBatchSchema(error)) throw error;
      [[receipt]] = await connection.execute(
        "SELECT receiptId, NULL AS batchId, productId, productUnitId, inventoryUnitId, inventoryUnitsPerUnit, inventoryTrackingStatus, quantity, status FROM goods_receipt WHERE receiptId = ? FOR UPDATE",
        [receiptId],
      );
    }
    if (!receipt) {
      await connection.rollback();
      return res.status(404).json({ message: "Goods receipt not found." });
    }
    if (receipt.batchId != null) {
      let batch;
      try {
        [[batch]] = await connection.execute(
          "SELECT receivingStatus FROM goods_receipt_batch WHERE batchId = ? FOR UPDATE",
          [receipt.batchId],
        );
      } catch (error) {
        if (!isMissingCargoTrackingSchema(error)) throw error;
        batch = { receivingStatus: "Received" };
      }
      if (!batch || !["Received", "Partially Received"].includes(batch.receivingStatus)) {
        await connection.rollback();
        return res.status(409).json({ message: "Warehouse allocation is allowed only after goods have physically arrived and been confirmed at the shop." });
      }
    }
    const key = req.get("Idempotency-Key");
    if (!isValidIdempotencyKey(key)) {
      await connection.rollback();
      return res.status(400).json({ message: "A valid Idempotency-Key header is required." });
    }
    const requestHash = hashLogicalRequest({ receiptId, ...data });
    const [[previous]] = await connection.execute(
      "SELECT allocationId, productId, destinationType, quantity, requestHash FROM receipt_allocation WHERE receiptId = ? AND requestKey = ? FOR UPDATE",
      [receiptId, key],
    );
    if (previous) {
      await connection.rollback();
      if (previous.requestHash !== requestHash) {
        return res.status(409).json({ message: "This Idempotency-Key was already used with a different receipt allocation." });
      }
      res.set("Idempotency-Replayed", "true");
      return res.status(201).json({ allocationId: previous.allocationId, receiptId, productId: previous.productId, destinationType: previous.destinationType, quantity: Number(previous.quantity) });
    }
    if (receipt.status !== "Received") {
      await connection.rollback();
      return res.status(400).json({ message: "Only receipts in Received status can be allocated." });
    }
    const productId = Number(data.productId);
    if (productId !== Number(receipt.productId)) {
      await connection.rollback();
      return res.status(400).json({ message: "Product does not match the receipt." });
    }
    const [[allocated]] = await connection.execute(
      "SELECT COALESCE(SUM(quantity), 0) AS allocated FROM receipt_allocation WHERE receiptId = ?",
      [receiptId],
    );
    const remaining = Number(receipt.quantity) - Number(allocated.allocated);
    if (quantity > remaining) {
      await connection.rollback();
      return res.status(400).json({ message: "Allocation quantity exceeds the remaining receipt quantity." });
    }

    if (destinationType === "warehouse") {
      if (receipt.inventoryTrackingStatus === "Untracked") {
        await connection.rollback();
        return res.status(409).json({ message: "This receipt belongs to an untracked product and cannot be added to warehouse inventory." });
      }
      const [whCheck] = await connection.execute(
        "SELECT warehouseId FROM warehouse WHERE warehouseId = ? AND status = 'Active'",
        [data.warehouseId],
      );
      if (!whCheck[0]) {
        await connection.rollback();
        return res.status(400).json({ message: "The selected warehouse is not active." });
      }

      const [existingInv] = await connection.execute(
        "SELECT inventoryId FROM inventory WHERE productId = ? AND warehouseId = ? AND productUnitId = ?",
        [productId, data.warehouseId, receipt.productUnitId],
      );

      const movementType = existingInv[0] ? "Transfer In" : "Purchase";

      await addStock(connection, {
        productId: productId,
        productUnitId: receipt.productUnitId,
        warehouseId: data.warehouseId,
        quantity,
        inventoryUnitId: receipt.inventoryUnitId,
        inventoryUnitsPerUnit: receipt.inventoryUnitsPerUnit,
        inventoryTrackingStatus: receipt.inventoryTrackingStatus,
        inventoryQuantity: Number(quantity) * Number(receipt.inventoryUnitsPerUnit || 1),
        movementType,
        reason: `Allocated from receipt #${receiptId}`,
        createdBy: req.user.userId,
      });
    }

    const [result] = await connection.execute(
      `INSERT INTO receipt_allocation
        (receiptId, productId, destinationType, warehouseId, customerId, quantity, allocatedDate, allocatedBy, requestKey, requestHash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [receiptId, productId, data.destinationType, data.warehouseId || null, data.customerId || null, quantity, new Date().toISOString().slice(0, 19).replace('T', ' '), req.user.userId, key, requestHash],
    );

    const fullyAllocated = quantity === remaining;
    if (fullyAllocated) await connection.execute("UPDATE goods_receipt SET status = 'Allocated', updatedBy = ? WHERE receiptId = ?", [req.user.userId, receiptId]);
    await connection.commit();
    return res.status(201).json({ allocationId: result.insertId, receiptId, productId, destinationType: data.destinationType, quantity });
  } catch (error) {
    await connection.rollback();
    if (["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(error.code)) {
      error.statusCode = 503;
      error.message = "The receipt allocation was rolled back because of database contention. Retry with the same Idempotency-Key.";
    }
    return next(error);
  } finally {
    connection.release();
  }
}

export { validStatuses };
