import "dotenv/config";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pool from "../config/db.js";
import { verifyTrustedTarget } from "./verifyTrustedTarget.js";
import { assertNonProductionMigrationTarget } from "./migrationTarget.js";

const expectedIdentityTypes = [
  ["sale", "saleId"],
  ["sale", "userId"],
  ["sale_item", "saleItemId"],
  ["sale_item", "saleId"],
  ["sale_item", "productId"],
  ["sale_item", "productUnitId"],
  ["delivery", "deliveryId"],
  ["delivery", "saleId"],
  ["product", "productId"],
  ["product_unit", "productUnitId"],
  ["user", "userId"],
];

function fail(message) {
  throw new Error(message);
}

async function selectedDatabase(connection) {
  const [[row]] = await connection.query("SELECT DATABASE() AS databaseName");
  return row?.databaseName;
}

async function assertTargetDatabase(connection, expectedDatabase) {
  const databaseName = await selectedDatabase(connection);
  if (databaseName !== expectedDatabase) {
    fail(`Refusing delivery upgrade: selected database is ${databaseName || "none"}; expected ${expectedDatabase}.`);
  }
}

async function inspectSchema(connection) {
  const [tables] = await connection.execute(
    `SELECT TABLE_NAME AS tableName, ENGINE AS engine
       FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME IN ('sale', 'sale_item', 'delivery', 'product', 'product_unit', 'user', 'delivery_item', 'delivery_idempotency')`,
  );
  const tableMap = new Map(tables.map((row) => [row.tableName, row]));
  const [columns] = await connection.execute(
    `SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName, COLUMN_TYPE AS columnType, COLLATION_NAME AS collationName
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND ((TABLE_NAME IN ('sale', 'sale_item', 'delivery', 'product', 'product_unit', 'user'))
          OR TABLE_NAME IN ('delivery_item', 'delivery_idempotency'))`,
  );
  const columnMap = new Map(columns.map((row) => [`${row.tableName}.${row.columnName}`, row.columnType.toLowerCase()]));
  const collationMap = new Map(columns.map((row) => [`${row.tableName}.${row.columnName}`, row.collationName?.toLowerCase() || null]));
  const [indexes] = await connection.execute(
    `SELECT TABLE_NAME AS tableName, INDEX_NAME AS indexName, SEQ_IN_INDEX AS sequence, COLUMN_NAME AS columnName
       FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME IN ('sale_item', 'delivery', 'delivery_item', 'delivery_idempotency')
      ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX`,
  );
  const indexMap = new Map();
  for (const index of indexes) {
    const key = `${index.tableName}.${index.indexName}`;
    if (!indexMap.has(key)) indexMap.set(key, []);
    indexMap.get(key).push(index.columnName);
  }
  const [foreignKeys] = await connection.execute(
    `SELECT TABLE_NAME AS tableName, CONSTRAINT_NAME AS constraintName
       FROM information_schema.REFERENTIAL_CONSTRAINTS
      WHERE CONSTRAINT_SCHEMA = DATABASE()
        AND TABLE_NAME IN ('delivery_item', 'delivery_idempotency')`,
  );
  const foreignKeyNames = new Set(foreignKeys.map((row) => `${row.tableName}.${row.constraintName}`));
  return { tableMap, columnMap, collationMap, indexMap, foreignKeyNames };
}

function requireIntIdColumns(schema) {
  for (const [table, column] of expectedIdentityTypes) {
    if (!["int", "int unsigned"].includes(schema.columnMap.get(`${table}.${column}`))) {
      fail(`Refusing delivery upgrade: ${table}.${column} must be INT or INT UNSIGNED.`);
    }
  }
  for (const table of ["sale", "sale_item", "delivery", "product", "product_unit", "user"]) {
    if (schema.tableMap.get(table)?.engine !== "InnoDB") {
      fail(`Refusing delivery upgrade: ${table} must use InnoDB.`);
    }
  }
  const quantityType = schema.columnMap.get("delivery.deliveredQuantity");
  if (!["int", "decimal(13,3) unsigned"].includes(quantityType)) {
    fail(`Refusing delivery upgrade: unexpected delivery.deliveredQuantity type ${quantityType || "missing"}.`);
  }
  if (!schema.columnMap.has("sale_item.quantity")) fail("Refusing delivery upgrade: sale_item.quantity is missing.");
  const matchingIdentityPairs = [
    [["sale", "saleId"], ["delivery", "saleId"]],
    [["sale", "saleId"], ["sale_item", "saleId"]],
    [["sale", "userId"], ["user", "userId"]],
    [["sale_item", "productId"], ["product", "productId"]],
    [["sale_item", "productUnitId"], ["product_unit", "productUnitId"]],
  ];
  for (const [[leftTable, leftColumn], [rightTable, rightColumn]] of matchingIdentityPairs) {
    if (schema.columnMap.get(`${leftTable}.${leftColumn}`) !== schema.columnMap.get(`${rightTable}.${rightColumn}`)) {
      fail(`Refusing delivery upgrade: ${leftTable}.${leftColumn} and ${rightTable}.${rightColumn} have incompatible ID types.`);
    }
  }
}

function idType(schema, table, column) {
  const type = schema.columnMap.get(`${table}.${column}`);
  if (!["int", "int unsigned"].includes(type)) fail(`Unsupported ID type ${type || "missing"} for ${table}.${column}.`);
  return type.toUpperCase();
}

function hasIndex(schema, table, indexName, expectedColumns) {
  const columns = schema.indexMap.get(`${table}.${indexName}`);
  if (!columns) return false;
  if (columns.join(",") !== expectedColumns.join(",")) {
    fail(`Refusing delivery upgrade: existing index ${table}.${indexName} has unexpected columns.`);
  }
  return true;
}

function validateExistingNewTable(schema, table, requiredColumns, requiredIndexes, requiredForeignKeys) {
  if (!schema.tableMap.has(table)) return false;
  if (schema.tableMap.get(table).engine !== "InnoDB") fail(`Refusing delivery upgrade: existing ${table} table is not InnoDB.`);
  for (const [column, type] of requiredColumns) {
    if (schema.columnMap.get(`${table}.${column}`) !== type) {
      fail(`Refusing delivery upgrade: existing ${table}.${column} does not match the expected ${type} type.`);
    }
  }
  for (const [indexName, columns] of requiredIndexes) hasIndex(schema, table, indexName, columns);
  for (const foreignKey of requiredForeignKeys) {
    if (!schema.foreignKeyNames.has(`${table}.${foreignKey}`)) {
      fail(`Refusing delivery upgrade: existing ${table} is missing foreign key ${foreignKey}.`);
    }
  }
  return true;
}

function validateIdempotencyCollations(schema) {
  for (const column of ["idempotencyKey", "requestHash"]) {
    if (schema.collationMap.get(`delivery_idempotency.${column}`) !== "ascii_bin") {
      fail(`Refusing delivery upgrade: delivery_idempotency.${column} must use ascii_bin collation.`);
    }
  }
}

async function executeDdl(connection, sql, schemaAfter, expectedDatabase) {
  await assertTargetDatabase(connection, expectedDatabase);
  await connection.execute(sql);
  await assertTargetDatabase(connection, expectedDatabase);
  return schemaAfter ? inspectSchema(connection) : null;
}

async function assertNoNegativeAggregates(connection) {
  const [[row]] = await connection.execute("SELECT COUNT(*) AS invalidRows FROM delivery WHERE deliveredQuantity < 0");
  if (Number(row.invalidRows) > 0) fail("Refusing to widen delivery quantities: negative legacy quantities need manual review.");
}

const defaultConnectionFactory = async () => pool;

async function applyLegacyDeliveryTrackingUpgrade(connection, expectedDatabase) {
  await assertTargetDatabase(connection, expectedDatabase);
  let schema = await inspectSchema(connection);
  requireIntIdColumns(schema);
  await assertNoNegativeAggregates(connection);

  const deliveryItemColumnTypes = [
    ["deliveryItemId", "int unsigned"],
    ["deliveryId", schema.columnMap.get("delivery.deliveryId")],
    ["saleId", schema.columnMap.get("delivery.saleId")],
    ["saleItemId", schema.columnMap.get("sale_item.saleItemId")],
    ["productId", schema.columnMap.get("sale_item.productId")],
    ["productUnitId", schema.columnMap.get("sale_item.productUnitId")],
    ["orderedQuantity", "decimal(13,3) unsigned"], ["quantity", "decimal(13,3) unsigned"], ["createdAt", "datetime"],
  ];
  const idempotencyColumnTypes = [
    ["userId", schema.columnMap.get("user.userId")],
    ["idempotencyKey", "varchar(128)"], ["requestHash", "char(64)"],
    ["saleId", schema.columnMap.get("sale.saleId")],
    ["deliveryId", schema.columnMap.get("delivery.deliveryId")],
    ["responseStatus", "smallint unsigned"], ["responseBody", "json"], ["createdAt", "datetime"],
  ];
  const deliveryLinesPresent = validateExistingNewTable(
    schema,
    "delivery_item",
    deliveryItemColumnTypes,
    [["uq_delivery_item_line", ["deliveryId", "saleItemId"]], ["idx_delivery_item_sale_line", ["saleId", "saleItemId", "deliveryId"]]],
    ["fk_delivery_item_delivery", "fk_delivery_item_sale_line", "fk_delivery_item_product", "fk_delivery_item_product_unit"],
  );
  const idempotencyPresent = validateExistingNewTable(
    schema,
    "delivery_idempotency",
    idempotencyColumnTypes,
    [["PRIMARY", ["userId", "idempotencyKey"]], ["idx_delivery_idempotency_delivery", ["deliveryId"]]],
    ["fk_delivery_idempotency_user", "fk_delivery_idempotency_sale", "fk_delivery_idempotency_delivery"],
  );

  if (schema.columnMap.get("delivery.deliveredQuantity") === "int") {
    schema = await executeDdl(connection,
      "ALTER TABLE delivery MODIFY COLUMN deliveredQuantity DECIMAL(13,3) UNSIGNED NOT NULL DEFAULT 0",
      true,
      expectedDatabase);
  }
  if (!schema.columnMap.has("delivery.carrier")) {
    schema = await executeDdl(connection, "ALTER TABLE delivery ADD COLUMN carrier VARCHAR(255) NULL", true, expectedDatabase);
  }
  if (!schema.columnMap.has("delivery.trackingNumber")) {
    schema = await executeDdl(connection, "ALTER TABLE delivery ADD COLUMN trackingNumber VARCHAR(255) NULL", true, expectedDatabase);
  }
  if (!hasIndex(schema, "delivery", "uq_delivery_id_sale", ["deliveryId", "saleId"])) {
    schema = await executeDdl(connection, "ALTER TABLE delivery ADD UNIQUE KEY uq_delivery_id_sale (deliveryId, saleId)", true, expectedDatabase);
  }
  if (!hasIndex(schema, "sale_item", "uq_sale_item_line_identity", ["saleItemId", "saleId", "productId", "productUnitId"])) {
    schema = await executeDdl(connection, "ALTER TABLE sale_item ADD UNIQUE KEY uq_sale_item_line_identity (saleItemId, saleId, productId, productUnitId)", true, expectedDatabase);
  }
  if (!deliveryLinesPresent) {
    await executeDdl(connection, `CREATE TABLE delivery_item (
      deliveryItemId INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      deliveryId ${idType(schema, "delivery", "deliveryId")} NOT NULL,
      saleId ${idType(schema, "delivery", "saleId")} NOT NULL,
      saleItemId ${idType(schema, "sale_item", "saleItemId")} NOT NULL,
      productId ${idType(schema, "sale_item", "productId")} NOT NULL,
      productUnitId ${idType(schema, "sale_item", "productUnitId")} NOT NULL,
      orderedQuantity DECIMAL(13,3) UNSIGNED NOT NULL,
      quantity DECIMAL(13,3) UNSIGNED NOT NULL,
      packagingDetails VARCHAR(255) NULL,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_delivery_item_delivery FOREIGN KEY (deliveryId, saleId) REFERENCES delivery(deliveryId, saleId) ON DELETE CASCADE,
      CONSTRAINT fk_delivery_item_sale_line FOREIGN KEY (saleItemId, saleId, productId, productUnitId) REFERENCES sale_item(saleItemId, saleId, productId, productUnitId) ON DELETE CASCADE,
      CONSTRAINT fk_delivery_item_product FOREIGN KEY (productId) REFERENCES product(productId),
      CONSTRAINT fk_delivery_item_product_unit FOREIGN KEY (productUnitId) REFERENCES product_unit(productUnitId),
      CONSTRAINT uq_delivery_item_line UNIQUE (deliveryId, saleItemId),
      CONSTRAINT chk_delivery_item_ordered_quantity CHECK (orderedQuantity > 0),
      CONSTRAINT chk_delivery_item_quantity CHECK (quantity > 0),
      KEY idx_delivery_item_sale_line (saleId, saleItemId, deliveryId)
    ) ENGINE=InnoDB`, false, expectedDatabase);
    schema = await inspectSchema(connection);
  }
  if (!schema.columnMap.has("delivery_item.packagingDetails")) {
    schema = await executeDdl(connection, "ALTER TABLE delivery_item ADD COLUMN packagingDetails VARCHAR(255) NULL AFTER quantity", true, expectedDatabase);
  } else if (schema.columnMap.get("delivery_item.packagingDetails") !== "varchar(255)") {
    fail(`Refusing delivery upgrade: delivery_item.packagingDetails has unexpected type ${schema.columnMap.get("delivery_item.packagingDetails")}.`);
  }
  if (!idempotencyPresent) {
    await executeDdl(connection, `CREATE TABLE delivery_idempotency (
      userId ${idType(schema, "user", "userId")} NOT NULL,
      idempotencyKey VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      requestHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      saleId ${idType(schema, "sale", "saleId")} NOT NULL,
      deliveryId ${idType(schema, "delivery", "deliveryId")} NULL,
      responseStatus SMALLINT UNSIGNED NULL,
      responseBody JSON NULL,
      createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (userId, idempotencyKey),
      KEY idx_delivery_idempotency_delivery (deliveryId),
      CONSTRAINT fk_delivery_idempotency_user FOREIGN KEY (userId) REFERENCES \`user\`(userId) ON DELETE CASCADE,
      CONSTRAINT fk_delivery_idempotency_sale FOREIGN KEY (saleId) REFERENCES sale(saleId),
      CONSTRAINT fk_delivery_idempotency_delivery FOREIGN KEY (deliveryId) REFERENCES delivery(deliveryId)
    ) ENGINE=InnoDB`, false, expectedDatabase);
  }

  await assertTargetDatabase(connection, expectedDatabase);
  schema = await inspectSchema(connection);
  validateExistingNewTable(
    schema,
    "delivery_item",
    deliveryItemColumnTypes,
    [["uq_delivery_item_line", ["deliveryId", "saleItemId"]], ["idx_delivery_item_sale_line", ["saleId", "saleItemId", "deliveryId"]]],
    ["fk_delivery_item_delivery", "fk_delivery_item_sale_line", "fk_delivery_item_product", "fk_delivery_item_product_unit"],
  );
  validateExistingNewTable(
    schema,
    "delivery_idempotency",
    idempotencyColumnTypes,
    [["PRIMARY", ["userId", "idempotencyKey"]], ["idx_delivery_idempotency_delivery", ["deliveryId"]]],
    ["fk_delivery_idempotency_user", "fk_delivery_idempotency_sale", "fk_delivery_idempotency_delivery"],
  );
  validateIdempotencyCollations(schema);
  return { database: expectedDatabase, deliveryItemTable: true, deliveryIdempotencyTable: true, packagingDetailsColumn: true };
}

export async function upgradeLegacyDeliveryTracking({ databaseName, connectionFactory = defaultConnectionFactory } = {}) {
  if (connectionFactory !== defaultConnectionFactory) {
    throw new Error('Custom connectionFactory is not allowed in the public upgradeLegacyDeliveryTracking API.');
  }
  assertNonProductionMigrationTarget(databaseName);
  const connection = await connectionFactory();
  await verifyTrustedTarget(connection);
  try {
    return await applyLegacyDeliveryTrackingUpgrade(connection, databaseName);
  } finally {
    await connection.end?.();
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== "--database") {
    fail("Usage: node src/scripts/upgradeLegacyDeliveryTracking.js --database <non-production-database>");
  }
  const expectedDatabase = args[1];
  assertNonProductionMigrationTarget(expectedDatabase);
  if (process.env.DB_NAME !== expectedDatabase) {
    fail(`DB_NAME must explicitly equal ${expectedDatabase}; no default database is accepted.`);
  }
  try {
    const result = await upgradeLegacyDeliveryTracking({ databaseName: expectedDatabase });
    process.stdout.write(`Delivery tracking schema is ready in ${result.database}, including line packaging details. Existing delivery quantities were not allocated to lines.\n`);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
