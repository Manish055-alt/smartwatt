-- ============================================================================
-- SmartWatt - MySQL Database Schema (XAMPP / phpMyAdmin Compatible)
-- Database Name: smartwatt_db
-- Engine: InnoDB | Charset: utf8mb4
-- ============================================================================
-- HOW TO IMPORT IN PHPMYADMIN:
-- 1. Open XAMPP Control Panel and click "Start" next to Apache and MySQL.
-- 2. Open your browser and go to: http://localhost/phpmyadmin
-- 3. Click the "Import" tab on the top menu bar.
-- 4. Click "Choose File", select database/schema.sql, and click "Import" (or "Go").
-- 5. Next, import database/sample_data.sql in the exact same way.
-- ============================================================================

CREATE DATABASE IF NOT EXISTS smartwatt_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE smartwatt_db;

-- 1. USERS TABLE (Admin Authentication)
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(64) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  role ENUM('admin', 'operator') NOT NULL DEFAULT 'admin',
  last_login DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 2. ROOMS TABLE (Dynamic Multi-Room Ready; Version 1 seeds Room 101)
CREATE TABLE IF NOT EXISTS rooms (
  id INT AUTO_INCREMENT PRIMARY KEY,
  room_number VARCHAR(32) NOT NULL UNIQUE,
  room_name VARCHAR(120) NOT NULL,
  building VARCHAR(80) NOT NULL,
  floor VARCHAR(60) NOT NULL,
  status ENUM('Active', 'Maintenance', 'Inactive') NOT NULL DEFAULT 'Active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_rooms_building (building),
  INDEX idx_rooms_status (status)
) ENGINE=InnoDB;

-- 3. DEVICES TABLE (Dynamic 1-to-Many Appliances per Room; Version 1 seeds LIGHT_01)
CREATE TABLE IF NOT EXISTS devices (
  id INT AUTO_INCREMENT PRIMARY KEY,
  device_id VARCHAR(64) NOT NULL UNIQUE,
  device_name VARCHAR(120) NOT NULL,
  device_type VARCHAR(60) NOT NULL DEFAULT 'Light',
  room_id INT NOT NULL,
  relay_channel INT NOT NULL,
  gpio_pin INT NOT NULL DEFAULT 26,
  rated_wattage DECIMAL(8,2) NOT NULL DEFAULT 36.00,
  current_status ENUM('ON', 'OFF') NOT NULL DEFAULT 'OFF',
  connection_status ENUM('Simulation', 'Online', 'Offline') NOT NULL DEFAULT 'Simulation',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  last_seen DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_devices_room
    FOREIGN KEY (room_id) REFERENCES rooms(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE KEY uq_room_relay_channel (room_id, relay_channel),
  INDEX idx_devices_room_active (room_id, is_active)
) ENGINE=InnoDB;

-- 4. ENERGY READINGS TABLE (Strict separation between SIMULATION and HARDWARE readings)
CREATE TABLE IF NOT EXISTS energy_readings (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  device_id VARCHAR(64) NOT NULL,
  room_id INT NOT NULL,
  voltage DECIMAL(7,2) NOT NULL,
  current_amp DECIMAL(8,4) NOT NULL,
  power_watts DECIMAL(9,2) NOT NULL,
  energy_kwh DECIMAL(12,6) NOT NULL,
  power_factor DECIMAL(4,2) NOT NULL DEFAULT 0.96,
  frequency_hz DECIMAL(5,2) NOT NULL DEFAULT 50.00,
  reading_source ENUM('SIMULATION', 'HARDWARE') NOT NULL DEFAULT 'SIMULATION',
  recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_readings_device
    FOREIGN KEY (device_id) REFERENCES devices(device_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_readings_room
    FOREIGN KEY (room_id) REFERENCES rooms(id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  INDEX idx_readings_device_time (device_id, recorded_at),
  INDEX idx_readings_room_source_time (room_id, reading_source, recorded_at)
) ENGINE=InnoDB;

-- 5. APPLIANCE CONTROLS TABLE (Asynchronous PENDING -> CONFIRMED / FAILED Queue)
CREATE TABLE IF NOT EXISTS appliance_controls (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  device_id VARCHAR(64) NOT NULL,
  room_id INT NOT NULL,
  command ENUM('ON', 'OFF') NOT NULL,
  requested_by VARCHAR(64) NOT NULL DEFAULT 'admin',
  execution_mode ENUM('SIMULATION', 'HARDWARE') NOT NULL DEFAULT 'SIMULATION',
  command_status ENUM('PENDING', 'CONFIRMED', 'FAILED') NOT NULL DEFAULT 'PENDING',
  requested_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  executed_at DATETIME NULL,
  response_ms INT NULL,
  failure_reason VARCHAR(255) NULL,
  CONSTRAINT fk_controls_device
    FOREIGN KEY (device_id) REFERENCES devices(device_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_controls_room
    FOREIGN KEY (room_id) REFERENCES rooms(id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  INDEX idx_controls_status_mode (command_status, execution_mode),
  INDEX idx_controls_requested_at (requested_at)
) ENGINE=InnoDB;

-- 6. ANOMALY LOGS TABLE (Threshold Rules Ready for Future Isolation Forest ML)
CREATE TABLE IF NOT EXISTS anomaly_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  anomaly_type VARCHAR(64) NOT NULL,
  room_id INT NOT NULL,
  device_id VARCHAR(64) NOT NULL,
  severity ENUM('Low', 'Medium', 'High') NOT NULL DEFAULT 'Medium',
  measured_power_w DECIMAL(9,2) NOT NULL DEFAULT 0.00,
  expected_range_w VARCHAR(64) NOT NULL,
  reading_source ENUM('SIMULATION', 'HARDWARE') NOT NULL DEFAULT 'SIMULATION',
  description TEXT NOT NULL,
  status ENUM('Active', 'Resolved') NOT NULL DEFAULT 'Active',
  detected_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at DATETIME NULL,
  CONSTRAINT fk_anomalies_room
    FOREIGN KEY (room_id) REFERENCES rooms(id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_anomalies_device
    FOREIGN KEY (device_id) REFERENCES devices(device_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  INDEX idx_anomalies_status_time (status, detected_at),
  INDEX idx_anomalies_source (reading_source)
) ENGINE=InnoDB;

-- 7. ALERTS TABLE (Operator Notification Feed Linked to Anomaly Logs)
CREATE TABLE IF NOT EXISTS alerts (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  anomaly_id BIGINT NULL,
  room_id INT NOT NULL,
  device_id VARCHAR(64) NOT NULL,
  title VARCHAR(160) NOT NULL,
  message TEXT NOT NULL,
  severity ENUM('Low', 'Medium', 'High') NOT NULL DEFAULT 'Medium',
  reading_source ENUM('SIMULATION', 'HARDWARE') NOT NULL DEFAULT 'SIMULATION',
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_alerts_anomaly
    FOREIGN KEY (anomaly_id) REFERENCES anomaly_logs(id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_alerts_room
    FOREIGN KEY (room_id) REFERENCES rooms(id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  INDEX idx_alerts_unread_time (is_read, created_at)
) ENGINE=InnoDB;

-- 8. HARDWARE STATUS TABLE (ESP32 Node Telemetry & Mode Governance)
CREATE TABLE IF NOT EXISTS hardware_status (
  id INT AUTO_INCREMENT PRIMARY KEY,
  controller_id VARCHAR(64) NOT NULL UNIQUE,
  room_id INT NOT NULL,
  operating_mode ENUM('SIMULATION', 'HARDWARE') NOT NULL DEFAULT 'SIMULATION',
  esp32_online TINYINT(1) NOT NULL DEFAULT 0,
  ip_address VARCHAR(45) NULL,
  mac_address VARCHAR(32) NULL,
  firmware_version VARCHAR(32) NOT NULL DEFAULT 'v1.0.0-esp32',
  wifi_rssi INT NULL,
  pzem_sensor_status VARCHAR(80) NOT NULL DEFAULT 'Virtual PZEM-004T Simulator',
  relay_module_status VARCHAR(80) NOT NULL DEFAULT 'Channel 1 Ready (Simulated)',
  last_heartbeat DATETIME NULL,
  device_api_key VARCHAR(128) NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_hardware_room
    FOREIGN KEY (room_id) REFERENCES rooms(id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

-- 9. ENERGY TARIFFS TABLE (Campus Electricity Billing Rate Configuration)
CREATE TABLE IF NOT EXISTS energy_tariffs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tariff_name VARCHAR(120) NOT NULL,
  rate_per_kwh DECIMAL(8,2) NOT NULL DEFAULT 8.50,
  currency_symbol VARCHAR(8) NOT NULL DEFAULT 'INR',
  fixed_monthly_charge DECIMAL(8,2) NOT NULL DEFAULT 0.00,
  effective_from DATE NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;
