import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import path from 'node:path';

const dbPath = process.env.SQLITE_DB_PATH
  ? path.resolve(process.cwd(), process.env.SQLITE_DB_PATH)
  : path.resolve(process.cwd(), 'smartwatt.db');

export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function hashPassword(password: string): string {
  return crypto.createHash('sha256').update(password).digest('hex');
}

export function toIsoNow(): string {
  return new Date().toISOString();
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL DEFAULT 'admin',
      last_login TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_number TEXT NOT NULL UNIQUE,
      room_name TEXT NOT NULL,
      building TEXT NOT NULL,
      floor TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id TEXT NOT NULL UNIQUE,
      device_name TEXT NOT NULL,
      device_type TEXT NOT NULL DEFAULT 'Light',
      room_id INTEGER NOT NULL,
      relay_channel INTEGER NOT NULL,
      gpio_pin INTEGER NOT NULL DEFAULT 26,
      rated_wattage REAL NOT NULL DEFAULT 36.0,
      current_status TEXT NOT NULL DEFAULT 'OFF',
      connection_status TEXT NOT NULL DEFAULT 'Simulation',
      is_active INTEGER NOT NULL DEFAULT 1,
      last_seen TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE RESTRICT,
      UNIQUE (room_id, relay_channel)
    );

    CREATE TABLE IF NOT EXISTS energy_readings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id TEXT NOT NULL,
      room_id INTEGER NOT NULL,
      voltage REAL NOT NULL,
      current_amp REAL NOT NULL,
      power_watts REAL NOT NULL,
      energy_kwh REAL NOT NULL,
      power_factor REAL NOT NULL DEFAULT 0.96,
      frequency_hz REAL NOT NULL DEFAULT 50.0,
      reading_source TEXT NOT NULL DEFAULT 'SIMULATION',
      recorded_at TEXT NOT NULL,
      FOREIGN KEY (device_id) REFERENCES devices(device_id) ON DELETE CASCADE,
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_readings_room_source_time
      ON energy_readings(room_id, reading_source, recorded_at);
    CREATE INDEX IF NOT EXISTS idx_readings_device_time
      ON energy_readings(device_id, recorded_at);

    CREATE TABLE IF NOT EXISTS appliance_controls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id TEXT NOT NULL,
      room_id INTEGER NOT NULL,
      command TEXT NOT NULL,
      requested_by TEXT NOT NULL DEFAULT 'admin',
      execution_mode TEXT NOT NULL DEFAULT 'SIMULATION',
      command_status TEXT NOT NULL DEFAULT 'PENDING',
      requested_at TEXT NOT NULL,
      executed_at TEXT,
      response_ms INTEGER,
      failure_reason TEXT,
      FOREIGN KEY (device_id) REFERENCES devices(device_id) ON DELETE CASCADE,
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_controls_status_mode
      ON appliance_controls(command_status, execution_mode);

    CREATE TABLE IF NOT EXISTS anomaly_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      anomaly_type TEXT NOT NULL,
      room_id INTEGER NOT NULL,
      device_id TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'Medium',
      measured_power_w REAL NOT NULL DEFAULT 0,
      expected_range_w TEXT NOT NULL,
      reading_source TEXT NOT NULL DEFAULT 'SIMULATION',
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active',
      detected_at TEXT NOT NULL,
      resolved_at TEXT,
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
      FOREIGN KEY (device_id) REFERENCES devices(device_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      anomaly_id INTEGER,
      room_id INTEGER NOT NULL,
      device_id TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'Medium',
      reading_source TEXT NOT NULL DEFAULT 'SIMULATION',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (anomaly_id) REFERENCES anomaly_logs(id) ON DELETE SET NULL,
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hardware_status (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      controller_id TEXT NOT NULL UNIQUE,
      room_id INTEGER NOT NULL,
      operating_mode TEXT NOT NULL DEFAULT 'SIMULATION',
      esp32_online INTEGER NOT NULL DEFAULT 0,
      ip_address TEXT,
      mac_address TEXT,
      firmware_version TEXT NOT NULL DEFAULT 'v1.0.0-sim',
      wifi_rssi INTEGER,
      pzem_sensor_status TEXT NOT NULL DEFAULT 'Virtual PZEM-004T Simulator',
      relay_module_status TEXT NOT NULL DEFAULT 'Channel 1 Ready (Simulated)',
      last_heartbeat TEXT,
      device_api_key TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS energy_tariffs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tariff_name TEXT NOT NULL,
      rate_per_kwh REAL NOT NULL DEFAULT 8.50,
      currency_symbol TEXT NOT NULL DEFAULT '₹',
      fixed_monthly_charge REAL NOT NULL DEFAULT 0.0,
      effective_from TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS simulation_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      is_running INTEGER NOT NULL DEFAULT 1,
      interval_ms INTEGER NOT NULL DEFAULT 4000,
      nominal_voltage REAL NOT NULL DEFAULT 230.0,
      auto_anomaly_enabled INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
  `);

  seedInitialData();
}

export function seedInitialData(): void {
  const existingRoom = db.prepare('SELECT id FROM rooms LIMIT 1').get() as { id: number } | undefined;
  if (existingRoom) {
    return;
  }

  const now = new Date();
  const nowIso = now.toISOString();

  const insertSeedTx = db.transaction(() => {
    // 1. Seed Admin User (admin / smartwatt123)
    const userResult = db
      .prepare(
        `INSERT INTO users (username, password_hash, full_name, email, role, last_login, created_at)
         VALUES (?, ?, ?, ?, 'admin', ?, ?)`
      )
      .run(
        'admin',
        hashPassword('smartwatt123'),
        'Campus Energy Administrator',
        'admin@smartwatt.edu',
        nowIso,
        nowIso
      );

    const adminUserId = Number(userResult.lastInsertRowid);

    // Seed initial active session token for immediate preview access (logout clears it)
    db.prepare(`INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)`).run(
      'sw_initial_admin_session',
      adminUserId,
      nowIso
    );

    // 2. Seed Version 1 Initial Room: Room 101 - Computer Lab
    const roomResult = db
      .prepare(
        `INSERT INTO rooms (room_number, room_name, building, floor, status, created_at)
         VALUES ('101', 'Computer Lab', 'Block A', 'Ground Floor', 'Active', ?)`
      )
      .run(nowIso);

    const room101Id = Number(roomResult.lastInsertRowid);

    // 3. Seed Version 1 Initial Device: LIGHT_01 (Relay Channel 1, OFF, Simulation)
    db.prepare(
      `INSERT INTO devices (
        device_id, device_name, device_type, room_id, relay_channel, gpio_pin,
        rated_wattage, current_status, connection_status, is_active, last_seen, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(
      'LIGHT_01',
      'Light 1',
      'Light',
      room101Id,
      1,
      26,
      36.0,
      'OFF',
      'Simulation',
      nowIso,
      nowIso
    );

    // 4. Seed Active Campus Electricity Tariff
    db.prepare(
      `INSERT INTO energy_tariffs (
        tariff_name, rate_per_kwh, currency_symbol, fixed_monthly_charge, effective_from, is_active, updated_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?)`
    ).run('Academic Institutional Tariff LT-II', 8.5, '₹', 0.0, '2026-01-01', nowIso);

    // 5. Seed Hardware Controller Status (Simulation Mode by default)
    const apiKey = process.env.ESP32_DEVICE_API_KEY || 'sw_esp32_room101_key_2026';
    db.prepare(
      `INSERT INTO hardware_status (
        controller_id, room_id, operating_mode, esp32_online, ip_address, mac_address,
        firmware_version, wifi_rssi, pzem_sensor_status, relay_module_status,
        last_heartbeat, device_api_key, updated_at
      ) VALUES (?, ?, 'SIMULATION', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'ESP32_NODE_101',
      room101Id,
      '192.168.1.101 (Virtual)',
      '24:6F:28:AA:10:01',
      'v1.0.0-sim',
      -52,
      'Virtual PZEM-004T Simulator',
      'Channel 1 Ready (Simulated)',
      nowIso,
      apiKey,
      nowIso
    );

    // 6. Seed Simulation Config
    db.prepare(
      `INSERT INTO simulation_config (id, is_running, interval_ms, nominal_voltage, auto_anomaly_enabled, updated_at)
       VALUES (1, 1, 4000, 230.0, 0, ?)`
    ).run(nowIso);

    // 7. Seed Realistic 28-Day Hourly Historical Simulated Readings for Room 101 / LIGHT_01
    // Deterministic pseudo-random variation so charts look realistic and consistent
    const insertReading = db.prepare(
      `INSERT INTO energy_readings (
        device_id, room_id, voltage, current_amp, power_watts, energy_kwh,
        power_factor, frequency_hz, reading_source, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'SIMULATION', ?)`
    );

    const totalHours = 28 * 24;
    for (let h = totalHours; h >= 1; h--) {
      const sampleTime = new Date(now.getTime() - h * 3600 * 1000);
      const dayOfWeek = sampleTime.getDay(); // 0 = Sun, 6 = Sat
      const hour = sampleTime.getHours();

      let isLabActive = false;
      if (dayOfWeek >= 1 && dayOfWeek <= 5) {
        isLabActive = hour >= 8 && hour <= 17;
      } else if (dayOfWeek === 6) {
        isLabActive = hour >= 9 && hour <= 13;
      }

      // Deterministic ripple from timestamp
      const seedWave = Math.sin(h * 0.73) * 1.4 + Math.cos(h * 0.31) * 0.6;
      const voltage = Number((230.0 + seedWave).toFixed(2));
      const pf = 0.96;
      const freq = Number((50.0 + Math.sin(h * 0.5) * 0.04).toFixed(2));

      let powerW = 0.0;
      let currentA = 0.0;
      let energyKwh = 0.0;

      if (isLabActive) {
        powerW = Number((36.0 + Math.sin(h * 1.1) * 0.85).toFixed(2));
        currentA = Number((powerW / (voltage * pf)).toFixed(4));
        energyKwh = Number((powerW / 1000.0).toFixed(6)); // 1 hour interval
      }

      insertReading.run(
        'LIGHT_01',
        room101Id,
        voltage,
        currentA,
        powerW,
        energyKwh,
        pf,
        freq,
        sampleTime.toISOString()
      );
    }

    // Final immediate reading matching current OFF state
    insertReading.run('LIGHT_01', room101Id, 230.4, 0.0, 0.0, 0.0, 0.96, 50.0, nowIso);

    // 8. Seed Sample Control History
    const insertControl = db.prepare(
      `INSERT INTO appliance_controls (
        device_id, room_id, command, requested_by, execution_mode,
        command_status, requested_at, executed_at, response_ms, failure_reason
      ) VALUES (?, ?, ?, 'admin', 'SIMULATION', 'CONFIRMED', ?, ?, ?, NULL)`
    );

    const morningOn = new Date(now.getTime() - 6 * 3600 * 1000);
    const morningOnExec = new Date(morningOn.getTime() + 620);
    insertControl.run('LIGHT_01', room101Id, 'ON', morningOn.toISOString(), morningOnExec.toISOString(), 620);

    const recentOff = new Date(now.getTime() - 45 * 60 * 1000);
    const recentOffExec = new Date(recentOff.getTime() + 540);
    insertControl.run('LIGHT_01', room101Id, 'OFF', recentOff.toISOString(), recentOffExec.toISOString(), 540);

    // 9. Seed Realistic Threshold Anomalies (1 Resolved Historical, 1 Active Diagnostic)
    const yesterdayIso = new Date(now.getTime() - 26 * 3600 * 1000).toISOString();
    const resolvedIso = new Date(now.getTime() - 24 * 3600 * 1000).toISOString();
    db.prepare(
      `INSERT INTO anomaly_logs (
        anomaly_type, room_id, device_id, severity, measured_power_w, expected_range_w,
        reading_source, description, status, detected_at, resolved_at
      ) VALUES (?, ?, 'LIGHT_01', 'Medium', 36.2, '0.0 W (After-Hours Schedule)', 'SIMULATION', ?, 'Resolved', ?, ?)`
    ).run(
      'UNEXPECTED_CONSUMPTION',
      room101Id,
      'After-hours consumption (36.2 W) recorded at 22:30 outside scheduled Computer Lab hours. Verified lab luminaire was left switched ON after evening practical.',
      yesterdayIso,
      resolvedIso
    );

    const twoHoursAgoIso = new Date(now.getTime() - 2 * 3600 * 1000).toISOString();
    const activeAnomaly = db
      .prepare(
        `INSERT INTO anomaly_logs (
          anomaly_type, room_id, device_id, severity, measured_power_w, expected_range_w,
          reading_source, description, status, detected_at, resolved_at
        ) VALUES (?, ?, 'LIGHT_01', 'High', 54.8, '30.0 - 48.6 W', 'SIMULATION', ?, 'Active', ?, NULL)`
      )
      .run(
        'HIGH_POWER',
        room101Id,
        'Simulated load transient (54.8 W) exceeded the 36.0 W rated luminaire threshold by 52%. Inspect LED driver ballast or auxiliary load on Relay Channel 1.',
        twoHoursAgoIso
      );

    db.prepare(
      `INSERT INTO alerts (
        anomaly_id, room_id, device_id, title, message, severity, reading_source, is_read, created_at
      ) VALUES (?, ?, 'LIGHT_01', ?, ?, 'High', 'SIMULATION', 0, ?)`
    ).run(
      Number(activeAnomaly.lastInsertRowid),
      room101Id,
      'High Power Threshold Exceeded — LIGHT_01',
      'Measured 54.8 W in Room 101 (Computer Lab), above the 48.6 W threshold ceiling.',
      twoHoursAgoIso
    );
  });

  insertSeedTx();
}
