"""
Tun Pipe Shop - Comparative Sales Forecasting Service

This module provides data loading, preparation, forecasting models,
evaluation metrics, and comparison utilities for sales forecasting.

Data source: MySQL tun_pipe_shop database (sale, sale_item tables)
Models: Moving Average, Weighted Moving Average, Linear Regression, Random Forest
Evaluation: MAE, RMSE using chronological hold-out validation
"""

import os
import json
import sys
from datetime import datetime
from decimal import Decimal

import numpy as np
import pandas as pd
import pymysql
from sklearn.linear_model import LinearRegression
from sklearn.ensemble import RandomForestRegressor

WINDOW_SIZE = int(os.environ.get("MA_WINDOW_SIZE", "3"))
WEIGHTS = [0.1, 0.3, 0.6]
MIN_DATA_POINTS = 4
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


def load_sales_data(product_id, conn=None):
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
                    si.unit,
                    si.unitPrice
                FROM sale_item si
                JOIN sale s ON s.saleId = si.saleId
                WHERE si.productId = %s
                  AND s.status = 'Completed'
                ORDER BY s.saleDate ASC
                """,
                (product_id,),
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
    df["saleDate"] = pd.to_datetime(df["saleDate"])
    df["quantity"] = pd.to_numeric(df["quantity"], errors="coerce").fillna(0)
    df["month"] = df["saleDate"].dt.to_period("M")

    unit = df["unit"].mode()
    unit_name = unit.iloc[0] if len(unit) > 0 else df["unit"].iloc[0] if len(df) > 0 else "Piece"
    single_unit_rows = df[df["unit"] == unit_name]
    if len(single_unit_rows) != len(df):
        df = single_unit_rows.copy()

    monthly = df.groupby("month")["quantity"].sum().reset_index()
    monthly.rename(columns={"month": "period", "quantity": "quantity"}, inplace=True)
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
    if (df["quantity"].isnull() | (df["quantity"] < 0)).any():
        return False, "Sales data contains missing or negative quantities."
    if (df["quantity"].diff().fillna(0) < 0).any() == False and df["quantity"].sum() == 0:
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
    if len(actual) == 0:
        return 0.0
    return float(np.mean(np.abs(actual - predicted)))


def calculate_rmse(actual, predicted):
    actual = np.array(actual, dtype=float)
    predicted = np.array(predicted, dtype=float)
    if len(actual) == 0:
        return 0.0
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
    recent = train[-w:]
    w_vals = weights[-w:]
    total_weight = sum(w_vals)
    if total_weight == 0:
        return 0.0
    return float(np.average(recent, weights=w_vals))


def linear_regression_forecast(train):
    n = len(train)
    if n < 2:
        return float(np.mean(train)) if n > 0 else 0.0
    x = np.arange(n).reshape(-1, 1)
    y = np.array(train, dtype=float)
    model = LinearRegression()
    model.fit(x, y)
    next_idx = np.array([[n]])
    return float(model.predict(next_idx)[0])


def machine_learning_forecast(train):
    n = len(train)
    if n < 2:
        return float(np.mean(train)) if n > 0 else 0.0
    x = np.arange(n).reshape(-1, 1)
    y = np.array(train, dtype=float)
    model = RandomForestRegressor(n_estimators=100, random_state=42)
    model.fit(x, y)
    next_idx = np.array([[n]])
    return float(model.predict(next_idx)[0])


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

    train, test = split_data(df)

    results = []
    for model_name in models:
        if model_name not in MODEL_FUNCTIONS:
            continue
        func = MODEL_FUNCTIONS[model_name]
        train_pred = func(train)
        test_pred = np.full(len(test), train_pred)
        if len(test) > 0:
            mae = calculate_mae(test, test_pred)
            rmse = calculate_rmse(test, test_pred)
        else:
            mae = 0.0
            rmse = 0.0

        results.append({
            "modelName": model_name,
            "predictedValue": round(train_pred, 3),
            "mae": round(mae, 3),
            "rmse": round(rmse, 3),
            "forecastStatus": "Completed",
        })

    results.sort(key=lambda r: r["mae"])
    return {"success": True, "results": results, "forecastStatus": "Completed"}


def generate_forecast(product_id, forecast_month, models=None, conn=None):
    own_conn = conn is None
    if own_conn:
        conn = pymysql.connect(**get_db_config())
    try:
        raw_rows = load_sales_data(product_id, conn)
        df = prepare_sales_data(raw_rows)

        if models is None:
            models = DEFAULT_MODELS
        models = [m for m in models if m in MODEL_FUNCTIONS]

        result = compare_models(df, models)
        result["productId"] = product_id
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
    finally:
        if own_conn:
            conn.close()


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Run sales forecast for a product")
    parser.add_argument("--product-id", type=int, required=True, help="Product ID")
    parser.add_argument("--period", type=str, required=True, help="Forecast period (YYYY-MM)")
    parser.add_argument("--models", type=str, nargs="*", help="Models to run")
    args = parser.parse_args()

    forecast_models = args.models if args.models else DEFAULT_MODELS
    output = generate_forecast(args.product_id, args.period, forecast_models)
    print(json.dumps(output, default=str))
