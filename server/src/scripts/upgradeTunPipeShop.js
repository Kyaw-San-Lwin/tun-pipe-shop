import "dotenv/config";
import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationDirectory = resolve(__dirname, "../../../database/migrations");

function checksum(content) {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

async function hasColumn(connection, table, column) {
  const [rows] = await connection.execute(
    "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
    [table, column]
  );
  return rows.length > 0;
}

async function hasTable(connection, table) {
  const [rows] = await connection.execute(
    "SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
    [table]
  );
  return rows.length > 0;
}

export async function upgradeTunPipeShop(targetDb) {
  console.log(`Starting upgrade for database: ${targetDb}`);

  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: targetDb,
    multipleStatements: true,
  });

  try {
    const [[dbCheck]] = await connection.query("SELECT DATABASE() AS currentDb");
    if (dbCheck.currentDb !== targetDb) {
      throw new Error(`Connected to ${dbCheck.currentDb}, expected ${targetDb}`);
    }

    // 1. Snapshot row counts before upgrade to verify zero data loss
    const [existingTables] = await connection.query(
      "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'"
    );
    const beforeCounts = new Map();
    for (const { TABLE_NAME } of existingTables) {
      const [[{ cnt }]] = await connection.query(`SELECT COUNT(*) AS cnt FROM \`${TABLE_NAME}\``);
      beforeCounts.set(TABLE_NAME, cnt);
    }
    console.log(`Pre-upgrade verification: captured row counts for ${beforeCounts.size} tables.`);

    // 2. Create goods_receipt_batch if missing
    if (!(await hasTable(connection, "goods_receipt_batch"))) {
      console.log("Creating table: goods_receipt_batch");
      await connection.query(`
        CREATE TABLE goods_receipt_batch (
          batchId INT UNSIGNED NOT NULL AUTO_INCREMENT,
          supplierId INT NOT NULL,
          cargoGateName VARCHAR(150) NULL,
          cargoGateReference VARCHAR(100) NULL,
          cargoArrivalDate DATETIME NULL,
          transportationMethod ENUM('Shop Own Vehicle', 'Cargo Gate Service') NULL,
          transportationDate DATETIME NULL,
          transportationCost DECIMAL(12,2) NULL,
          vehicleInformation VARCHAR(255) NULL,
          transportationNotes VARCHAR(500) NULL,
          shopArrivalDate DATETIME NULL,
          receivingStatus ENUM('Awaiting Collection', 'In Transit', 'Partially Received', 'Received') NOT NULL DEFAULT 'Received',
          confirmedBy INT NULL,
          confirmedAt DATETIME NULL,
          receivedDate DATETIME NOT NULL,
          notes VARCHAR(500) NULL,
          receivedBy INT NOT NULL,
          createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (batchId),
          KEY idx_goods_receipt_batch_supplier_date (supplierId, receivedDate),
          KEY idx_goods_receipt_batch_status_date (receivingStatus, cargoArrivalDate),
          CONSTRAINT fk_goods_receipt_batch_supplier FOREIGN KEY (supplierId) REFERENCES supplier(supplierId),
          CONSTRAINT fk_goods_receipt_batch_received_by FOREIGN KEY (receivedBy) REFERENCES \`user\`(userId),
          CONSTRAINT fk_goods_receipt_batch_confirmed_by FOREIGN KEY (confirmedBy) REFERENCES \`user\`(userId)
        ) ENGINE=InnoDB;
      `);
    }

    // 3. Alter goods_receipt
    if (!(await hasColumn(connection, "goods_receipt", "batchId"))) {
      console.log("Adding column goods_receipt.batchId");
      await connection.query(`
        ALTER TABLE goods_receipt
          ADD COLUMN batchId INT UNSIGNED NULL AFTER receiptId,
          ADD KEY idx_goods_receipt_batch (batchId),
          ADD CONSTRAINT fk_goods_receipt_batch FOREIGN KEY (batchId) REFERENCES goods_receipt_batch(batchId);
      `);
    }
    if (!(await hasColumn(connection, "goods_receipt", "expectedQuantity"))) {
      console.log("Adding column goods_receipt.expectedQuantity");
      await connection.query(`
        ALTER TABLE goods_receipt ADD COLUMN expectedQuantity INT UNSIGNED NULL AFTER quantity;
      `);
      await connection.query(`
        UPDATE goods_receipt SET expectedQuantity = quantity WHERE expectedQuantity IS NULL;
      `);
    }
    if (!(await hasColumn(connection, "goods_receipt", "lineNotes"))) {
      console.log("Adding column goods_receipt.lineNotes");
      await connection.query(`
        ALTER TABLE goods_receipt ADD COLUMN lineNotes VARCHAR(500) NULL AFTER expectedQuantity;
      `);
    }
    if (!(await hasColumn(connection, "goods_receipt", "createdAt"))) {
      console.log("Adding column goods_receipt.createdAt / updatedAt");
      await connection.query(`
        ALTER TABLE goods_receipt
          ADD COLUMN createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          ADD COLUMN updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;
      `);
    }

    // 4. Alter receipt_allocation
    if (!(await hasColumn(connection, "receipt_allocation", "requestKey"))) {
      console.log("Adding columns receipt_allocation.requestKey / requestHash");
      await connection.query(`
        ALTER TABLE receipt_allocation
          ADD COLUMN requestKey VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NULL,
          ADD COLUMN requestHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
          ADD UNIQUE KEY uq_receipt_allocation_request (receiptId, requestKey);
      `);
    }

    // 5. Create goods_receipt_status_history
    if (!(await hasTable(connection, "goods_receipt_status_history"))) {
      console.log("Creating table: goods_receipt_status_history");
      await connection.query(`
        CREATE TABLE goods_receipt_status_history (
          statusHistoryId BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          batchId INT UNSIGNED NOT NULL,
          fromStatus ENUM('Awaiting Collection', 'In Transit', 'Partially Received', 'Received') NOT NULL,
          toStatus ENUM('Awaiting Collection', 'In Transit', 'Partially Received', 'Received') NOT NULL,
          changedBy INT NOT NULL,
          changedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          transportationDate DATETIME NULL,
          shopArrivalDate DATETIME NULL,
          receivedQuantities JSON NULL,
          PRIMARY KEY (statusHistoryId),
          KEY idx_goods_receipt_status_history_batch_date (batchId, changedAt, statusHistoryId),
          CONSTRAINT fk_goods_receipt_status_history_batch FOREIGN KEY (batchId) REFERENCES goods_receipt_batch(batchId) ON DELETE CASCADE,
          CONSTRAINT fk_goods_receipt_status_history_user FOREIGN KEY (changedBy) REFERENCES \`user\`(userId)
        ) ENGINE=InnoDB;
      `);
    }

    // 6. Create goods_receipt_idempotency
    if (!(await hasTable(connection, "goods_receipt_idempotency"))) {
      console.log("Creating table: goods_receipt_idempotency");
      await connection.query(`
        CREATE TABLE goods_receipt_idempotency (
          userId INT NOT NULL,
          idempotencyKey VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
          requestHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
          receiptId INT NULL,
          responseStatus SMALLINT UNSIGNED NULL,
          responseBody JSON NULL,
          createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (userId, idempotencyKey),
          KEY idx_goods_receipt_idempotency_receipt (receiptId),
          CONSTRAINT fk_goods_receipt_idempotency_user FOREIGN KEY (userId) REFERENCES \`user\`(userId) ON DELETE CASCADE,
          CONSTRAINT fk_goods_receipt_idempotency_receipt FOREIGN KEY (receiptId) REFERENCES goods_receipt(receiptId)
        ) ENGINE=InnoDB;
      `);
    }

    // 7. Create sales_return_idempotency
    if (!(await hasTable(connection, "sales_return_idempotency"))) {
      console.log("Creating table: sales_return_idempotency");
      await connection.query(`
        CREATE TABLE sales_return_idempotency (
          returnRequestId BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          userId INT NOT NULL,
          idempotencyKey VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
          requestHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
          responseStatus SMALLINT UNSIGNED NULL,
          responseBody JSON NULL,
          createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (returnRequestId),
          UNIQUE KEY uq_sales_return_idempotency_user_key (userId, idempotencyKey),
          CONSTRAINT fk_sales_return_idempotency_user FOREIGN KEY (userId) REFERENCES \`user\`(userId) ON DELETE CASCADE
        ) ENGINE=InnoDB;
      `);
    }

    // 8. Alter material_issue
    if (!(await hasColumn(connection, "material_issue", "completedAt"))) {
      console.log("Adding column material_issue.completedAt");
      await connection.query(`
        ALTER TABLE material_issue ADD COLUMN completedAt DATETIME NULL AFTER updatedAt;
      `);
    }
    if (!(await hasColumn(connection, "material_issue", "completedBy"))) {
      console.log("Adding column material_issue.completedBy");
      await connection.query(`
        ALTER TABLE material_issue
          ADD COLUMN completedBy INT NULL AFTER completedAt,
          ADD CONSTRAINT fk_material_issue_completed_by FOREIGN KEY (completedBy) REFERENCES \`user\`(userId);
      `);
    }

    // 9. Alter material_issue_transaction
    const [txTypeCols] = await connection.execute(
      "SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'material_issue_transaction' AND COLUMN_NAME = 'transactionType'"
    );
    if (txTypeCols.length > 0 && !txTypeCols[0].COLUMN_TYPE.includes("'Consume'")) {
      console.log("Modifying material_issue_transaction.transactionType enum");
      await connection.query(`
        ALTER TABLE material_issue_transaction
          MODIFY COLUMN transactionType ENUM('Issue', 'Collection', 'Return', 'Consume') NOT NULL;
      `);
    }
    if (!(await hasColumn(connection, "material_issue_transaction", "inventoryUnitId"))) {
      console.log("Adding inventory snapshot columns to material_issue_transaction");
      await connection.query(`
        ALTER TABLE material_issue_transaction
          ADD COLUMN inventoryUnitId INT UNSIGNED NULL AFTER itemId,
          ADD COLUMN inventoryUnitsPerUnit DECIMAL(18,6) NULL AFTER inventoryUnitId,
          ADD COLUMN inventoryTrackingStatus VARCHAR(20) NULL AFTER inventoryUnitsPerUnit,
          ADD COLUMN inventoryQuantity DECIMAL(16,3) NULL AFTER inventoryUnitsPerUnit;
      `);
      await connection.query(`
        UPDATE material_issue_transaction mit
          JOIN material_issue_item mii ON mii.itemId = mit.itemId
           SET mit.inventoryUnitId = mii.productUnitId,
               mit.inventoryUnitsPerUnit = 1,
               mit.inventoryTrackingStatus = 'Unconfigured',
               mit.inventoryQuantity = mit.quantity
         WHERE mit.inventoryUnitId IS NULL;
      `);
    }

    // 10. Alter payment
    const [payCols] = await connection.execute(
      "SELECT IS_NULLABLE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payment' AND COLUMN_NAME = 'customerId'"
    );
    if (payCols.length > 0 && payCols[0].IS_NULLABLE === "NO") {
      console.log("Allowing NULL on payment.customerId for walk-in retail sales");
      await connection.query("ALTER TABLE payment MODIFY COLUMN customerId INT NULL;");
    }

    // 11. Fractional quantity widening
    console.log("Ensuring DECIMAL(13,3) precision for inventory, movements, and sales");
    await connection.query(`
      ALTER TABLE inventory MODIFY COLUMN quantity DECIMAL(13,3) UNSIGNED NOT NULL DEFAULT 0;
      ALTER TABLE inventory_movement MODIFY COLUMN quantityDelta DECIMAL(13,3) NOT NULL;
      ALTER TABLE inventory_movement MODIFY COLUMN quantityAfter DECIMAL(13,3) UNSIGNED NOT NULL;
      ALTER TABLE sale_item MODIFY COLUMN quantity DECIMAL(13,3) NOT NULL;
      ALTER TABLE sales_return_item MODIFY COLUMN quantity DECIMAL(13,3) NOT NULL;
    `);

    // 12. Standard audit timestamps and nullable fields
    if (!(await hasColumn(connection, "category", "createdAt"))) {
      console.log("Adding audit timestamps to category");
      await connection.query(`
        ALTER TABLE category
          ADD COLUMN createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          ADD COLUMN updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;
      `);
    }
    if (!(await hasColumn(connection, "warehouse", "createdAt"))) {
      console.log("Adding audit timestamps to warehouse");
      await connection.query(`
        ALTER TABLE warehouse
          ADD COLUMN createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          ADD COLUMN updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;
      `);
    }
    if (!(await hasColumn(connection, "payment", "createdAt"))) {
      console.log("Adding audit timestamps to payment");
      await connection.query(`
        ALTER TABLE payment
          ADD COLUMN createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          ADD COLUMN updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;
      `);
    }
    if (!(await hasColumn(connection, "sales_return", "createdAt"))) {
      console.log("Adding audit timestamps to sales_return");
      await connection.query(`
        ALTER TABLE sales_return
          ADD COLUMN createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          ADD COLUMN updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;
      `);
    }
    if (!(await hasColumn(connection, "sale", "notes"))) {
      console.log("Adding notes and audit timestamps to sale");
      await connection.query(`
        ALTER TABLE sale
          ADD COLUMN notes TEXT NULL AFTER status,
          ADD COLUMN createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          ADD COLUMN updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;
      `);
    }
    if (!(await hasColumn(connection, "delivery", "assignedTo"))) {
      console.log("Adding assignedTo and audit timestamps to delivery");
      await connection.query(`
        ALTER TABLE delivery
          ADD COLUMN assignedTo INT NULL AFTER status,
          ADD COLUMN createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          ADD COLUMN updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;
      `);
    }

    // 13. Ensure schema_migrations table and record migrations 0001 through 0015
    await connection.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(32) NOT NULL,
        migrationName VARCHAR(255) NOT NULL,
        checksum CHAR(64) NOT NULL,
        appliedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        executionMode ENUM('applied', 'adopted') NOT NULL DEFAULT 'applied',
        PRIMARY KEY (version)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
    `);

    const sqlFiles = (await readdir(migrationDirectory))
      .filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/i.test(name))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    for (const file of sqlFiles) {
      const version = file.slice(0, 4);
      const sql = await readFile(resolve(migrationDirectory, file), "utf8");
      const hash = checksum(sql);
      const [[existing]] = await connection.execute(
        "SELECT version FROM schema_migrations WHERE version = ?",
        [version]
      );
      if (!existing) {
        await connection.execute(
          "INSERT INTO schema_migrations (version, migrationName, checksum, executionMode) VALUES (?, ?, ?, 'applied')",
          [version, file, hash]
        );
        console.log(`Recorded migration ${version} (${file})`);
      }
    }

    // 14. Verification: check that NO existing row count decreased
    console.log("Validating row counts post-upgrade...");
    for (const [table, oldCount] of beforeCounts.entries()) {
      const [[{ cnt }]] = await connection.query(`SELECT COUNT(*) AS cnt FROM \`${table}\``);
      if (cnt < oldCount) {
        throw new Error(`Data loss detected in table ${table}: was ${oldCount}, now ${cnt}`);
      }
    }

    console.log(`SUCCESS: Upgrade completed cleanly for ${targetDb} with 0 errors and 0 data loss!`);
  } finally {
    await connection.end();
  }
}

async function main() {
  const targetDb = process.argv[2] || process.env.DB_NAME || "tun_pipe_shop";
  await upgradeTunPipeShop(targetDb);
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}`) {
  main().catch((err) => {
    console.error("Upgrade error:", err);
    process.exit(1);
  });
}

