import unittest
import json
import os
import subprocess
import sys
from pathlib import Path
from unittest.mock import patch

import pandas as pd

from services.forecast_service import (
    DEFAULT_MODELS,
    MODEL_MIN_DATA,
    calculate_mae,
    calculate_rmse,
    compare_models,
    generate_forecast,
    linear_regression_forecast,
    machine_learning_forecast,
    moving_average_forecast,
    prepare_sales_data,
    validate_forecast_data,
    weighted_moving_average_forecast,
)


class ForecastServiceTests(unittest.TestCase):
    def test_prepare_sales_data_keeps_unit_series_separate_and_sorts_months(self):
        rows = [
            {"saleDate": "2026-02-03", "quantity": "4", "unit": "Box"},
            {"saleDate": "2026-01-03", "quantity": "2", "unit": "Box"},
        ]
        result = prepare_sales_data(rows)
        self.assertEqual(result["period"].tolist(), ["2026-01", "2026-02"])
        self.assertEqual(result["quantity"].tolist(), [2, 4])
        self.assertEqual(result["unit"].unique().tolist(), ["Box"])

    def test_prepare_rejects_mixed_units_and_nonnumeric_quantities(self):
        mixed = [
            {"saleDate": "2026-01-01", "quantity": 1, "unit": "Piece"},
            {"saleDate": "2026-02-01", "quantity": 1, "unit": "Box"},
        ]
        invalid = [{"saleDate": "2026-01-01", "quantity": "invalid", "unit": "Piece"}]
        with self.assertRaisesRegex(ValueError, "multiple units"):
            prepare_sales_data(mixed)
        with self.assertRaisesRegex(ValueError, "nonnumeric"):
            prepare_sales_data(invalid)

    def test_empty_insufficient_and_invalid_history_are_explicit(self):
        empty = prepare_sales_data([])
        self.assertFalse(validate_forecast_data(empty)[0])
        short = pd.DataFrame({"quantity": [1, 2, 3]})
        self.assertIn("At least 4", validate_forecast_data(short)[1])
        invalid = pd.DataFrame({"quantity": [1, float("nan"), 3, 4]})
        self.assertIn("missing or negative", validate_forecast_data(invalid)[1])

    def test_holdout_metrics_use_each_actual_observation(self):
        self.assertEqual(calculate_mae([4, 6], [2, 3]), 2.5)
        self.assertAlmostEqual(calculate_rmse([4, 6], [2, 3]), 6.5 ** 0.5)
        data = pd.DataFrame({"period": ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05"],
                             "quantity": [1, 2, 3, 4, 6], "unit": ["Piece"] * 5})
        result = compare_models(data, ["Moving Average"])
        self.assertTrue(result["success"])
        self.assertEqual(result["results"][0]["mae"], 2.5)
        self.assertEqual(result["results"][0]["rmse"], round(6.5 ** 0.5, 3))
        self.assertEqual(result["results"][0]["predictedValue"], 4.333)

    def test_metrics_reject_non_finite_predictions(self):
        with self.assertRaisesRegex(ValueError, "finite"):
            calculate_mae([1, 2], [1, float("inf")])
        with self.assertRaisesRegex(ValueError, "finite"):
            calculate_rmse([1, 2], [1, float("nan")])

    def test_model_non_finite_forecast_is_an_explicit_failure(self):
        data = pd.DataFrame({"period": ["2026-01", "2026-02", "2026-03", "2026-04"],
                             "quantity": [1, 2, 3, 4], "unit": ["Piece"] * 4})
        with patch("services.forecast_service.MODEL_FUNCTIONS", {"Moving Average": lambda values: float("nan")}):
            result = compare_models(data, ["Moving Average"])
        self.assertFalse(result["success"])
        self.assertEqual(result["results"], [])
        self.assertIn("non-finite", result["error"])

    def test_generate_forecast_accepts_synthetic_rows_without_database(self):
        class Cursor:
            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def execute(self, *_args):
                return None

            def fetchall(self):
                return [
                    {"saleDate": f"2026-{month:02d}-10", "quantity": quantity, "unit": "Piece"}
                    for month, quantity in enumerate([1, 2, 3, 4, 6], start=1)
                ]

        class Connection:
            def cursor(self):
                return Cursor()

        result = generate_forecast(7, 12, "2026-06", ["Moving Average"], conn=Connection())
        self.assertTrue(result["success"])
        self.assertEqual(result["productId"], 7)
        self.assertEqual(result["productUnitId"], 12)
        self.assertEqual(result["results"][0]["mae"], 2.5)
        self.assertEqual(result["results"][0]["rmse"], round(6.5 ** 0.5, 3))
        self.assertEqual(result["results"][0]["predictedValue"], 4.333)
        # The CLI/controller wire format must remain standards-compliant JSON.
        self.assertEqual(json.loads(json.dumps(result))["results"][0]["modelName"], "Moving Average")

    def test_cli_emits_node_compatible_json_for_synthetic_history_without_mysql(self):
        script = r'''import runpy, sys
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
'''
        forecasting_dir = Path(__file__).resolve().parents[1]
        completed = subprocess.run(
            [sys.executable, "-c", script], cwd=forecasting_dir,
            capture_output=True, text=True, timeout=30, check=False,
        )
        self.assertEqual(completed.returncode, 0, completed.stderr)
        payload = json.loads(completed.stdout)
        self.assertTrue(payload["success"])
        self.assertEqual(payload["productUnitId"], 12)
        self.assertEqual(payload["results"][0]["mae"], 2.5)
        self.assertEqual(payload["results"][0]["rmse"], round(6.5 ** 0.5, 3))

    def test_invalid_forecast_period_fails_without_opening_database(self):
        result = generate_forecast(7, 12, "2026-13", ["Moving Average"])
        self.assertFalse(result["success"])
        self.assertEqual(result["results"], [])
        self.assertNotIn("mae", result)

    def test_weighted_moving_average_forecast_exact_math(self):
        # Default weights: [0.1, 0.3, 0.6] on last 3 elements [20, 30, 40] -> 2 + 9 + 24 = 35.0
        self.assertAlmostEqual(weighted_moving_average_forecast([10.0, 20.0, 30.0, 40.0]), 35.0, places=3)
        # Train series shorter than weight vector: [10.0, 20.0] with weights [0.3, 0.6] -> 15.0 / 0.9
        self.assertAlmostEqual(weighted_moving_average_forecast([10.0, 20.0]), 15.0 / 0.9, places=3)
        # Custom weights
        self.assertAlmostEqual(weighted_moving_average_forecast([5.0, 10.0], weights=[0.25, 0.75]), 8.75, places=3)
        # Empty series
        self.assertEqual(weighted_moving_average_forecast([]), 0.0)

    def test_weighted_moving_average_holdout_evaluation_and_comparison(self):
        # 5 periods: train = [10, 20, 30], test = [40, 50]
        # Held-out 40: pred on [10, 20, 30] = 25.0 -> err = 15.0
        # Held-out 50: pred on [10, 20, 30, 40] = 35.0 -> err = 15.0
        # Final forecast on all 5: pred on [30, 40, 50] = 45.0
        data = pd.DataFrame({
            "period": ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05"],
            "quantity": [10.0, 20.0, 30.0, 40.0, 50.0],
            "unit": ["Piece"] * 5,
        })
        result = compare_models(data, ["Weighted Moving Average"])
        self.assertTrue(result["success"])
        self.assertEqual(len(result["results"]), 1)
        res = result["results"][0]
        self.assertEqual(res["modelName"], "Weighted Moving Average")
        self.assertEqual(res["predictedValue"], 45.0)
        self.assertEqual(res["mae"], 15.0)
        self.assertEqual(res["rmse"], 15.0)
        self.assertEqual(res["forecastStatus"], "Completed")

    def test_linear_regression_forecast_linear_trend_and_holdout(self):
        # Exact linear progression with slope +10.0 per month
        progression = [10.0, 20.0, 30.0, 40.0, 50.0, 60.0]
        self.assertAlmostEqual(linear_regression_forecast(progression), 70.0, places=3)
        # Flat series
        self.assertAlmostEqual(linear_regression_forecast([25.0, 25.0, 25.0, 25.0, 25.0]), 25.0, places=3)
        # Hold-out comparison on 6 observations (min data = 6)
        df_6 = pd.DataFrame({
            "period": [f"2026-{i:02d}" for i in range(1, 7)],
            "quantity": progression,
            "unit": ["Piece"] * 6,
        })
        result = compare_models(df_6, ["Linear Regression"])
        self.assertTrue(result["success"])
        res = result["results"][0]
        self.assertEqual(res["modelName"], "Linear Regression")
        self.assertEqual(res["predictedValue"], 70.0)
        self.assertEqual(res["mae"], 0.0)
        self.assertEqual(res["rmse"], 0.0)
        self.assertEqual(res["forecastStatus"], "Completed")

    def test_random_forest_forecast_determinism_and_evaluation(self):
        series = [10.0, 15.0, 12.0, 18.0, 20.0, 22.0, 25.0, 28.0, 30.0, 35.0]
        # Determinism check across repeated executions with identical inputs
        p1 = machine_learning_forecast(series)
        p2 = machine_learning_forecast(series)
        p3 = machine_learning_forecast(series)
        self.assertEqual(p1, p2)
        self.assertEqual(p2, p3)
        self.assertEqual(round(p1, 3), 32.7)

        # 10 observations satisfies min data threshold of 8
        df_10 = pd.DataFrame({
            "period": [f"2026-{i:02d}" for i in range(1, 11)],
            "quantity": series,
            "unit": ["Piece"] * 10,
        })
        result = compare_models(df_10, ["Random Forest"])
        self.assertTrue(result["success"])
        res = result["results"][0]
        self.assertEqual(res["modelName"], "Random Forest")
        self.assertEqual(res["predictedValue"], 32.7)
        self.assertEqual(res["mae"], 4.527)
        self.assertEqual(res["rmse"], 4.646)
        self.assertEqual(res["forecastStatus"], "Completed")

    def test_model_minimum_data_thresholds_enforce_tiered_availability(self):
        # 5 observations: MA (4) and WMA (4) are satisfied; LR (6) and RF (8) are Insufficient Data
        df_5 = pd.DataFrame({
            "period": [f"2026-{i:02d}" for i in range(1, 6)],
            "quantity": [10.0, 20.0, 30.0, 40.0, 50.0],
            "unit": ["Piece"] * 5,
        })
        res_5 = compare_models(df_5)
        self.assertTrue(res_5["success"])
        status_map_5 = {r["modelName"]: r for r in res_5["results"]}
        self.assertEqual(status_map_5["Moving Average"]["forecastStatus"], "Completed")
        self.assertEqual(status_map_5["Weighted Moving Average"]["forecastStatus"], "Completed")
        self.assertEqual(status_map_5["Linear Regression"]["forecastStatus"], "Insufficient Data")
        self.assertEqual(status_map_5["Linear Regression"]["predictedValue"], 0.0)
        self.assertEqual(status_map_5["Linear Regression"]["mae"], 0.0)
        self.assertEqual(status_map_5["Random Forest"]["forecastStatus"], "Insufficient Data")
        self.assertEqual(status_map_5["Random Forest"]["predictedValue"], 0.0)
        self.assertEqual(status_map_5["Random Forest"]["mae"], 0.0)

        # 7 observations: LR (6) is now satisfied, but RF (8) remains Insufficient Data
        df_7 = pd.DataFrame({
            "period": [f"2026-{i:02d}" for i in range(1, 8)],
            "quantity": [10.0, 20.0, 30.0, 40.0, 50.0, 60.0, 70.0],
            "unit": ["Piece"] * 7,
        })
        res_7 = compare_models(df_7)
        status_map_7 = {r["modelName"]: r for r in res_7["results"]}
        self.assertEqual(status_map_7["Linear Regression"]["forecastStatus"], "Completed")
        self.assertEqual(status_map_7["Random Forest"]["forecastStatus"], "Insufficient Data")

    def test_multi_model_comparison_evaluates_and_sorts_all_models_by_mae(self):
        # 10 observations with all 4 default models
        series = [10.0, 15.0, 12.0, 18.0, 20.0, 22.0, 25.0, 28.0, 30.0, 35.0]
        df_10 = pd.DataFrame({
            "period": [f"2026-{i:02d}" for i in range(1, 11)],
            "quantity": series,
            "unit": ["Piece"] * 10,
        })
        res = compare_models(df_10)
        self.assertTrue(res["success"])
        self.assertEqual(len(res["results"]), 4)
        model_names = [r["modelName"] for r in res["results"]]
        self.assertEqual(set(model_names), set(DEFAULT_MODELS))
        # Verify all models completed successfully
        for r in res["results"]:
            self.assertEqual(r["forecastStatus"], "Completed")
            self.assertGreater(r["predictedValue"], 0.0)
        # Verify ascending sort order by MAE
        for idx in range(len(res["results"]) - 1):
            self.assertLessEqual(res["results"][idx]["mae"], res["results"][idx + 1]["mae"])
        # Expected ranking for this series: LR (0.955) < RF (4.527) < WMA (4.667) < MA (6.0)
        self.assertEqual(model_names, ["Linear Regression", "Random Forest", "Weighted Moving Average", "Moving Average"])

    def test_direct_service_cli_execution_with_invalid_period_regression(self):
        # Regresses missing 'json' import when forecast_service.py is executed directly
        forecasting_dir = Path(__file__).resolve().parents[1]
        service_script = forecasting_dir / "services" / "forecast_service.py"
        completed = subprocess.run(
            [sys.executable, str(service_script), "--product-id", "1", "--unit-id", "1", "--period", "2026-99"],
            cwd=forecasting_dir,
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        self.assertEqual(completed.returncode, 0, completed.stderr)
        self.assertNotIn("NameError", completed.stderr)
        payload = json.loads(completed.stdout)
        self.assertFalse(payload["success"])
        self.assertEqual(payload["forecastStatus"], "Failed")
        self.assertIn("valid YYYY-MM month", payload["error"])


if __name__ == "__main__":
    unittest.main()
