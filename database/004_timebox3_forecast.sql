-- Tun Pipe Shop: Timebox 3 - Forecast table
-- Run this script in MySQL 8.0+ after all previous migrations.

USE tun_pipe_shop;

CREATE TABLE IF NOT EXISTS forecast (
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
  CONSTRAINT fk_forecast_product
    FOREIGN KEY (productId) REFERENCES product(productId),
  CONSTRAINT fk_forecast_generated_by
    FOREIGN KEY (generatedBy) REFERENCES `user`(userId)
) ENGINE=InnoDB;

CREATE INDEX idx_forecast_product ON forecast(productId);
CREATE INDEX idx_forecast_period ON forecast(forecastPeriod);
CREATE INDEX idx_forecast_model ON forecast(modelName);
CREATE INDEX idx_forecast_date ON forecast(forecastDate);
