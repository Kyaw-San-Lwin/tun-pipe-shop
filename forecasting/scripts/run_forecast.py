#!/usr/bin/env python3
"""
CLI entry point for Tun Pipe Shop forecasting.
This script is invoked by the Node.js backend to run forecasting for a product.
"""
import sys
import os
import json

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from services.forecast_service import generate_forecast, DEFAULT_MODELS


def main():
    args = sys.argv[1:]
    product_id = None
    product_unit_id = None
    period = None
    models = []
    i = 0
    while i < len(args):
        if args[i] == "--product-id" and i + 1 < len(args):
            product_id = int(args[i + 1])
            i += 2
        elif args[i] == "--unit-id" and i + 1 < len(args):
            product_unit_id = int(args[i + 1])
            i += 2
        elif args[i] == "--period" and i + 1 < len(args):
            period = args[i + 1]
            i += 2
        elif args[i] == "--models":
            i += 1
            while i < len(args) and not args[i].startswith("--"):
                models.append(args[i])
                i += 1
        else:
            i += 1

    if product_id is None or product_unit_id is None or period is None:
        print(json.dumps({"success": False, "error": "product-id, unit-id, and period are required"}))
        sys.exit(1)

    forecast_models = models if models else DEFAULT_MODELS
    output = generate_forecast(product_id, product_unit_id, period, forecast_models)
    print(json.dumps(output, default=str))


if __name__ == "__main__":
    main()
