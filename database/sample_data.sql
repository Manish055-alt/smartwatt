-- ============================================================================
-- SmartWatt - Initial Seed & Sample Data (Version 1: Room 101 & LIGHT_01)
-- ============================================================================

USE smartwatt_db;

-- 1. Default Admin Account (Username: admin | Password: smartwatt123)
-- Note: SHA-256 / Werkzeug password hash generated at runtime by backend if missing
INSERT INTO users (username, password_hash, full_name, email, role)
VALUES (
  'admin',
  'ef92b778bafe771e89245b89ecbc08a44a4e166c06659911881f383d4473e94f',
  'Campus Energy Administrator',
  'admin@smartwatt.edu',
  'admin'
) ON DUPLICATE KEY UPDATE full_name = VALUES(full_name);

-- 2. Initial Room Record (Version 1: Room 101 - Computer Lab)
INSERT INTO rooms (room_number, room_name, building, floor, status)
VALUES ('101', 'Computer Lab', 'Block A', 'Ground Floor', 'Active')
ON DUPLICATE KEY UPDATE room_name = VALUES(room_name);

-- 3. Initial Appliance Record (LIGHT_01 on Relay Channel 1, Initial Status: OFF)
INSERT INTO devices (
  device_id,
  device_name,
  device_type,
  room_id,
  relay_channel,
  gpio_pin,
  rated_wattage,
  current_status,
  connection_status,
  is_active,
  last_seen
)
SELECT
  'LIGHT_01',
  'Light 1',
  'Light',
  r.id,
  1,
  26,
  36.00,
  'OFF',
  'Simulation',
  1,
  NOW()
FROM rooms r
WHERE r.room_number = '101'
ON DUPLICATE KEY UPDATE device_name = VALUES(device_name);

-- 4. Active Campus Electricity Tariff
INSERT INTO energy_tariffs (
  tariff_name,
  rate_per_kwh,
  currency_symbol,
  fixed_monthly_charge,
  effective_from,
  is_active
) VALUES (
  'Academic Institutional Tariff LT-II',
  8.50,
  '₹',
  0.00,
  '2026-01-01',
  1
);

-- 5. Hardware Controller Status for Room 101
INSERT INTO hardware_status (
  controller_id,
  room_id,
  operating_mode,
  esp32_online,
  ip_address,
  mac_address,
  firmware_version,
  wifi_rssi,
  pzem_sensor_status,
  relay_module_status,
  last_heartbeat,
  device_api_key
)
SELECT
  'ESP32_NODE_101',
  r.id,
  'SIMULATION',
  0,
  '192.168.1.101 (Simulated)',
  '24:6F:28:AA:10:01',
  'v1.0.0-sim',
  -54,
  'Virtual PZEM-004T Simulator',
  'Relay Ch 1 Active (Simulated)',
  NOW(),
  'sw_esp32_room101_key_2026'
FROM rooms r
WHERE r.room_number = '101'
ON DUPLICATE KEY UPDATE operating_mode = VALUES(operating_mode);

-- 6. Sample Simulated Energy Readings for Room 101 / LIGHT_01
INSERT INTO energy_readings (
  device_id, room_id, voltage, current_amp, power_watts, energy_kwh, power_factor, frequency_hz, reading_source, recorded_at
)
SELECT 'LIGHT_01', r.id, 230.40, 0.1628, 36.00, 0.036000, 0.96, 50.00, 'SIMULATION', DATE_SUB(NOW(), INTERVAL 3 HOUR)
FROM rooms r WHERE r.room_number = '101';

INSERT INTO energy_readings (
  device_id, room_id, voltage, current_amp, power_watts, energy_kwh, power_factor, frequency_hz, reading_source, recorded_at
)
SELECT 'LIGHT_01', r.id, 229.80, 0.1645, 36.30, 0.036300, 0.96, 50.01, 'SIMULATION', DATE_SUB(NOW(), INTERVAL 2 HOUR)
FROM rooms r WHERE r.room_number = '101';

INSERT INTO energy_readings (
  device_id, room_id, voltage, current_amp, power_watts, energy_kwh, power_factor, frequency_hz, reading_source, recorded_at
)
SELECT 'LIGHT_01', r.id, 230.90, 0.0000, 0.00, 0.000000, 0.96, 49.99, 'SIMULATION', NOW()
FROM rooms r WHERE r.room_number = '101';
