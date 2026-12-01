"""
Tun Pipe Shop - Comparative Sales Forecasting Service

This module provides data loading, preparation, forecasting models,
evaluation metrics, and comparison utilities for sales forecasting.

Data source: MySQL tun_pipe_shop database (sale, sale_item tables)
Models: Moving Average, Weighted Moving Average, Linear Regression, Random Forest
Evaluation: MAE, RMSE using chronological hold-out validation
"""

import json
import os
from datetime import datetime

import numpy as np
import pandas as pd
import pymysql
from sklearn.linear_model import LinearRegression
from sklearn.ensemble import RandomForestRegressor

WINDOW_SIZE = int(os.environ.get("MA_WINDOW_SIZE", "3"))
WEIGHTS = [0.1, 0.3, 0.6]
MIN_DATA_POINTS = 4
MODEL_MIN_DATA = {
    "Moving Average": 4,
    "Weighted Moving Average": 4,
    "Linear Regression": 6,
    "Random Forest": 8,
}
TRAIN_SPLIT = 0.7


def get_db_config():
    return {
        "host": os.environ.get("DB_HOST", "localhost"),
        "port": int(os.environ.get("DB_PORT", "3306")),
        "user": os.environ.get("DB_USER", "root"),
        "password": os.environ.get("DB_PASSWORD", ""),
        "database": os.environ.get("DB_NAME", "tun_pipe_shop"),
        "cursorclass": pymysql.cursors.DictCursor,
    }


def load_sales_data(product_id, product_unit_id, conn=None):
    own_conn = conn is None
    if own_conn:
        conn = pymysql.connect(**get_db_config())
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT
                    s.saleDate,
                    si.quantity,
                    pu.unitName AS unit,
                    si.unitPrice
                FROM sale_item si
                JOIN sale s ON s.saleId = si.saleId
                JOIN product_unit pu ON pu.productUnitId = si.productUnitId
                WHERE si.productId = %s AND si.productUnitId = %s
                  AND s.status = 'Completed'
                ORDER BY s.saleDate ASC
                """,
                (product_id, product_unit_id),
            )
            rows = cursor.fetchall()
        return rows
    finally:
        if own_conn:
            conn.close()


def prepare_sales_data(raw_rows):
    if not raw_rows:
        return pd.DataFrame(columns=["period", "quantity", "unit"])

    df = pd.DataFrame(raw_rows)
    df["saleDate"] = pd.to_datetime(df["saleDate"], errors="coerce")
    df["quantity"] = pd.to_numeric(df["quantity"], errors="coerce")
    if df["saleDate"].isna().any() or df["quantity"].isna().any():
        raise ValueError("Historical sales contain invalid dates or nonnumeric quantities.")
    if (df["quantity"] < 0).any():
        raise ValueError("Historical sales contain negative quantities.")
    units = df["unit"].dropna().unique()
    if len(units) > 1:
        raise ValueError("Sales history contains multiple units; forecast each product unit separately.")
    if len(units) == 0:
        raise ValueError("Historical sales do not identify a product unit.")
    df["month"] = df["saleDate"].dt.to_period("M")

    unit_name = units[0]

    monthly = df.groupby("month")["quantity"].sum().reset_index()
    monthly = monthly.rename(columns={"month": "period", "quantity": "quantity"})
    complete_periods = pd.period_range(monthly["period"].min(), monthly["period"].max(), freq="M")
    monthly = (monthly.set_index("period").reindex(complete_periods, fill_value=0)
              .rename_axis("period").reset_index())
    monthly["period"] = monthly["period"].astype(str)
    monthly["unit"] = unit_name
    monthly["quantity"] = monthly["quantity"].round(3)
    return monthly


def validate_forecast_data(df):
    if df is None or len(df) == 0:
        return False, "No sales data available for the selected product."
    if len(df) < MIN_DATA_POINTS:
        return False, (
            f"Insufficient historical sales data. "
            f"At least {MIN_DATA_POINTS} periods are required, found {len(df)}."
        )
    if (df["quantity"].isnull() | ~np.isfinite(df["quantity"]) | (df["quantity"] < 0)).any():
        return False, "Sales data contains missing or negative quantities."
    if df["quantity"].sum() == 0:
        return False, "All sales quantities are zero; forecasting is not meaningful."
    return True, None


def split_data(df, train_ratio=TRAIN_SPLIT):
    values = df["quantity"].values
    n = len(values)
    split_idx = max(1, int(n * train_ratio))
    train = values[:split_idx]
    test = values[split_idx:]
    if len(test) == 0 and n >= 2:
        train = values[:-1]
        test = values[-1:]
    return train, test


def calculate_mae(actual, predicted):
    actual = np.array(actual, dtype=float)
    predicted = np.array(predicted, dtype=float)
    if len(actual) == 0 or len(actual) != len(predicted):
        raise ValueError("Metrics require matching, non-empty held-out observations.")
    if not np.isfinite(actual).all() or not np.isfinite(predicted).all():
        raise ValueError("Metrics require finite actual and predicted observations.")
    return float(np.mean(np.abs(actual - predicted)))


def calculate_rmse(actual, predicted):
    actual = np.array(actual, dtype=float)
    predicted = np.array(predicted, dtype=float)
    if len(actual) == 0 or len(actual) != len(predicted):
        raise ValueError("Metrics require matching, non-empty held-out observations.")
    if not np.isfinite(actual).all() or not np.isfinite(predicted).all():
        raise ValueError("Metrics require finite actual and predicted observations.")
    return float(np.sqrt(np.mean((actual - predicted) ** 2)))


def moving_average_forecast(train, window=WINDOW_SIZE):
    if len(train) < window:
        window = len(train)
    if window == 0:
        return 0.0
    return float(np.mean(train[-window:]))


def weighted_moving_average_forecast(train, weights=None):
    if weights is None:
        weights = WEIGHTS
    w = min(len(weights), len(train))
    if w == 0:
        return 0.0
    recent = train[-w:]
    w_vals = weights[-w:]
    total_weight = sum(w_vals)
    if total_weight == 0:
        return 0.0
    return float(np.average(recent, weights=w_vals))


def _build_features(series):
    n = len(series)
    rows = []
    targets = []
    for i in range(n):
        lag1 = series[i - 1] if i - 1 >= 0 else 0.0
        lag3 = series[i - 3] if i - 3 >= 0 else 0.0
        window = series[max(0, i - 3):i]
        roll = float(np.mean(window)) if len(window) > 0 else 0.0
        rows.append([float(i), float(lag1), float(lag3), roll, float(i % 12)])
        targets.append(float(series[i]))
    return np.array(rows, dtype=float), np.array(targets, dtype=float)


def linear_regression_forecast(train):
    train = np.array(train, dtype=float)
    n = len(train)
    if n < 2:
        return float(np.mean(train)) if n > 0 else 0.0
    X, y = _build_features(train)
    model = LinearRegression()
    model.fit(X, y)
    next_row = [[float(n), float(train[-1]), float(train[-3]) if n >= 3 else 0.0,
                float(np.mean(train[-3:])), float(n % 12)]]
    return float(model.predict(next_row)[0])


def machine_learning_forecast(train):
    train = np.array(train, dtype=float)
    n = len(train)
    if n < 2:
        return float(np.mean(train)) if n > 0 else 0.0
    X, y = _build_features(train)
    model = RandomForestRegressor(n_estimators=100, random_state=42)
    model.fit(X, y)
    next_row = [[float(n), float(train[-1]), float(train[-3]) if n >= 3 else 0.0,
                float(np.mean(train[-3:])), float(n % 12)]]
    return float(model.predict(next_row)[0])


MODEL_FUNCTIONS = {
    "Moving Average": moving_average_forecast,
    "Weighted Moving Average": weighted_moving_average_forecast,
    "Linear Regression": linear_regression_forecast,
    "Random Forest": machine_learning_forecast,
}

DEFAULT_MODELS = ["Moving Average", "Weighted Moving Average", "Linear Regression", "Random Forest"]


def compare_models(df, models=None):
    if models is None:
        models = DEFAULT_MODELS

    valid, error_msg = validate_forecast_data(df)
    if not valid:
        return {
            "success": False,
            "error": error_msg,
            "forecastStatus": "Insufficient Data" if len(df) < MIN_DATA_POINTS else "Failed",
            "results": [],
        }

    values = df["quantity"].to_numpy(dtype=float)

    results = []
    for model_name in models:
        if model_name not in MODEL_FUNCTIONS:
            continue
        min_points = MODEL_MIN_DATA.get(model_name, MIN_DATA_POINTS)
        if len(df) < min_points:
            results.append({
                "modelName": model_name,
                "predictedValue": 0.0,
                "mae": 0.0,
                "rmse": 0.0,
                "forecastStatus": "Insufficient Data",
            })
            continue
        func = MODEL_FUNCTIONS[model_name]
        try:
            train, test = split_data(df)
            if len(test) == 0:
                continue
            # Evaluate each held-out point using only observations preceding it.
            test_predictions = []
            for test_index in range(len(train), len(values)):
                prediction = float(func(values[:test_index]))
                if not np.isfinite(prediction):
                    raise ValueError(f"{model_name} produced a non-finite held-out prediction.")
                test_predictions.append(prediction)
            mae = calculate_mae(test, test_predictions)
            rmse = calculate_rmse(test, test_predictions)
            forecast_value = float(func(values))
            if not np.isfinite(forecast_value):
                raise ValueError(f"{model_name} produced a non-finite forecast prediction.")
            forecast_value = max(0.0, forecast_value)
        except (ValueError, TypeError, OverflowError) as error:
            return {"success": False, "error": str(error), "forecastStatus": "Failed", "results": []}

        results.append({
            "modelName": model_name,
            "predictedValue": round(forecast_value, 3),
            "mae": round(mae, 3),
            "rmse": round(rmse, 3),
            "forecastStatus": "Completed",
        })

    results.sort(key=lambda r: r["mae"])
    return {"success": True, "results": results, "forecastStatus": "Completed"}


def generate_forecast(product_id, product_unit_id, forecast_month, models=None, conn=None):
    if not isinstance(product_id, int) or product_id <= 0 or not isinstance(product_unit_id, int) or product_unit_id <= 0:
        return {"success": False, "error": "A positive product and product-unit identifier are required.", "forecastStatus": "Failed", "results": []}
    if not isinstance(forecast_month, str) or len(forecast_month) != 7 or forecast_month[4] != "-" or not forecast_month[:4].isdigit() or not forecast_month[5:].isdigit() or not 1 <= int(forecast_month[5:]) <= 12:
        return {"success": False, "error": "Forecast period must be a valid YYYY-MM month.", "forecastStatus": "Failed", "results": []}
    own_conn = conn is None
    if own_conn:
        conn = pymysql.connect(**get_db_config())
    try:
        raw_rows = load_sales_data(product_id, product_unit_id, conn)
    finally:
        if own_conn:
            conn.close()

    try:
        df = prepare_sales_data(raw_rows)

        if models is None:
            models = DEFAULT_MODELS
        invalid_models = [model for model in models if model not in MODEL_FUNCTIONS]
        if invalid_models:
            return {"success": False, "error": f"Unsupported forecast model: {invalid_models[0]}", "forecastStatus": "Failed", "results": []}

        result = compare_models(df, models)
        result["productId"] = product_id
        result["productUnitId"] = product_unit_id
        result["forecastDate"] = datetime.now().strftime("%Y-%m-%d")
        result["forecastPeriod"] = forecast_month

        if df is not None and len(df) > 0:
            unit_name = df.iloc[0].get("unit", "Piece") if len(df) > 0 else "Piece"
            result["unit"] = unit_name
            result["historicalData"] = [
                {"period": row["period"], "quantity": float(row["quantity"])}
                for _, row in df.iterrows()
            ]
            result["dataPoints"] = len(df)

        return result
    except (ValueError, TypeError) as error:
        return {
            "success": False,
            "error": str(error),
            "forecastStatus": "Insufficient Data" if "Insufficient" in str(error) or "No sales data" in str(error) else "Failed",
            "results": [],
            "productId": product_id,
            "productUnitId": product_unit_id,
            "forecastPeriod": forecast_month,
            "forecastDate": datetime.now().strftime("%Y-%m-%d"),
        }


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Run sales forecast for a product")
    parser.add_argument("--product-id", type=int, required=True, help="Product ID")
    parser.add_argument("--unit-id", type=int, required=True, help="Product unit ID")
    parser.add_argument("--period", type=str, required=True, help="Forecast period (YYYY-MM)")
    parser.add_argument("--models", type=str, nargs="*", help="Models to run")
    args = parser.parse_args()

    forecast_models = args.models if args.models else DEFAULT_MODELS
    output = generate_forecast(args.product_id, args.unit_id, args.period, forecast_models)
    print(json.dumps(output, default=str))
