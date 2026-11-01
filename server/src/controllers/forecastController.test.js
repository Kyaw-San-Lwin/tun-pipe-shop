import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pool from "../config/db.js";
import { listForecastResults, runPythonScript, validateForecastOutput, validateForecastRequest } from "./forecastController.js";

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
