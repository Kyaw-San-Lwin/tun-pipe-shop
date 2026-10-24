-- Forecast results are part of the application schema and are required by /api/forecast.
-- Forward-only: dropping this table would discard users' saved forecast history.
CREATE TABLE forecast (
  forecastId INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  productId INT UNSIGNED NOT NULL,
  forecastDate DATE NOT NULL,
  forecastPeriod VARCHAR(20) NOT NULL,
  modelName VARCHAR(100) NOT NULL,
  predictedValue DECIMAL(14, 3) NOT NULL,
  mae DECIMAL(14, 3) NULL,
  rmse DECIMAL(14, 3) NULL,
  forecastStatus ENUM('Completed', 'Insufficient Data', 'Failed') NOT NULL DEFAULT 'Completed',
  generatedBy INT UNSIGNED NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_forecast_product FOREIGN KEY (productId) REFERENCES product(productId),
  CONSTRAINT fk_forecast_generated_by FOREIGN KEY (generatedBy) REFERENCES `user`(userId),
  KEY idx_forecast_product (productId),
  KEY idx_forecast_period (forecastPeriod),
  KEY idx_forecast_model (modelName),
  KEY idx_forecast_date (forecastDate)
) ENGINE=InnoDB;
