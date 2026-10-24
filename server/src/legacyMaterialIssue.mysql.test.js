import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import mysql from "mysql2/promise";

const fixtureDatabase = "tun_pipe_shop_legacy_it_20261024";
const fixtureIssueId = 910001;
const fixtureLineId = 910001;
const fixtureCustomerId = 910001;
const fixtureProductId = 910001;
const fixtureUnitId = 910001;
const fixtureUserId = 910001;
const fixtureIssueDate = "2026-10-24";
const expectedFixtureTables = [
  "customer",
  "inventory",
  "inventory_movement",
  "material_issue",
  "material_issue_item",
  "payment",
  "product",
  "product_unit",
  "user",
  "warehouse",
];
const signedIdColumns = [
  ["user", "userId"],
  ["customer", "customerId"],
  ["product", "productId"],
  ["product_unit", "productUnitId"],
  ["product_unit", "productId"],
  ["warehouse", "warehouseId"],
  ["inventory", "productId"],
  ["inventory", "productUnitId"],
  ["inventory", "warehouseId"],
  ["inventory_movement", "movementId"],
  ["inventory_movement", "productId"],
  ["inventory_movement", "productUnitId"],
  ["inventory_movement", "warehouseId"],
  ["payment", "paymentId"],
  ["payment", "customerId"],
  ["payment", "userId"],
  ["material_issue", "issueId"],
  ["material_issue", "customerId"],
  ["material_issue", "createdBy"],
  ["material_issue_item", "issueItemId"],
  ["material_issue_item", "issueId"],
  ["material_issue_item", "productId"],
  ["material_issue_item", "productUnitId"],
];
const enabled = process.env.RUN_LEGACY_MYSQL_INTEGRATION === "1";

export function assertLegacyFixtureEnvironment(environment = process.env) {
  if (environment.LEGACY_MYSQL_TEST_DB !== fixtureDatabase || environment.DB_NAME !== fixtureDatabase) {
    throw new Error(`Refusing MySQL integration test: set both LEGACY_MYSQL_TEST_DB and DB_NAME to ${fixtureDatabase}.`);
  }
  if (["tun_pipe_shop", "tun_pipe_shop_test"].includes(environment.DB_NAME)) {
    throw new Error("Refusing MySQL integration test against an existing application database.");
  }
}

export function assertFixtureTableSet(actualNames) {
  assert.deepEqual(
    [...actualNames].sort(),
    [...expectedFixtureTables].sort(),
    "fixture must contain exactly the documented tables and no extra tables or views",
  );
}

export function assertSignedFixtureIdTypes(columnRows) {
  const types = new Map(columnRows.map(({ TABLE_NAME, COLUMN_NAME, COLUMN_TYPE }) => [`${TABLE_NAME}.${COLUMN_NAME}`, COLUMN_TYPE]));
  for (const [table, column] of signedIdColumns) {
    assert.equal(types.get(`${table}.${column}`), "int", `${table}.${column} must be signed INT`);
  }
}

export function assertFixtureIssueDate(issueDate) {
  assert.equal(issueDate, fixtureIssueDate, "fixture issue date must match the documented synthetic date");
}

test("legacy MySQL fixture environment guard rejects missing, wrong, and protected database names", () => {
  assert.throws(() => assertLegacyFixtureEnvironment({}), /set both/);
  assert.throws(() => assertLegacyFixtureEnvironment({ DB_NAME: "tun_pipe_shop", LEGACY_MYSQL_TEST_DB: fixtureDatabase }), /set both/);
  assert.throws(() => assertLegacyFixtureEnvironment({ DB_NAME: "tun_pipe_shop_test", LEGACY_MYSQL_TEST_DB: fixtureDatabase }), /set both/);
  assert.throws(() => assertLegacyFixtureEnvironment({ DB_NAME: "tun_pipe_shop_legacy_elsewhere", LEGACY_MYSQL_TEST_DB: fixtureDatabase }), /set both/);
  assert.doesNotThrow(() => assertLegacyFixtureEnvironment({ DB_NAME: fixtureDatabase, LEGACY_MYSQL_TEST_DB: fixtureDatabase }));
});

test("legacy fixture requires exactly the documented tables and rejects extras", () => {
  assert.doesNotThrow(() => assertFixtureTableSet(expectedFixtureTables));
  assert.throws(() => assertFixtureTableSet(expectedFixtureTables.slice(1)), /exactly the documented tables/);
  assert.throws(() => assertFixtureTableSet([...expectedFixtureTables, "unexpected_table"]), /exactly the documented tables/);
  assert.throws(() => assertFixtureTableSet([...expectedFixtureTables, "material_issue_transaction"]), /exactly the documented tables/);
});

test("legacy fixture requires every identifier column to be signed INT", () => {
  const columnRows = signedIdColumns.map(([TABLE_NAME, COLUMN_NAME]) => ({ TABLE_NAME, COLUMN_NAME, COLUMN_TYPE: "int" }));
  assert.doesNotThrow(() => assertSignedFixtureIdTypes(columnRows));
  for (const required of ["inventory.productUnitId", "inventory.warehouseId", "material_issue.createdBy"]) {
    const [table, column] = required.split(".");
    const changed = columnRows.map((row) => row.TABLE_NAME === table && row.COLUMN_NAME === column
      ? { ...row, COLUMN_TYPE: "int unsigned" }
      : row);
    assert.throws(() => assertSignedFixtureIdTypes(changed), new RegExp(`${table}\\.${column} must be signed INT`));
  }
});

test("legacy fixture requires the documented issue date", () => {
  assert.doesNotThrow(() => assertFixtureIssueDate("2026-10-24"));
  assert.throws(() => assertFixtureIssueDate("2026-10-25"), /fixture issue date must match/);
});

function connectionOptions(database = fixtureDatabase) {
  return {
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database,
  };
}

async function openVerifiedConnection() {
  assertLegacyFixtureEnvironment();
  const connection = await mysql.createConnection(connectionOptions());
  try {
    const [[identity]] = await connection.query("SELECT DATABASE() AS selectedDatabase");
    if (identity.selectedDatabase !== fixtureDatabase) {
      throw new Error(`Refusing MySQL integration test: selected ${identity.selectedDatabase || "<none>"}.`);
    }
    return connection;
  } catch (error) {
    await connection.end();
    throw error;
  }
}

async function fixtureState(connection) {
  const [[identity]] = await connection.query("SELECT DATABASE() AS selectedDatabase");
  assert.equal(identity.selectedDatabase, fixtureDatabase);
  const [objects] = await connection.query(
    "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME",
  );
  assertFixtureTableSet(objects.map(({ TABLE_NAME }) => TABLE_NAME));
  const [columns] = await connection.execute(
    `SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN
        ('user', 'customer', 'product', 'product_unit', 'warehouse', 'inventory', 'inventory_movement', 'payment', 'material_issue', 'material_issue_item')`,
  );
  const byTable = new Map();
  for (const column of columns) {
    if (!byTable.has(column.TABLE_NAME)) byTable.set(column.TABLE_NAME, new Map());
    byTable.get(column.TABLE_NAME).set(column.COLUMN_NAME, column.COLUMN_TYPE);
  }
  const requiredColumns = {
    user: ["userId", "username", "role", "status"],
    customer: ["customerId", "customerName"],
    product: ["productId", "productName"],
    product_unit: ["productUnitId", "productId", "unitName"],
    warehouse: ["warehouseId", "warehouseName"],
    inventory: ["productId", "productUnitId", "warehouseId", "quantity"],
    inventory_movement: ["movementId"],
    payment: ["paymentId"],
    material_issue: ["issueId", "customerId", "issueDate", "status", "balance", "createdBy"],
    material_issue_item: ["issueItemId", "issueId", "productId", "productUnitId", "issuedQuantity", "returnedQuantity", "balanceQuantity"],
  };
  for (const [table, required] of Object.entries(requiredColumns)) {
    assert.ok(byTable.has(table), `fixture table ${table} is required`);
    for (const column of required) assert.ok(byTable.get(table).has(column), `fixture column ${table}.${column} is required`);
  }
  assertSignedFixtureIdTypes(columns);
  assert.equal(byTable.get("material_issue_item")?.has("itemId"), false);
  assert.equal(byTable.get("material_issue_item")?.has("warehouseId"), false);
  assert.equal(byTable.get("material_issue_item")?.has("unitPrice"), false);
  assert.equal(byTable.get("material_issue")?.has("outstandingQuantity"), false);
  const [missingTables] = await connection.execute(
    `SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME IN ('material_issue_transaction', 'material_issue_payment_allocation', 'schema_migrations')`,
  );
  assert.deepEqual(missingTables, [], "fixture must be untracked legacy shape without ledgers");
  const rowCounts = {};
  for (const table of ["user", "customer", "product", "product_unit", "warehouse", "material_issue", "material_issue_item", "inventory", "inventory_movement", "payment"]) {
    const [[row]] = await connection.query(`SELECT COUNT(*) AS count FROM \`${table}\``);
    rowCounts[table] = Number(row.count);
  }
  for (const table of ["user", "customer", "product", "product_unit", "warehouse", "material_issue", "material_issue_item", "inventory"]) {
    assert.equal(rowCounts[table], 1, `fixture table ${table} must contain exactly its single synthetic row`);
  }
  assert.equal(rowCounts.inventory_movement, 0, "fixture starts with no stock movements");
  assert.equal(rowCounts.payment, 0, "fixture starts with no payments");
  const [[inventory]] = await connection.query(
    "SELECT quantity FROM inventory WHERE productId = ? AND productUnitId = ? AND warehouseId = ?",
    [fixtureProductId, fixtureUnitId, 910001],
  );
  assert.ok(inventory, "synthetic inventory row must exist");
  assert.equal(Number(inventory.quantity), 23, "fixture inventory must start at its documented synthetic quantity");
  const [[user]] = await connection.execute(
    "SELECT userId, username, role, status FROM `user` WHERE userId = ?", [fixtureUserId],
  );
  assert.deepEqual(user && { ...user, userId: Number(user.userId) }, {
    userId: fixtureUserId, username: "legacy-fixture-owner", role: "Owner", status: "Active",
  });
  const [[customer]] = await connection.execute(
    "SELECT customerId, customerName FROM customer WHERE customerId = ?", [fixtureCustomerId],
  );
  assert.deepEqual(customer && { ...customer, customerId: Number(customer.customerId) }, {
    customerId: fixtureCustomerId, customerName: "Synthetic Fixture Customer",
  });
  const [[warehouse]] = await connection.execute(
    "SELECT warehouseId, warehouseName FROM warehouse WHERE warehouseId = ?", [910001],
  );
  assert.deepEqual(warehouse && { ...warehouse, warehouseId: Number(warehouse.warehouseId) }, {
    warehouseId: 910001, warehouseName: "Synthetic Fixture Warehouse",
  });
  const [[issue]] = await connection.execute(
    "SELECT issueId, customerId, DATE_FORMAT(issueDate, '%Y-%m-%d') AS issueDate, status, balance, createdBy FROM material_issue WHERE issueId = ?",
    [fixtureIssueId],
  );
  assert.ok(issue, "documented synthetic issue must exist");
  assert.equal(Number(issue.customerId), fixtureCustomerId);
  assertFixtureIssueDate(issue.issueDate);
  assert.equal(issue.status, "Issued");
  assert.equal(Number(issue.balance), 123.45, "check the stored legacy value without assigning it business meaning");
  assert.equal(Number(issue.createdBy), fixtureUserId);
  const [[line]] = await connection.execute(
    `SELECT issueItemId, issueId, productId, productUnitId, issuedQuantity, returnedQuantity, balanceQuantity
       FROM material_issue_item WHERE issueItemId = ?`, [fixtureLineId],
  );
  assert.ok(line, "documented synthetic issue line must exist");
  assert.deepEqual(
    [Number(line.issueId), Number(line.productId), Number(line.productUnitId), Number(line.issuedQuantity), Number(line.returnedQuantity), Number(line.balanceQuantity)],
    [fixtureIssueId, fixtureProductId, fixtureUnitId, 5, 1, 4],
  );
  const [[product]] = await connection.execute("SELECT productName FROM product WHERE productId = ?", [fixtureProductId]);
  const [[unit]] = await connection.execute("SELECT unitName FROM product_unit WHERE productUnitId = ?", [fixtureUnitId]);
  assert.equal(product.productName, "Synthetic Fixture Pipe");
  assert.equal(unit.unitName, "Synthetic Piece");
  const schema = {};
  for (const table of ["material_issue", "material_issue_item"]) {
    const [rows] = await connection.query(`SHOW CREATE TABLE \`${table}\``);
    schema[table] = rows[0]["Create Table"];
  }
  return {
    rowCounts,
    inventoryQuantity: Number(inventory.quantity),
    fixtureRows: {
      user: { ...user, userId: Number(user.userId) },
      customer: { ...customer, customerId: Number(customer.customerId) },
      product,
      unit,
      warehouse: { ...warehouse, warehouseId: Number(warehouse.warehouseId) },
      issue: { ...issue, issueId: Number(issue.issueId), customerId: Number(issue.customerId), createdBy: Number(issue.createdBy), balance: Number(issue.balance) },
      line: {
        ...line,
        issueItemId: Number(line.issueItemId), issueId: Number(line.issueId), productId: Number(line.productId),
        productUnitId: Number(line.productUnitId), issuedQuantity: Number(line.issuedQuantity),
        returnedQuantity: Number(line.returnedQuantity), balanceQuantity: Number(line.balanceQuantity),
      },
    },
    schema,
  };
}

if (!enabled) {
  test("legacy MySQL integration requires an explicitly provisioned isolated fixture", { skip: "Set RUN_LEGACY_MYSQL_INTEGRATION=1 and both database-name guards after DBA setup." }, () => {});
} else {
  const preflightConnection = await openVerifiedConnection();
  try {
    await fixtureState(preflightConnection);
  } finally {
    await preflightConnection.end();
  }

  process.env.JWT_SECRET = "legacy-material-issue-fixture-secret-with-at-least-32-chars";
  const [{ default: app }, { default: pool }, { migrateDatabase }] = await Promise.all([
    import("./app.js"), import("./config/db.js"), import("./scripts/migrateDatabase.js"),
  ]);
  try {
    const [[applicationIdentity]] = await pool.query("SELECT DATABASE() AS selectedDatabase");
    assert.equal(applicationIdentity.selectedDatabase, fixtureDatabase, "application pool must select the verified fixture");
    await fixtureState(pool);
  } catch (error) {
    await pool.end();
    throw error;
  }
  const token = jwt.sign({ userId: fixtureUserId, username: "legacy-fixture-owner", role: "Owner" }, process.env.JWT_SECRET);

  test("legacy issue HTTP reads preserve known values and show missing history explicitly", async (t) => {
    const connection = await openVerifiedConnection();
    const before = await fixtureState(connection);
    const server = app.listen(0);
    t.after(async () => {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      await pool.end();
      await connection.end();
    });
    const address = server.address();
    const headers = { Authorization: `Bearer ${token}` };
    const listResponse = await fetch(`http://127.0.0.1:${address.port}/api/material-issues`, { headers });
    assert.equal(listResponse.status, 200);
    const list = await listResponse.json();
    const listed = list.issues.find((issue) => Number(issue.issueId) === fixtureIssueId);
    assert.ok(listed);
    assert.equal(listed.dataCompleteness, "legacy-read-only");
    assert.equal(Number(listed.outstandingQuantity), 4);

    const detailResponse = await fetch(`http://127.0.0.1:${address.port}/api/material-issues/${fixtureIssueId}`, { headers });
    assert.equal(detailResponse.status, 200);
    const { issue } = await detailResponse.json();
    assert.equal(issue.dataCompleteness, "legacy-read-only");
    assert.equal(issue.items.length, 1);
    assert.equal(issue.items[0].productName, "Synthetic Fixture Pipe");
    assert.equal(issue.items[0].unit, "Synthetic Piece");
    assert.equal(Number(issue.items[0].issuedQuantity), 5);
    assert.equal(Number(issue.items[0].returnedQuantity), 1);
    assert.equal(Number(issue.items[0].balanceQuantity), 4);
    assert.equal(issue.items[0].warehouseId, null);
    assert.equal(issue.items[0].warehouseName, null);
    assert.equal(issue.items[0].unitPrice, null);
    assert.equal(issue.payments, null);

    const jsonHeaders = { ...headers, "Content-Type": "application/json" };
    const blockedRequests = [
      ["POST", "/api/material-issues", { customerId: fixtureCustomerId, items: [{ productId: fixtureProductId, productUnitId: fixtureUnitId, warehouseId: 910001, issuedQuantity: 1 }] }],
      ["PATCH", `/api/material-issues/${fixtureIssueId}/status`, { status: "Issued" }],
      ["POST", `/api/material-issues/${fixtureIssueId}/items/${fixtureLineId}/collections`, { quantity: 1, warehouseId: 1 }],
      ["POST", `/api/material-issues/${fixtureIssueId}/items/${fixtureLineId}/returns`, { quantity: 1, warehouseId: 1 }],
      ["POST", `/api/material-issues/${fixtureIssueId}/payments`, { amount: 1, paymentMethod: "Cash" }],
    ];
    for (const [method, path, body] of blockedRequests) {
      const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
        method, headers: jsonHeaders, body: JSON.stringify(body),
      });
      assert.equal(response.status, 409, `${method} ${path} must be rejected on the legacy schema`);
      const errorBody = await response.json();
      assert.match(errorBody.message, /legacy schema and is read-only/i);
    }
    assert.deepEqual(await fixtureState(connection), before, "rejected requests and reads preserve schema and row counts");
  });

  test("migration runner repeatedly refuses this legacy schema without tracking DDL", async () => {
    const connection = await openVerifiedConnection();
    const before = await fixtureState(connection);
    await connection.end();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await assert.rejects(migrateDatabase({ databaseName: fixtureDatabase }), /non-canonical or partial schema/);
    }
    const afterConnection = await openVerifiedConnection();
    try {
      assert.deepEqual(await fixtureState(afterConnection), before);
    } finally {
      await afterConnection.end();
    }
  });
}
