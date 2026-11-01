import { spawn } from "child_process";
import { existsSync } from "fs";
import pool from "../config/db.js";
import path from "path";
import { fileURLToPath } from "url";
import { getMyanmarDateISO } from "../utils/dateUtils.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FORECASTING_DIR = path.join(__dirname, "..", "..", "..", "forecasting");
const VENV_PYTHON = path.join(FORECASTING_DIR, ".venv", process.platform === "win32" ? "Scripts" : "bin", process.platform === "win32" ? "python.exe" : "python");
const PYTHON_CMD = process.env.PYTHON_CMD || (existsSync(VENV_PYTHON) ? VENV_PYTHON : process.platform === "win32" ? "python" : "python3");
const PYTHON_SCRIPT = path.join(FORECASTING_DIR, "scripts", "run_forecast.py");
const PYTHON_TIMEOUT_MS = Number(process.env.FORECAST_TIMEOUT_MS || 30000);
const PYTHON_OUTPUT_LIMIT = 1024 * 1024;

const activeForecastUsers = new Set();
const validModels = ["Moving Average", "Weighted Moving Average", "Linear Regression", "Random Forest"];

function positiveId(value) {
  return Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
}

function validateForecastRequest(data) {
  const productId = positiveId(data.productId);
  if (!productId) return "A valid product is required.";
  if (!positiveId(data.productUnitId)) return "A valid product unit is required.";

  if (typeof data.forecastPeriod !== "string" || !data.forecastPeriod.trim()) return "A forecast period is required.";

  const periodRegex = /^\d{4}-\d{2}$/;
  const period = data.forecastPeriod.trim();
  if (!periodRegex.test(period) || Number(period.slice(5)) < 1 || Number(period.slice(5)) > 12) {
    return "Forecast period must be in YYYY-MM format.";
  }

  if (data.models !== undefined && (!Array.isArray(data.models) || data.models.length === 0)) {
    return "At least one forecast model is required.";
  }
  if (Array.isArray(data.models)) {
    for (const model of data.models) {
      if (!validModels.includes(model)) {
        return `Invalid model: ${model}. Valid models are: ${validModels.join(", ")}.`;
      }
    }
  }

  return null;
}

function validateForecastOutput(result, productId, productUnitId, models) {
  if (!result || result.success !== true || result.productId !== productId || result.productUnitId !== productUnitId || !Array.isArray(result.results)) {
    return "Python forecast response did not match the requested product and unit.";
  }
  if (result.results.length !== models.length) return "Python forecast response did not include every requested model.";
  for (const item of result.results) {
    if (!item || !models.includes(item.modelName)) return "Python forecast response contains invalid model.";
    if (item.forecastStatus === "Insufficient Data") {
      if (!Number.isFinite(item.predictedValue)) return "Python forecast response contains invalid predictions.";
      continue;
    }
    if (item.forecastStatus !== "Completed"
      || !Number.isFinite(item.predictedValue) || !Number.isFinite(item.mae) || !Number.isFinite(item.rmse)
      || item.mae < 0 || item.rmse < 0) {
      return "Python forecast response contains invalid predictions or accuracy metrics.";
    }
  }
  return null;
}

export async function listForecastProducts(req, res, next) {
  try {
    const { search = "" } = req.query;
    const conditions = ["p.status = 'Active'"];
    const values = [];

    if (typeof search !== "string") return res.status(400).json({ message: "Search must be a string." });

    if (search.trim()) {
      conditions.push("p.productName LIKE ?");
      values.push(`%${search.trim()}%`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    const [rows] = await pool.execute(
      `SELECT p.productId, p.productName, p.categoryId, c.categoryName,
              pu.productUnitId, pu.unitName AS unit,
              COUNT(DISTINCT DATE_FORMAT(s.saleDate, '%Y-%m')) AS monthsOfData,
              SUM(si.quantity) AS totalQuantity
       FROM product p
       JOIN category c ON c.categoryId = p.categoryId
       JOIN sale_item si ON si.productId = p.productId
       JOIN product_unit pu ON pu.productUnitId = si.productUnitId AND pu.status = 'Active'
       JOIN sale s ON s.saleId = si.saleId AND s.status = 'Completed'
       ${where}
       GROUP BY p.productId, p.productName, p.categoryId, c.categoryName, pu.productUnitId, pu.unitName
       HAVING totalQuantity > 0
       ORDER BY p.productName, monthsOfData DESC, pu.unitName`,
      values,
    );

    const productsById = new Map();
    for (const row of rows) {
      const product = productsById.get(row.productId) || {
        productId: row.productId, productName: row.productName, categoryId: row.categoryId,
        categoryName: row.categoryName, units: [], monthsOfData: 0, totalQuantity: 0,
      };
      product.units.push({ productUnitId: row.productUnitId, unit: row.unit,
        monthsOfData: Number(row.monthsOfData), totalQuantity: Number(row.totalQuantity) });
      product.monthsOfData = Math.max(product.monthsOfData, Number(row.monthsOfData));
      product.totalQuantity += Number(row.totalQuantity);
      productsById.set(row.productId, product);
    }

    return res.json({ products: [...productsById.values()] });
  } catch (error) {
    return next(error);
  }
}

export async function getProductSalesHistory(req, res, next) {
  try {
    const productId = positiveId(req.params.productId);
    if (!productId) return res.status(400).json({ message: "Invalid product identifier." });
    const productUnitId = positiveId(req.query.productUnitId);
    if (!productUnitId) return res.status(400).json({ message: "A valid product unit is required." });

    const [rows] = await pool.execute(
      `SELECT DATE_FORMAT(s.saleDate, '%Y-%m') AS month,
              SUM(si.quantity) AS quantity,
              pu.unitName AS unit
       FROM sale_item si
       JOIN sale s ON s.saleId = si.saleId AND s.status = 'Completed'
       JOIN product_unit pu ON pu.productUnitId = si.productUnitId
       WHERE si.productId = ? AND si.productUnitId = ?
       GROUP BY month, pu.unitName
       ORDER BY month ASC`,
      [productId, productUnitId],
    );

    const historicalData = rows.map((row) => ({
      month: row.month,
      quantity: Number(row.quantity),
      unit: row.unit,
    }));

    const [productRows] = await pool.execute(
      `SELECT p.productId, p.productName, pu.productUnitId, pu.unitName AS unit
         FROM product p JOIN product_unit pu ON pu.productId = p.productId
        WHERE p.productId = ? AND p.status = 'Active' AND pu.productUnitId = ? AND pu.status = 'Active'`,
      [productId, productUnitId],
    );
    if (!productRows[0]) return res.status(404).json({ message: "Product not found." });

    return res.json({
      product: productRows[0],
      historicalData,
      dataPoints: historicalData.length,
    });
  } catch (error) {
    return next(error);
  }
}

function runPythonScript(args, { command = PYTHON_CMD, timeoutMs = PYTHON_TIMEOUT_MS, cwd = FORECASTING_DIR, scriptPath = PYTHON_SCRIPT } = {}) {
  return new Promise((resolve, reject) => {
    const allowedEnvKeys = [
      "PATH", "Path", "PATHEXT", "SYSTEMROOT", "SYSTEMDRIVE", "TEMP", "TMP", "COMSPEC",
      "PYTHONPATH", "PYTHON_CMD", "PYTHONUNBUFFERED",
      "DB_HOST", "DB_PORT", "DB_USER", "DB_PASSWORD", "DB_NAME",
      "MA_WINDOW_SIZE", "FORECAST_TIMEOUT_MS",
    ];
    const restrictedEnv = {};
    for (const key of allowedEnvKeys) {
      if (process.env[key] !== undefined) restrictedEnv[key] = process.env[key];
    }
    const proc = spawn(command, [scriptPath, ...args], {
      cwd,
      env: restrictedEnv,
    });

    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      callback(value);
    };
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      finish(reject, new Error(`Python forecast timed out after ${timeoutMs} ms.`));
    }, timeoutMs);

    proc.stdout.on("data", (data) => {
      stdout += data.toString();
      if (Buffer.byteLength(stdout) > PYTHON_OUTPUT_LIMIT) {
        proc.kill("SIGKILL");
        finish(reject, new Error("Python forecast output exceeded the 1 MiB limit."));
      }
    });

    proc.stderr.on("data", (data) => {
      stderr += data.toString();
      if (Buffer.byteLength(stderr) > PYTHON_OUTPUT_LIMIT) {
        proc.kill("SIGKILL");
        finish(reject, new Error("Python forecast error output exceeded the 1 MiB limit."));
      }
    });

    proc.on("error", (error) => {
      finish(reject, new Error(`Python execution error: ${error.message}`));
    });

    proc.on("close", (code) => {
      if (code !== 0) {
        finish(reject, new Error(`Python process exited with code ${code}. stderr: ${stderr}`));
        return;
      }
      try {
        const result = JSON.parse(stdout.trim());
        finish(resolve, result);
      } catch (parseError) {
        finish(reject, new Error(`Failed to parse Python output: ${parseError.message}.`));
      }
    });
  });
}

export async function runForecast(req, res, next) {
  try {
    const data = req.body;
    const message = validateForecastRequest(data);
    if (message) return res.status(400).json({ message });

    const productId = Number(data.productId);
    const productUnitId = Number(data.productUnitId);
    const forecastPeriod = data.forecastPeriod.trim();
    const models = data.models || validModels;

    const [productCheck] = await pool.execute(
      `SELECT p.productId FROM product p JOIN product_unit pu ON pu.productId = p.productId
        WHERE p.productId = ? AND pu.productUnitId = ? AND p.status = 'Active' AND pu.status = 'Active'`,
      [productId, productUnitId],
    );
    if (!productCheck[0]) return res.status(400).json({ message: "The selected product is not active." });

    const userId = req.user?.userId;
    if (activeForecastUsers.has(userId)) {
      return res.status(429).json({ message: "A forecast is already running. Please wait." });
    }
    activeForecastUsers.add(userId);

    let result;
    try {
      result = await runPythonScript([
        "--product-id", String(productId),
        "--unit-id", String(productUnitId),
        "--period", forecastPeriod,
        "--models", ...models,
      ]);
    } catch (error) {
      activeForecastUsers.delete(userId);
      return res.status(502).json({ success: false, forecastStatus: "Failed", message: "Forecast execution failed.", error: error.message });
    }

    if (!result?.success) {
      activeForecastUsers.delete(userId);
      return res.status(result?.forecastStatus === "Insufficient Data" ? 422 : 502).json({
        success: false,
        forecastStatus: result?.forecastStatus || "Failed",
        message: result?.error || "Forecast could not be calculated.",
        results: [],
      });
    }

    const outputError = validateForecastOutput(result, productId, productUnitId, models);
    if (outputError) {
      activeForecastUsers.delete(userId);
      return res.status(502).json({ success: false, forecastStatus: "Failed", message: outputError, results: [] });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      for (const modelResult of result.results) {
        await connection.execute(
          `DELETE FROM forecast WHERE productId = ? AND productUnitId = ? AND forecastPeriod = ? AND modelName = ?`,
          [productId, productUnitId, forecastPeriod, modelResult.modelName],
        );
        await connection.execute(
          `INSERT INTO forecast (productId, productUnitId, forecastDate, forecastPeriod, modelName, predictedValue, mae, rmse, forecastStatus, generatedBy)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [productId, productUnitId, result.forecastDate || getMyanmarDateISO(), forecastPeriod, modelResult.modelName,
            modelResult.predictedValue, modelResult.mae, modelResult.rmse, modelResult.forecastStatus, req.user.userId],
        );
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      activeForecastUsers.delete(userId);
      throw error;
    } finally {
      connection.release();
    }

    activeForecastUsers.delete(userId);
    return res.status(201).json(result);
  } catch (error) {
    return next(error);
  }
}

export async function listForecastResults(req, res, next) {
  try {
    let page = Number(req?.query?.page ?? 1);
    let pageSize = Number(req?.query?.pageSize ?? 25);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      return res.status(400).json({ message: "Page must be positive and pageSize must be between 1 and 100." });
    }

    const buildQuery = (includeUnit) => {
      const select = includeUnit
        ? `SELECT f.forecastId, f.productId, f.productUnitId, pu.unitName AS unit, p.productName, f.forecastDate, f.forecastPeriod,
                 f.modelName, f.predictedValue, f.mae, f.rmse, f.forecastStatus
          FROM forecast f
          JOIN product p ON p.productId = f.productId
          LEFT JOIN product_unit pu ON pu.productUnitId = f.productUnitId`
        : `SELECT f.forecastId, f.productId, NULL AS productUnitId, NULL AS unit, p.productName, f.forecastDate, f.forecastPeriod,
                 f.modelName, f.predictedValue, f.mae, f.rmse, f.forecastStatus
          FROM forecast f
          JOIN product p ON p.productId = f.productId`;
      return select;
    };

    let results;
    let total;
    try {
      const [[countRow]] = await pool.execute(`SELECT COUNT(*) AS total FROM forecast`);
      total = Number(countRow.total);
      [results] = await pool.execute(
        `${buildQuery(true)}
         ORDER BY f.forecastDate DESC, f.forecastPeriod DESC, f.productId, f.modelName
         LIMIT ? OFFSET ?`,
        [pageSize, (page - 1) * pageSize],
      );
    } catch (error) {
      if (error.code !== "ER_BAD_FIELD_ERROR" || !String(error.message).includes("productUnitId")) {
        throw error;
      }
      const [[countRow]] = await pool.execute(`SELECT COUNT(*) AS total FROM forecast`);
      total = Number(countRow.total);
      [results] = await pool.execute(
        `${buildQuery(false)}
         ORDER BY f.forecastDate DESC, f.forecastPeriod DESC, f.productId, f.modelName
         LIMIT ? OFFSET ?`,
        [pageSize, (page - 1) * pageSize],
      );
    }
    return res.json({ forecasts: results, pagination: { currentPage: page, pageSize, totalItems: total, totalPages: Math.ceil(total / pageSize) } });
  } catch (error) {
    return next(error);
  }
}

export async function getProductForecastResults(req, res, next) {
  try {
    const productId = positiveId(req.params.productId);
    if (!productId) return res.status(400).json({ message: "Invalid product identifier." });

    let page = Number(req?.query?.page ?? 1);
    let pageSize = Number(req?.query?.pageSize ?? 25);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      return res.status(400).json({ message: "Page must be positive and pageSize must be between 1 and 100." });
    }

    const [[countRow]] = await pool.execute(`SELECT COUNT(*) AS total FROM forecast WHERE productId = ?`, [productId]);
    const total = Number(countRow.total);

    const [results] = await pool.execute(
      `SELECT f.forecastId, f.productId, f.productUnitId, pu.unitName AS unit, f.forecastDate, f.forecastPeriod,
              f.modelName, f.predictedValue, f.mae, f.rmse, f.forecastStatus
       FROM forecast f LEFT JOIN product_unit pu ON pu.productUnitId = f.productUnitId
       WHERE f.productId = ?
       ORDER BY f.forecastDate DESC, f.forecastPeriod DESC, f.modelName
       LIMIT ? OFFSET ?`,
      [productId, pageSize, (page - 1) * pageSize],
    );

    return res.json({ forecasts: results, pagination: { currentPage: page, pageSize, totalItems: total, totalPages: Math.ceil(total / pageSize) } });
  } catch (error) {
    return next(error);
  }
}

export async function compareProductForecasts(req, res, next) {
  try {
    const productId = positiveId(req.params.productId);
    if (!productId) return res.status(400).json({ message: "Invalid product identifier." });

    const { period } = req.query;
    const conditions = ["f.productId = ?"];
    const values = [productId];

    const productUnitId = req.query.productUnitId ? positiveId(req.query.productUnitId) : null;
    if (req.query.productUnitId && !productUnitId) {
      return res.status(400).json({ message: "Invalid product unit identifier." });
    }
    if (productUnitId) {
      conditions.push("f.productUnitId = ?");
      values.push(productUnitId);
    }

    if (period) {
      if (!/^\d{4}-\d{2}$/.test(period)) {
        return res.status(400).json({ message: "Period must be in YYYY-MM format." });
      }
      conditions.push("f.forecastPeriod = ?");
      values.push(period);
    }

    let page = Number(req?.query?.page ?? 1);
    let pageSize = Number(req?.query?.pageSize ?? 25);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      return res.status(400).json({ message: "Page must be positive and pageSize must be between 1 and 100." });
    }

    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total FROM forecast f WHERE ${conditions.join(" AND ")}`,
      values,
    );
    const total = Number(countRows[0].total);

    const [results] = await pool.execute(
      `SELECT f.forecastId, f.productId, f.productUnitId, pu.unitName AS unit, p.productName, f.forecastDate, f.forecastPeriod,
              f.modelName, f.predictedValue, f.mae, f.rmse, f.forecastStatus
       FROM forecast f
       JOIN product p ON p.productId = f.productId
       LEFT JOIN product_unit pu ON pu.productUnitId = f.productUnitId
       WHERE ${conditions.join(" AND ")}
       ORDER BY f.modelName
       LIMIT ? OFFSET ?`,
      [...values, pageSize, (page - 1) * pageSize],
    );

    return res.json({ forecasts: results, comparison: true, pagination: { currentPage: page, pageSize, totalItems: total, totalPages: Math.ceil(total / pageSize) } });
  } catch (error) {
    return next(error);
  }
}

export { validModels, validateForecastRequest, runPythonScript, validateForecastOutput };
