import { useEffect, useRef, useState } from "react";
import Chart from "chart.js/auto";
import { apiRequest } from "../api/client";
import {
  Alert,
  Button,
  EmptyState,
  Input,
  LoadingState,
  Modal,
  PageHeader,
  StatusBadge,
  Select,
} from "../components";

const validModels = [
  { value: "Moving Average", label: "Moving Average" },
  { value: "Weighted Moving Average", label: "Weighted Moving Average" },
  { value: "Linear Regression", label: "Linear Regression" },
  { value: "Random Forest", label: "Random Forest" },
];

const modelColors = {
  "Moving Average": "#3b82f6",
  "Weighted Moving Average": "#8b5cf6",
  "Linear Regression": "#10b981",
  "Random Forest": "#f59e0b",
};

const currentPeriod = new Date().toISOString().slice(0, 7);

function formatNumber(value) {
  return Number(value || 0).toLocaleString("en-MM", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });
}

function formatMetric(value) {
  return value === null || value === undefined || !Number.isFinite(Number(value))
    ? "—"
    : formatNumber(value);
}

function formatDate(value) {
  if (!value) return "\u2014";
  return new Date(value).toLocaleDateString("en-MM", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function ForecastModal({ product, onClose, onRun }) {
  const [period, setPeriod] = useState(currentPeriod);
  const [models, setModels] = useState([]);
  const [productUnitId, setProductUnitId] = useState(String(product.units?.[0]?.productUnitId || ""));
  const [submitting, setSubmitting] = useState(false);

  const allModels = validModels.map((m) => m.value);
  const toggleModel = (value) => {
    setModels((current) =>
      current.includes(value) ? current.filter((m) => m !== value) : [...current, value],
    );
  };
  const selectAll = () => setModels(allModels);
  const clearAll = () => setModels([]);

  if (!product) return null;

  function submit(event) {
    event.preventDefault();
    if (!period.trim()) {
      return;
    }
    if ((product.units || []).length > 0 && !productUnitId) {
      return;
    }
    setSubmitting(true);
    const selected = models.length > 0 ? models : allModels;
    onRun({ period, models: selected, productUnitId: Number(productUnitId) }).finally(() => setSubmitting(false));
  }

  const modelDescriptions = {
    "Moving Average": "Uses the average of recent monthly sales.",
    "Weighted Moving Average": "Gives more weight to recent months.",
    "Linear Regression": "Fits a straight-line trend to historical sales.",
    "Random Forest": "Uses a tree-based model to learn patterns in historical sales.",
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={`Generate Forecast for ${product.productName}`}
      size="md"
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" form="forecast-form" disabled={submitting}>
            {submitting ? "Generating forecast..." : "Run Forecast"}
          </Button>
        </>
      }
    >
      <form id="forecast-form" onSubmit={submit} className="space-y-4">
        <div>
          <p className="text-sm text-slate-600 mb-3">
            Choose the unit, forecast period, and forecasting models. Historical monthly sales data will be used to generate predictions.
          </p>
        </div>
        <Select
          id="forecast-product-unit"
          label="Product Unit"
          value={productUnitId}
          onChange={(event) => setProductUnitId(event.target.value)}
          options={(product.units || []).map((unit) => ({ value: unit.productUnitId, label: unit.unit }))}
          required
          helperText="Select the selling unit for this forecast."
        />
        <Input
          id="forecast-period"
          label="Forecast Period"
          type="month"
          value={period}
          onChange={(event) => setPeriod(event.target.value)}
          required
          containerClassName="mb-0"
          helperText="Choose how many future periods to predict. Use month format (YYYY-MM)."
        />

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Forecasting Models</label>
          <p className="text-xs text-slate-600 mb-2">Models are compared using historical sales data. Lower error values usually mean better fit on the evaluated period.</p>
          <div className="space-y-2">
            {validModels.map((model) => (
              <div key={model.value} className="flex items-start gap-2">
                <input
                  type="checkbox"
                  id={`model-${model.value}`}
                  checked={models.includes(model.value)}
                  onChange={() => toggleModel(model.value)}
                  className="mt-1"
                />
                <label htmlFor={`model-${model.value}`} className="text-sm text-slate-700 cursor-pointer">
                  <span className="font-medium">{model.label}</span>
                  <div className="text-xs text-slate-600">{modelDescriptions[model.value]}</div>
                </label>
              </div>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <Button variant="ghost" size="sm" type="button" onClick={selectAll}>Select All</Button>
            <Button variant="ghost" size="sm" type="button" onClick={clearAll}>Clear All</Button>
          </div>
          <p className="text-xs text-slate-500 mt-2">If none selected, all models will be run.</p>
        </div>
      </form>
    </Modal>
  );
}

function HistoryModal({ product, salesHistory, onClose }) {
  const chartRef = useRef(null);

  useEffect(() => {
    if (!chartRef.current || salesHistory.length === 0) return undefined;

    const newChart = new Chart(chartRef.current, {
      type: "bar",
      data: {
        labels: salesHistory.map((row) => row.month),
        datasets: [{
          label: "Actual Sales Quantity",
          data: salesHistory.map((row) => Number(row.quantity)),
          backgroundColor: "#2563eb",
          borderRadius: 4,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: "y",
        scales: { x: { beginAtZero: true, title: { display: true, text: "Quantity" } }, y: { title: { display: true, text: "Month" } } },
        plugins: { legend: { display: true } },
      },
    });
    return () => newChart.destroy();
  }, [salesHistory]);

  if (!product) return null;

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={`Historical Sales Data: ${product.productName}`}
      size="2xl"
      actions={<Button variant="secondary" size="sm" onClick={onClose}>Close</Button>}
    >
      <p className="text-sm text-slate-600 mb-4">
        Historical Sales Data shows completed sales by month. These are used as the basis for generating forecasts.
      </p>
      <p className="text-sm text-slate-600 mb-4">
        {salesHistory.length > 0
          ? `${salesHistory.length} monthly data point(s) from completed sales are available.`
          : "No completed sales history found for the selected product and unit."}
      </p>
      {salesHistory.length > 0 && (
        <div className="mb-6 h-64 w-full">
          <canvas ref={chartRef} aria-label="Historical sales quantity chart" />
        </div>
      )}
      {salesHistory.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[500px] text-left">
            <thead className="bg-slate-50 text-sm text-slate-600">
              <tr>
                <th className="px-4 py-3">Month (YYYY-MM)</th>
                <th className="px-4 py-3">Actual Sales Quantity</th>
                <th className="px-4 py-3">Unit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-700">
              {salesHistory.map((row) => (
                <tr key={row.month}>
                  <td className="px-4 py-3">{row.month}</td>
                  <td className="px-4 py-3">{formatNumber(row.quantity)}</td>
                  <td className="px-4 py-3">{row.unit}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title="No sales history" description="No completed sales history available for this product and unit. Add sales records before running a forecast." />
      )}
    </Modal>
  );
}

function ForecastComparison({ forecasts, onClose, productName }) {
  const chartRef = useRef(null);

  const bestResult = forecasts.reduce(
    (best, current) =>
      (current.mae !== null && current.mae !== undefined) &&
      (!best || (best.mae !== null && Number(current.mae) < Number(best.mae)))
        ? current
        : best,
    null,
  );

  useEffect(() => {
    if (!chartRef.current || !forecasts || forecasts.length === 0) return undefined;

    const validForecasts = forecasts.filter((f) => f.forecastStatus === "Completed");
    if (validForecasts.length === 0) return undefined;

    const newChart = new Chart(chartRef.current, {
      type: "bar",
      data: {
        labels: validForecasts.map((f) => f.modelName),
        datasets: [
          {
            label: "Forecasted Sales (Predicted Demand)",
            data: validForecasts.map((f) => Number(f.predictedValue)),
            backgroundColor: validForecasts.map((f) => modelColors[f.modelName] || "#64748b"),
            borderRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { y: { beginAtZero: true, title: { display: true, text: "Quantity" } }, x: { title: { display: true, text: "Forecasting Model" } } },
        plugins: {
          legend: { display: true },
          tooltip: {
            callbacks: {
              label: (ctx) => `Forecasted sales: ${formatNumber(ctx.raw)} units`,
            },
          },
        },
      },
    });
    return () => newChart.destroy();
  }, [forecasts]);

  const sortedForecasts = [...forecasts].sort((a, b) => {
    const aCompleted = a.forecastStatus === "Completed";
    const bCompleted = b.forecastStatus === "Completed";
    if (aCompleted !== bCompleted) return aCompleted ? -1 : 1;
    if (!aCompleted) return String(a.forecastStatus).localeCompare(String(b.forecastStatus));
    const aMae = a.mae !== null && a.mae !== undefined ? Number(a.mae) : Infinity;
    const bMae = b.mae !== null && b.mae !== undefined ? Number(b.mae) : Infinity;
    return aMae - bMae;
  });

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={`Comparative Forecast Results: ${productName}`}
      size="3xl"
      actions={<Button variant="secondary" size="sm" onClick={onClose}>Close</Button>}
    >
      <p className="text-sm text-slate-600 mb-4">
        This view compares forecasting models. Historical actual sales were used to evaluate and predict future demand.
      </p>
      {bestResult && bestResult.forecastStatus === "Completed" && (
        <Alert type="success" className="mb-4">
          <strong>Best model (lowest MAE):</strong> {bestResult.modelName} with forecasted sales of{" "}
          {formatNumber(bestResult.predictedValue)} units (MAE: {formatMetric(bestResult.mae)},
          RMSE: {formatMetric(bestResult.rmse)}).
        </Alert>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2">
        <div className="rounded-lg bg-slate-50 p-4 text-center">
          <p className="text-xs text-slate-500">Models Compared</p>
          <p className="text-2xl font-bold text-slate-800">{sortedForecasts.length}</p>
        </div>
        <div className="rounded-lg bg-slate-50 p-4 text-center">
          <p className="text-xs text-slate-500">Completed</p>
          <p className="text-2xl font-bold text-slate-800">
            {sortedForecasts.filter((f) => f.forecastStatus === "Completed").length}
          </p>
        </div>
      </div>

      {sortedForecasts.filter((f) => f.forecastStatus === "Completed").length > 0 && (
        <div className="mb-6 h-56 w-full">
          <canvas ref={chartRef} aria-label="Forecast model comparison chart showing forecasted sales" />
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[700px] text-left">
          <thead className="bg-slate-50 text-sm text-slate-600">
            <tr>
              <th className="px-6 py-4">Forecasting Model</th>
              <th className="px-6 py-4">Forecasted Sales</th>
              <th className="px-6 py-4"><abbr title="Mean Absolute Error: average absolute difference between predictions and observed quantities (lower is better)">MAE</abbr></th>
              <th className="px-6 py-4"><abbr title="Root Mean Squared Error: prediction error measure that gives larger errors more weight (lower is better)">RMSE</abbr></th>
              <th className="px-6 py-4">Status</th>
              <th className="px-6 py-4">Generated</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-slate-700">
            {sortedForecasts.map((f) => {
              const isBest = bestResult && bestResult.forecastId === f.forecastId && f.forecastStatus === "Completed";
              return (
                <tr key={f.forecastId} className={isBest ? "bg-green-50" : ""}>
                  <td className="px-6 py-4 font-medium">
                    {f.modelName}
                    {isBest && <span className="ml-2 text-xs text-green-600">✓ Best (lowest MAE)</span>}
                  </td>
                  <td className="px-6 py-4">{formatNumber(f.predictedValue)}</td>
                  <td className="px-6 py-4">{formatMetric(f.mae)}</td>
                  <td className="px-6 py-4">{formatMetric(f.rmse)}</td>
                  <td className="px-6 py-4"><StatusBadge status={f.forecastStatus} /></td>
                  <td className="px-6 py-4">{formatDate(f.forecastDate)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="mt-6 rounded-lg bg-slate-50 p-4">
        <h4 className="text-sm font-semibold text-slate-800 mb-2">How to read these results</h4>
        <ul className="text-sm text-slate-600 space-y-1">
          <li><strong>Historical Actual Sales</strong>: Past completed sales used as input.</li>
          <li><strong>Forecasted Sales</strong>: Predicted future demand (not actual sales).</li>
          <li><strong>MAE</strong> (Mean Absolute Error): Average absolute difference between predictions and observed quantities on evaluated data. Lower is better.</li>
          <li><strong>RMSE</strong> (Root Mean Squared Error): Similar to MAE but gives larger errors more weight. Lower is better.</li>
          <li><strong>Note:</strong> When models are evaluated on the same dataset and comparable scale, lower MAE/RMSE generally indicates smaller prediction errors. Use forecasts for planning and compare against current inventory.</li>
        </ul>
      </div>
    </Modal>
  );
}

export default function ForecastingPage() {
  const [products, setProducts] = useState([]);
  const [forecasts, setForecasts] = useState([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [loadingForecasts, setLoadingForecasts] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [forecastModalOpen, setForecastModalOpen] = useState(false);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [comparisonModalOpen, setComparisonModalOpen] = useState(false);
  const [salesHistory, setSalesHistory] = useState([]);
  const [productForecasts, setProductForecasts] = useState([]);
  const [, setLoadingHistory] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest("/forecast/products?status=Active")
      .then((data) => {
        if (active) setProducts(data.products);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoadingProducts(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    apiRequest("/forecast/results")
      .then((data) => {
        if (active) setForecasts(data.forecasts);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoadingForecasts(false);
      });
    return () => { active = false; };
  }, []);

  async function loadProductHistory(productId, productUnitId) {
    setLoadingHistory(true);
    try {
      const data = await apiRequest(`/forecast/products/${productId}?productUnitId=${productUnitId}`);
      setSalesHistory(data.historicalData || []);
      setSelectedProduct({ ...(selectedProduct || { productId, productName: "" }), ...data.product });
      setHistoryModalOpen(true);
    } catch (requestError) {
      setError(requestError.message || "Failed to load historical sales data.");
    } finally {
      setLoadingHistory(false);
    }
  }

  async function loadProductForecasts(productId, productUnitId) {
    setLoadingHistory(true);
    try {
      const data = await apiRequest(`/forecast/compare/${productId}?productUnitId=${productUnitId}`);
      setProductForecasts(data.forecasts || []);
      setComparisonModalOpen(true);
    } catch (requestError) {
      setError(requestError.message || "Failed to load forecast comparison.");
    } finally {
      setLoadingHistory(false);
    }
  }

  async function runForecast({ period, models, productUnitId }) {
    if (!selectedProduct) {
      setError("Please select a product first.");
      return;
    }
    if (!period || !period.trim()) {
      setError("A forecast period is required.");
      return;
    }
    try {
      await apiRequest("/forecast/run", {
        method: "POST",
        body: JSON.stringify({
          productId: selectedProduct.productId,
          productUnitId,
          forecastPeriod: period,
          models,
        }),
      });
      setMessage(`Forecast generated successfully for ${selectedProduct.productName}. View results in the Forecast Results section or use Compare Models.`);
      setForecastModalOpen(false);
      const data = await apiRequest("/forecast/results");
      setForecasts(data.forecasts || []);
    } catch (requestError) {
      setError(requestError.message || "Forecast generation failed. Please check your selections and try again.");
    }
  }

  const filteredProducts = search.trim()
    ? products.filter((p) =>
        p.productName.toLowerCase().includes(search.toLowerCase()) ||
        p.categoryName?.toLowerCase().includes(search.toLowerCase()),
      )
    : products;

  const filteredForecasts = search.trim()
    ? forecasts.filter((f) =>
        f.productName.toLowerCase().includes(search.toLowerCase()) ||
        f.modelName.toLowerCase().includes(search.toLowerCase()),
      )
    : forecasts;

  return (
    <section>
      <PageHeader
        title="Forecasting"
        description="Compare forecasting models using historical sales data to predict future demand and support inventory planning."
      />

      {error && (
        <Alert type="error" dismissible onDismiss={() => setError("")} className="mt-4">
          {error}
        </Alert>
      )}
      {message && (
        <Alert type="success" dismissible onDismiss={() => setMessage("")} className="mt-4">
          {message}
        </Alert>
      )}

      <div className="mt-6 rounded-xl bg-white p-6 shadow">
        <h3 className="text-lg font-semibold text-slate-800 mb-2">How to use forecasting</h3>
        <ol className="list-decimal list-inside text-sm text-slate-600 space-y-1 mb-3">
          <li>Select a product from the list below.</li>
          <li>Review historical sales data or run a forecast for that product and unit.</li>
          <li>Choose forecast period and models in the forecast form.</li>
          <li>Review comparative results in Forecast Results or Compare Models to evaluate accuracy (MAE/RMSE).</li>
        </ol>
        <p className="text-sm text-slate-600">
          Products shown here have completed sales history. Forecasts use historical monthly sales data.
        </p>
      </div>

      <div className="mt-6">
        <Input
          id="forecast-search"
          label="Search products or forecasts"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by product name or model name..."
          helperText="Filter the products list and forecast results below."
        />
      </div>

      <div className="mt-6 rounded-xl bg-white p-6 shadow">
        <h3 className="text-lg font-semibold text-slate-800 mb-2">Products Available for Forecasting</h3>
        <p className="text-sm text-slate-600 mb-4">
          Choose the product whose historical sales you want to forecast. Only active products with sales history are listed.
        </p>
        {loadingProducts && <LoadingState text="Loading products..." />}
        {!loadingProducts && filteredProducts.length === 0 && (
          <EmptyState
            title="No products found"
            description={search ? `No results for "${search}". Try a different product name.` : "No products with sales data are available for forecasting."}
          />
        )}
        {!loadingProducts && filteredProducts.length > 0 && (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[750px] text-left">
              <thead className="bg-slate-50 text-sm text-slate-600">
                <tr>
                    <th className="px-6 py-4">Product Name</th>
                    <th className="px-6 py-4">Category</th>
                    <th className="px-6 py-4">Historical Data (by unit)</th>
                    <th className="px-6 py-4">Total Quantity (historical)</th>
                    <th className="px-6 py-4">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-700">
                {filteredProducts.map((product) => (
                  <tr key={product.productId}>
                    <td className="px-6 py-4 font-medium">{product.productName}</td>
                    <td className="px-6 py-4">{product.categoryName || "\u2014"}</td>
                  <td className="px-6 py-4">
                    {product.units.map((unit) => <div key={unit.productUnitId}>{unit.unit}: {unit.monthsOfData} month(s)</div>)}
                  </td>
                    <td className="px-6 py-4">
                      {product.units.map((unit) => <div key={unit.productUnitId}>{unit.unit}: {formatNumber(unit.totalQuantity)}</div>)}
                    </td>
                    <td className="px-6 py-4 space-x-2">
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => { setSelectedProduct(product); setForecastModalOpen(true); }}
                      >
                        Run Forecast
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => { setSelectedProduct(product); loadProductHistory(product.productId, product.units[0]?.productUnitId); }}
                        disabled={!product.units.length}
                      >
                        View Historical Sales Data
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => { setSelectedProduct(product); loadProductForecasts(product.productId, product.units[0]?.productUnitId); }}
                      >
                        Compare Models
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="mt-8">
        <h3 className="text-lg font-semibold text-slate-800 mb-2">Forecast Results</h3>
        <p className="text-sm text-slate-600 mb-4">Compare forecasted sales across models. Lower MAE/RMSE generally indicate smaller prediction errors when evaluated on the same dataset.</p>
        {loadingForecasts && <LoadingState text="Loading forecast results..." />}
        {!loadingForecasts && filteredForecasts.length === 0 && (
          <EmptyState
            title="No forecast results available"
            description={search ? `No results for "${search}".` : "No forecasts have been generated yet. Select a product and run a forecast to see results."}
          />
        )}
        {!loadingForecasts && filteredForecasts.length > 0 && (
          <div className="overflow-x-auto rounded-xl bg-white shadow">
            <table className="w-full min-w-[900px] text-left">
              <thead className="bg-slate-50 text-sm text-slate-600">
                <tr>
                  <th className="px-6 py-4">Product</th>
                  <th className="px-6 py-4">Unit</th>
                  <th className="px-6 py-4">Forecast Period</th>
                  <th className="px-6 py-4">Forecasting Model</th>
                  <th className="px-6 py-4">Forecasted Sales</th>
                  <th className="px-6 py-4"><abbr title="Mean Absolute Error: lower is better">MAE</abbr></th>
                  <th className="px-6 py-4"><abbr title="Root Mean Squared Error: lower is better">RMSE</abbr></th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4">Generated</th>
                  <th className="px-6 py-4">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-slate-700">
                {filteredForecasts.map((f) => (
                  <tr key={f.forecastId}>
                    <td className="px-6 py-4 font-medium">{f.productName}</td>
                    <td className="px-6 py-4">{f.unit || "—"}</td>
                    <td className="px-6 py-4">{f.forecastPeriod}</td>
                    <td className="px-6 py-4">{f.modelName}</td>
                    <td className="px-6 py-4">{formatNumber(f.predictedValue)}</td>
                    <td className="px-6 py-4">{formatMetric(f.mae)}</td>
                    <td className="px-6 py-4">{formatMetric(f.rmse)}</td>
                    <td className="px-6 py-4"><StatusBadge status={f.forecastStatus} /></td>
                    <td className="px-6 py-4">{formatDate(f.forecastDate)}</td>
                    <td className="px-6 py-4">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => { setSelectedProduct({ productId: f.productId, productName: f.productName, units: [{ productUnitId: f.productUnitId, unit: f.unit }] }); loadProductForecasts(f.productId, f.productUnitId); }}
                      >
                        Compare
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {forecastModalOpen && selectedProduct && (
        <ForecastModal
          product={selectedProduct}
          onClose={() => setForecastModalOpen(false)}
          onRun={runForecast}
        />
      )}

      {historyModalOpen && selectedProduct && (
        <HistoryModal
          product={selectedProduct}
          salesHistory={salesHistory}
          onClose={() => { setHistoryModalOpen(false); setSelectedProduct(null); setSalesHistory([]); }}
        />
      )}

      {comparisonModalOpen && selectedProduct && productForecasts && (
        <ForecastComparison
          forecasts={productForecasts}
          productName={selectedProduct.productName}
          onClose={() => { setComparisonModalOpen(false); setSelectedProduct(null); setProductForecasts([]); }}
        />
      )}
    </section>
  );
}
