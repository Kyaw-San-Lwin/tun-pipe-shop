import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pool from "../config/db.js";
import {
  compareProductForecasts,
  getProductForecastResults,
  getProductSalesHistory,
  listForecastProducts,
  listForecastResults,
  runPythonScript,
  validateForecastOutput,
  validateForecastRequest,
} from "./forecastController.js";
import { allowRoles, authenticate } from "../middleware/authMiddleware.js";

const controllerDir = path.dirname(fileURLToPath(import.meta.url));
const forecastingDir = path.resolve(controllerDir, "../../../forecasting");
const projectPython = path.join(forecastingDir, ".venv", "Scripts", "python.exe");

test("forecast request validates calendar periods and model selections", () => {
  assert.equal(validateForecastRequest({ productId: 2, productUnitId: 1, forecastPeriod: "2026-01" }), null);
  assert.match(validateForecastRequest({ productId: 2, productUnitId: 1, forecastPeriod: "2026-13" }), /YYYY-MM/);
  assert.match(validateForecastRequest({ productId: 2, forecastPeriod: "2026-01" }), /product unit/);
  assert.match(validateForecastRequest({ productId: 2, productUnitId: 1, forecastPeriod: "2026-01", models: [] }), /at least one/i);
  assert.match(validateForecastRequest({ productId: 2, productUnitId: 1, forecastPeriod: "2026-01", models: "Moving Average" }), /at least one/i);
  assert.match(validateForecastRequest({ productId: 2, productUnitId: 1, forecastPeriod: "2026-01", models: ["other"] }), /Invalid model/);
});

test("forecast process helper parses JSON output", async () => {
  const result = await runPythonScript(["process.stdout.write(JSON.stringify({success:true}))"], {
    command: process.execPath,
    cwd: process.cwd(),
    timeoutMs: 1000,
    scriptPath: "-e",
  });
  assert.deepEqual(result, { success: true });
});

test("Python process helper enforces a timeout", async () => {
  await assert.rejects(
    runPythonScript(["setInterval(() => {}, 1000)"], { command: process.execPath, cwd: process.cwd(), timeoutMs: 50, scriptPath: "-e" }),
    /timed out/,
  );
});

test("Python process helper rejects nonzero exits and output beyond the cap", async () => {
  await assert.rejects(
    runPythonScript(["process.stderr.write('failure'); process.exit(2)"], {
      command: process.execPath, cwd: process.cwd(), timeoutMs: 1000, scriptPath: "-e",
    }),
    /exited with code 2/,
  );
  await assert.rejects(
    runPythonScript(["process.stdout.write('x'.repeat(1024 * 1024 + 1))"], {
      command: process.execPath, cwd: process.cwd(), timeoutMs: 2000, scriptPath: "-e",
    }),
    /exceeded the 1 MiB limit/,
  );
});

test("controller rejects missing, non-finite, or mismatched Python results", () => {
  const valid = { success: true, productId: 3, productUnitId: 8,
    results: [{ modelName: "Moving Average", predictedValue: 4, mae: 1, rmse: 1, forecastStatus: "Completed" }] };
  assert.equal(validateForecastOutput(valid, 3, 8, ["Moving Average"]), null);
  assert.match(validateForecastOutput({ ...valid, results: [{ ...valid.results[0], mae: null }] }, 3, 8, ["Moving Average"]), /invalid predictions/);
  assert.match(validateForecastOutput({ ...valid, productUnitId: 9 }, 3, 8, ["Moving Average"]), /did not match/);
  assert.match(validateForecastOutput({ ...valid, results: [] }, 3, 8, ["Moving Average"]), /every requested model/);
});

test("forecast results keep legacy unit attribution unknown when productUnitId is absent", async () => {
  const originalExecute = pool.execute;
  const statements = [];
  pool.execute = async (sql) => {
    statements.push(sql);
    if (statements.length === 1 || statements.length === 3) {
      return [[{ total: 1 }], []];
    }
    if (statements.length === 2) {
      const error = new Error("Unknown column 'f.productUnitId' in field list");
      error.code = "ER_BAD_FIELD_ERROR";
      throw error;
    }
    return [[{
      forecastId: 2,
      productId: 7,
      productUnitId: null,
      unit: null,
      productName: "Test Product",
      predictedValue: "8.5",
    }], []];
  };

  let body;
  let forwardedError;
  try {
    await listForecastResults({}, { json(value) { body = value; return this; } }, (error) => { forwardedError = error; });
    assert.equal(forwardedError, undefined);
    assert.equal(statements.length, 4);
    assert.doesNotMatch(statements[2], /f\.productUnitId/);
    assert.equal(body.forecasts[0].productUnitId, null);
    assert.equal(body.forecasts[0].unit, null);
  } finally {
    pool.execute = originalExecute;
  }
});

test("parses and validates real Python CLI JSON using synthetic rows without MySQL", {
  skip: !existsSync(projectPython),
}, async () => {
  const syntheticCli = `
import runpy, sys
from unittest.mock import patch
sys.path.insert(0, '.')
import services.forecast_service as service
class Cursor:
    def __enter__(self): return self
    def __exit__(self, *_args): return False
    def execute(self, *_args): pass
    def fetchall(self):
        return [{'saleDate': f'2026-{month:02d}-10', 'quantity': quantity, 'unit': 'Piece'}
                for month, quantity in enumerate([1, 2, 3, 4, 6], start=1)]
class Connection:
    def cursor(self): return Cursor()
    def close(self): pass
with patch.object(service.pymysql, 'connect', return_value=Connection()):
    sys.argv = ['run_forecast.py', '--product-id', '7', '--unit-id', '12', '--period', '2026-06', '--models', 'Moving Average']
    runpy.run_path('scripts/run_forecast.py', run_name='__main__')
`;
  const result = await runPythonScript([syntheticCli], {
    command: projectPython, cwd: forecastingDir, timeoutMs: 30000, scriptPath: "-c",
  });
  assert.equal(validateForecastOutput(result, 7, 12, ["Moving Average"]), null);
  assert.equal(result.results[0].mae, 2.5);
  assert.equal(result.results[0].rmse, Math.round(Math.sqrt(6.5) * 1000) / 1000);
});

function mockResponse() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    },
  };
}

// -----------------------------------------------------------------------------
// 1. GET /api/forecast/products
// -----------------------------------------------------------------------------

test("listForecastProducts returns grouped products and unit statistics", async () => {
  const originalExecute = pool.execute;
  pool.execute = async () => {
    return [[
      { productId: 1, productName: "Pipe A", categoryId: 10, categoryName: "PVC", productUnitId: 101, unit: "Piece", monthsOfData: 6, totalQuantity: "120" },
      { productId: 1, productName: "Pipe A", categoryId: 10, categoryName: "PVC", productUnitId: 102, unit: "Box", monthsOfData: 4, totalQuantity: "30" },
      { productId: 2, productName: "Pipe B", categoryId: 20, categoryName: "Metal", productUnitId: 201, unit: "Piece", monthsOfData: 12, totalQuantity: "500" },
    ], []];
  };

  const res = mockResponse();
  let caughtError;
  try {
    await listForecastProducts({ query: {} }, res, (err) => { caughtError = err; });
    assert.equal(caughtError, undefined);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.products.length, 2);
    const first = res.body.products[0];
    assert.equal(first.productId, 1);
    assert.equal(first.productName, "Pipe A");
    assert.equal(first.units.length, 2);
    assert.equal(first.monthsOfData, 6);
    assert.equal(first.totalQuantity, 150);
  } finally {
    pool.execute = originalExecute;
  }
});

test("listForecastProducts returns empty product list when no rows match", async () => {
  const originalExecute = pool.execute;
  pool.execute = async () => [[], []];

  const res = mockResponse();
  let caughtError;
  try {
    await listForecastProducts({ query: { search: "NonExistent" } }, res, (err) => { caughtError = err; });
    assert.equal(caughtError, undefined);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.products, []);
  } finally {
    pool.execute = originalExecute;
  }
});

test("listForecastProducts rejects non-string search query parameter", async () => {
  const res = mockResponse();
  let caughtError;
  await listForecastProducts({ query: { search: 123 } }, res, (err) => { caughtError = err; });
  assert.equal(caughtError, undefined);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /Search must be a string/);
});

test("listForecastProducts forwards database errors to next middleware", async () => {
  const originalExecute = pool.execute;
  const dbError = new Error("Database query failed");
  pool.execute = async () => { throw dbError; };

  const res = mockResponse();
  let caughtError;
  try {
    await listForecastProducts({ query: {} }, res, (err) => { caughtError = err; });
    assert.equal(caughtError, dbError);
  } finally {
    pool.execute = originalExecute;
  }
});

// -----------------------------------------------------------------------------
// 2. GET /api/forecast/products/:productId
// -----------------------------------------------------------------------------

test("getProductSalesHistory returns historical monthly sales for valid product and unit", async () => {
  const originalExecute = pool.execute;
  let callCount = 0;
  pool.execute = async (sql, params) => {
    callCount++;
    if (callCount === 1) {
      assert.deepEqual(params, [5, 10]);
      return [[
        { month: "2026-01", quantity: "15", unit: "Piece" },
        { month: "2026-02", quantity: "25", unit: "Piece" },
      ], []];
    }
    assert.deepEqual(params, [5, 10]);
    return [[{ productId: 5, productName: "Pressure Pipe", productUnitId: 10, unit: "Piece" }], []];
  };

  const res = mockResponse();
  let caughtError;
  try {
    await getProductSalesHistory({ params: { productId: "5" }, query: { productUnitId: "10" } }, res, (err) => { caughtError = err; });
    assert.equal(caughtError, undefined);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.product.productName, "Pressure Pipe");
    assert.equal(res.body.dataPoints, 2);
    assert.deepEqual(res.body.historicalData, [
      { month: "2026-01", quantity: 15, unit: "Piece" },
      { month: "2026-02", quantity: 25, unit: "Piece" },
    ]);
  } finally {
    pool.execute = originalExecute;
  }
});

test("getProductSalesHistory returns 404 when product is not found or inactive", async () => {
  const originalExecute = pool.execute;
  let callCount = 0;
  pool.execute = async () => {
    callCount++;
    if (callCount === 1) return [[], []];
    return [[], []];
  };

  const res = mockResponse();
  let caughtError;
  try {
    await getProductSalesHistory({ params: { productId: "99" }, query: { productUnitId: "1" } }, res, (err) => { caughtError = err; });
    assert.equal(caughtError, undefined);
    assert.equal(res.statusCode, 404);
    assert.match(res.body.message, /Product not found/);
  } finally {
    pool.execute = originalExecute;
  }
});

test("getProductSalesHistory validates product and product unit identifiers", async () => {
  const res1 = mockResponse();
  await getProductSalesHistory({ params: { productId: "invalid" }, query: { productUnitId: "1" } }, res1, () => {});
  assert.equal(res1.statusCode, 400);
  assert.match(res1.body.message, /Invalid product identifier/);

  const res2 = mockResponse();
  await getProductSalesHistory({ params: { productId: "5" }, query: { productUnitId: "" } }, res2, () => {});
  assert.equal(res2.statusCode, 400);
  assert.match(res2.body.message, /valid product unit is required/);
});

test("getProductSalesHistory forwards database errors to next middleware", async () => {
  const originalExecute = pool.execute;
  const dbError = new Error("Connection failed");
  pool.execute = async () => { throw dbError; };

  const res = mockResponse();
  let caughtError;
  try {
    await getProductSalesHistory({ params: { productId: "1" }, query: { productUnitId: "1" } }, res, (err) => { caughtError = err; });
    assert.equal(caughtError, dbError);
  } finally {
    pool.execute = originalExecute;
  }
});

// -----------------------------------------------------------------------------
// 3. GET /api/forecast/results
// -----------------------------------------------------------------------------

test("listForecastResults handles pagination and formats results correctly", async () => {
  const originalExecute = pool.execute;
  let callCount = 0;
  pool.execute = async (sql, params) => {
    callCount++;
    if (callCount === 1) {
      return [[{ total: 30 }], []];
    }
    assert.deepEqual(params, [10, 10]);
    return [[
      {
        forecastId: 101,
        productId: 1,
        productUnitId: 2,
        unit: "Piece",
        productName: "Pipe",
        forecastDate: "2026-06-01",
        forecastPeriod: "2026-07",
        modelName: "Linear Regression",
        predictedValue: "55.000",
        mae: "1.200",
        rmse: "1.500",
        forecastStatus: "Completed",
      },
    ], []];
  };

  const res = mockResponse();
  let caughtError;
  try {
    await listForecastResults({ query: { page: "2", pageSize: "10" } }, res, (err) => { caughtError = err; });
    assert.equal(caughtError, undefined);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.forecasts.length, 1);
    assert.deepEqual(res.body.pagination, {
      currentPage: 2,
      pageSize: 10,
      totalItems: 30,
      totalPages: 3,
    });
  } finally {
    pool.execute = originalExecute;
  }
});

test("listForecastResults returns empty forecasts list when no records exist", async () => {
  const originalExecute = pool.execute;
  let callCount = 0;
  pool.execute = async () => {
    callCount++;
    if (callCount === 1) return [[{ total: 0 }], []];
    return [[], []];
  };

  const res = mockResponse();
  let caughtError;
  try {
    await listForecastResults({ query: {} }, res, (err) => { caughtError = err; });
    assert.equal(caughtError, undefined);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.forecasts, []);
    assert.equal(res.body.pagination.totalItems, 0);
  } finally {
    pool.execute = originalExecute;
  }
});

test("listForecastResults rejects invalid page and pageSize parameters", async () => {
  const res1 = mockResponse();
  await listForecastResults({ query: { page: "0" } }, res1, () => {});
  assert.equal(res1.statusCode, 400);
  assert.match(res1.body.message, /pageSize must be between 1 and 100/);

  const res2 = mockResponse();
  await listForecastResults({ query: { pageSize: "101" } }, res2, () => {});
  assert.equal(res2.statusCode, 400);
  assert.match(res2.body.message, /pageSize must be between 1 and 100/);
});

test("listForecastResults forwards fatal database errors to next middleware", async () => {
  const originalExecute = pool.execute;
  const dbError = new Error("Syntax error");
  dbError.code = "ER_SYNTAX_ERROR";
  pool.execute = async () => { throw dbError; };

  const res = mockResponse();
  let caughtError;
  try {
    await listForecastResults({ query: {} }, res, (err) => { caughtError = err; });
    assert.equal(caughtError, dbError);
  } finally {
    pool.execute = originalExecute;
  }
});

// -----------------------------------------------------------------------------
// 4. GET /api/forecast/results/:productId
// -----------------------------------------------------------------------------

test("getProductForecastResults returns paginated forecast records for a single product", async () => {
  const originalExecute = pool.execute;
  let callCount = 0;
  pool.execute = async (sql, params) => {
    callCount++;
    if (callCount === 1) {
      assert.deepEqual(params, [7]);
      return [[{ total: 2 }], []];
    }
    assert.deepEqual(params, [7, 5, 0]);
    return [[
      { forecastId: 1, productId: 7, modelName: "Moving Average", predictedValue: "12.0" },
      { forecastId: 2, productId: 7, modelName: "Random Forest", predictedValue: "14.5" },
    ], []];
  };

  const res = mockResponse();
  let caughtError;
  try {
    await getProductForecastResults({ params: { productId: "7" }, query: { page: "1", pageSize: "5" } }, res, (err) => { caughtError = err; });
    assert.equal(caughtError, undefined);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.forecasts.length, 2);
    assert.equal(res.body.pagination.totalItems, 2);
  } finally {
    pool.execute = originalExecute;
  }
});

test("getProductForecastResults returns empty list when product has no forecast history", async () => {
  const originalExecute = pool.execute;
  let callCount = 0;
  pool.execute = async () => {
    callCount++;
    if (callCount === 1) return [[{ total: 0 }], []];
    return [[], []];
  };

  const res = mockResponse();
  let caughtError;
  try {
    await getProductForecastResults({ params: { productId: "88" }, query: {} }, res, (err) => { caughtError = err; });
    assert.equal(caughtError, undefined);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.forecasts, []);
    assert.equal(res.body.pagination.totalItems, 0);
  } finally {
    pool.execute = originalExecute;
  }
});

test("getProductForecastResults validates product ID and pagination inputs", async () => {
  const res1 = mockResponse();
  await getProductForecastResults({ params: { productId: "-3" } }, res1, () => {});
  assert.equal(res1.statusCode, 400);
  assert.match(res1.body.message, /Invalid product identifier/);

  const res2 = mockResponse();
  await getProductForecastResults({ params: { productId: "7" }, query: { pageSize: "0" } }, res2, () => {});
  assert.equal(res2.statusCode, 400);
  assert.match(res2.body.message, /pageSize must be between 1 and 100/);
});

test("getProductForecastResults forwards database errors to next middleware", async () => {
  const originalExecute = pool.execute;
  const dbError = new Error("Query timeout");
  pool.execute = async () => { throw dbError; };

  const res = mockResponse();
  let caughtError;
  try {
    await getProductForecastResults({ params: { productId: "7" }, query: {} }, res, (err) => { caughtError = err; });
    assert.equal(caughtError, dbError);
  } finally {
    pool.execute = originalExecute;
  }
});

// -----------------------------------------------------------------------------
// 5. GET /api/forecast/compare/:productId
// -----------------------------------------------------------------------------

test("compareProductForecasts returns filtered model comparison rows", async () => {
  const originalExecute = pool.execute;
  let callCount = 0;
  pool.execute = async (sql, params) => {
    callCount++;
    if (callCount === 1) {
      assert.deepEqual(params, [4, 12, "2026-08"]);
      return [[{ total: 2 }], []];
    }
    assert.deepEqual(params, [4, 12, "2026-08", 25, 0]);
    return [[
      { forecastId: 10, productId: 4, modelName: "Linear Regression", mae: "1.0", rmse: "1.2" },
      { forecastId: 11, productId: 4, modelName: "Moving Average", mae: "2.5", rmse: "2.8" },
    ], []];
  };

  const res = mockResponse();
  let caughtError;
  try {
    await compareProductForecasts({ params: { productId: "4" }, query: { productUnitId: "12", period: "2026-08" } }, res, (err) => { caughtError = err; });
    assert.equal(caughtError, undefined);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.comparison, true);
    assert.equal(res.body.forecasts.length, 2);
    assert.equal(res.body.pagination.totalItems, 2);
  } finally {
    pool.execute = originalExecute;
  }
});

test("compareProductForecasts returns empty comparison when no models exist", async () => {
  const originalExecute = pool.execute;
  let callCount = 0;
  pool.execute = async () => {
    callCount++;
    if (callCount === 1) return [[{ total: 0 }], []];
    return [[], []];
  };

  const res = mockResponse();
  let caughtError;
  try {
    await compareProductForecasts({ params: { productId: "4" }, query: {} }, res, (err) => { caughtError = err; });
    assert.equal(caughtError, undefined);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.comparison, true);
    assert.deepEqual(res.body.forecasts, []);
  } finally {
    pool.execute = originalExecute;
  }
});

test("compareProductForecasts validates productId, productUnitId, and period formats", async () => {
  const res1 = mockResponse();
  await compareProductForecasts({ params: { productId: "abc" }, query: {} }, res1, () => {});
  assert.equal(res1.statusCode, 400);
  assert.match(res1.body.message, /Invalid product identifier/);

  const res2 = mockResponse();
  await compareProductForecasts({ params: { productId: "4" }, query: { productUnitId: "invalid" } }, res2, () => {});
  assert.equal(res2.statusCode, 400);
  assert.match(res2.body.message, /Invalid product unit identifier/);

  const res3 = mockResponse();
  await compareProductForecasts({ params: { productId: "4" }, query: { period: "invalid-period" } }, res3, () => {});
  assert.equal(res3.statusCode, 400);
  assert.match(res3.body.message, /Period must be in YYYY-MM format/);
});

test("compareProductForecasts forwards database errors to next middleware", async () => {
  const originalExecute = pool.execute;
  const dbError = new Error("Database deadlocked");
  pool.execute = async () => { throw dbError; };

  const res = mockResponse();
  let caughtError;
  try {
    await compareProductForecasts({ params: { productId: "4" }, query: {} }, res, (err) => { caughtError = err; });
    assert.equal(caughtError, dbError);
  } finally {
    pool.execute = originalExecute;
  }
});

// -----------------------------------------------------------------------------
// 6. Authorization & Role-Based Middleware
// -----------------------------------------------------------------------------

test("authenticate middleware rejects missing or non-Bearer authorization headers with 401", async () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    const res1 = mockResponse();
    let nextCalled1 = false;
    await authenticate({ headers: {} }, res1, () => { nextCalled1 = true; });
    assert.equal(nextCalled1, false);
    assert.equal(res1.statusCode, 401);
    assert.match(res1.body.message, /token is required/);

    const res2 = mockResponse();
    let nextCalled2 = false;
    await authenticate({ headers: { authorization: "Basic abc" } }, res2, () => { nextCalled2 = true; });
    assert.equal(nextCalled2, false);
    assert.equal(res2.statusCode, 401);
    assert.match(res2.body.message, /token is required/);
  } finally {
    console.error = originalError;
  }
});

test("authenticate middleware rejects malformed JWT tokens with 401", async () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    const res = mockResponse();
    let nextCalled = false;
    await authenticate({ headers: { authorization: "Bearer invalid.jwt.token" } }, res, () => { nextCalled = true; });
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
    assert.match(res.body.message, /session is invalid or has expired/);
  } finally {
    console.error = originalError;
  }
});

test("allowRoles middleware restricts access to specified roles", () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    const ownerOnly = allowRoles("Owner");

    // Staff user is rejected with 403
    const resStaff = mockResponse();
    let staffNext = false;
    ownerOnly({ user: { role: "Staff" } }, resStaff, () => { staffNext = true; });
    assert.equal(staffNext, false);
    assert.equal(resStaff.statusCode, 403);
    assert.match(resStaff.body.message, /do not have permission/);

    // Owner user is accepted and calls next()
    const resOwner = mockResponse();
    let ownerNext = false;
    ownerOnly({ user: { role: "Owner" } }, resOwner, () => { ownerNext = true; });
    assert.equal(ownerNext, true);
  } finally {
    console.error = originalError;
  }
});
