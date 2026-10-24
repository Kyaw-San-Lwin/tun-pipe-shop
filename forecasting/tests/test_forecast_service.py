import unittest
import json
import os
import subprocess
import sys
from pathlib import Path
from unittest.mock import patch

import pandas as pd

from services.forecast_service import (
    calculate_mae,
    calculate_rmse,
    compare_models,
    prepare_sales_data,
    generate_forecast,
    validate_forecast_data,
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


if __name__ == "__main__":
    unittest.main()
