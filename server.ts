import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { evaluateReadingForAnomalies } from './src/server/anomalyEngine.ts';
import { db, hashPassword, initDatabase, toIsoNow } from './src/server/db.ts';
import {
  getOperatingMode,
  getSimConfig,
  injectSimulatedAnomaly,
  restartSimulatorTimers,
  setSimulationRunning,
} from './src/server/simulator.ts';

initDatabase();
restartSimulatorTimers();

const app = express();
app.use(express.json({ limit: '1mb' }));

interface AuthenticatedRequest extends Request {
  user?: {
    id: number;
    username: string;
    full_name: string;
    email: string;
    role: string;
  };
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  const queryToken = typeof req.query.token === 'string' ? req.query.token : '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : queryToken;

  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const row = db
    .prepare(
      `SELECT u.id, u.username, u.full_name, u.email, u.role
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`
    )
    .get(token) as AuthenticatedRequest['user'] | undefined;

  if (!row) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  req.user = row;
  next();
}

function verifyDeviceKey(req: Request, res: Response): boolean {
  const providedKey = String(req.headers['x-device-key'] || req.body?.device_api_key || '').trim();
  const hw = db
    .prepare(`SELECT device_api_key FROM hardware_status ORDER BY id ASC LIMIT 1`)
    .get() as { device_api_key: string } | undefined;

  if (!hw || !providedKey || providedKey !== hw.device_api_key) {
    res.status(401).json({ error: 'Invalid or missing X-Device-Key header for ESP32 node.' });
    return false;
  }
  return true;
}

function getActiveTariff(): {
  id: number;
  tariff_name: string;
  rate_per_kwh: number;
  currency_symbol: string;
  fixed_monthly_charge: number;
  effective_from: string;
} {
  const row = db
    .prepare(
      `SELECT id, tariff_name, rate_per_kwh, currency_symbol, fixed_monthly_charge, effective_from
       FROM energy_tariffs
       WHERE is_active = 1
       ORDER BY id DESC LIMIT 1`
    )
    .get() as
    | {
        id: number;
        tariff_name: string;
        rate_per_kwh: number;
        currency_symbol: string;
        fixed_monthly_charge: number;
        effective_from: string;
      }
    | undefined;

  return (
    row || {
      id: 1,
      tariff_name: 'Academic Institutional Tariff LT-II',
      rate_per_kwh: 8.5,
      currency_symbol: '₹',
      fixed_monthly_charge: 0,
      effective_from: '2026-01-01',
    }
  );
}

// ============================================================================
// 1. AUTHENTICATION ROUTES
// ============================================================================
app.post('/api/login', (req: Request, res: Response) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');

  if (!username || !password) {
    res.status(400).json({ error: 'Both admin username and password are required.' });
    return;
  }

  const user = db
    .prepare(
      `SELECT id, username, password_hash, full_name, email, role
       FROM users WHERE username = ?`
    )
    .get(username) as
    | {
        id: number;
        username: string;
        password_hash: string;
        full_name: string;
        email: string;
        role: string;
      }
    | undefined;

  if (!user || user.password_hash !== hashPassword(password)) {
    res.status(401).json({
      error: 'Invalid username or password. Verify your admin credentials and try again.',
    });
    return;
  }

  const token = `sw_${crypto.randomBytes(24).toString('hex')}`;
  const nowIso = toIsoNow();

  db.prepare(`INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)`).run(
    token,
    user.id,
    nowIso
  );
  db.prepare(`UPDATE users SET last_login = ? WHERE id = ?`).run(nowIso, user.id);

  res.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      email: user.email,
      role: user.role,
      last_login: nowIso,
    },
  });
});

app.post('/api/logout', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (token) {
    db.prepare(`DELETE FROM sessions WHERE token = ?`).run(token);
  }
  res.json({ success: true });
});

app.get('/api/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = db
    .prepare(`SELECT id, username, full_name, email, role, last_login, created_at FROM users WHERE id = ?`)
    .get(req.user!.id);
  res.json({ user });
});

app.patch('/api/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const fullName = String(req.body?.full_name || '').trim();
  const email = String(req.body?.email || '').trim();
  const currentPassword = String(req.body?.current_password || '');
  const newPassword = String(req.body?.new_password || '');

  if (!fullName || !email) {
    res.status(400).json({ error: 'Full name and email address are required.' });
    return;
  }

  if (newPassword) {
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters long.' });
      return;
    }
    const existing = db
      .prepare(`SELECT password_hash FROM users WHERE id = ?`)
      .get(req.user!.id) as { password_hash: string };
    if (existing.password_hash !== hashPassword(currentPassword)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }
    db.prepare(`UPDATE users SET full_name = ?, email = ?, password_hash = ? WHERE id = ?`).run(
      fullName,
      email,
      hashPassword(newPassword),
      req.user!.id
    );
  } else {
    db.prepare(`UPDATE users SET full_name = ?, email = ? WHERE id = ?`).run(
      fullName,
      email,
      req.user!.id
    );
  }

  const updated = db
    .prepare(`SELECT id, username, full_name, email, role, last_login, created_at FROM users WHERE id = ?`)
    .get(req.user!.id);
  res.json({ user: updated, message: 'Admin profile updated.' });
});

// ============================================================================
// 2. MAIN DASHBOARD SNAPSHOT
// ============================================================================
app.get('/api/dashboard', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  const mode = getOperatingMode();
  const simConfig = getSimConfig();
  const tariff = getActiveTariff();

  const totalRooms = (db.prepare(`SELECT COUNT(*) as c FROM rooms`).get() as { c: number }).c;
  const activeDevices = db
    .prepare(
      `SELECT d.*, r.room_number, r.room_name
       FROM devices d
       JOIN rooms r ON r.id = d.room_id
       WHERE d.is_active = 1
       ORDER BY d.id ASC`
    )
    .all() as Array<{
    id: number;
    device_id: string;
    device_name: string;
    device_type: string;
    room_id: number;
    room_number: string;
    room_name: string;
    relay_channel: number;
    rated_wattage: number;
    current_status: 'ON' | 'OFF';
    connection_status: string;
    last_seen: string | null;
  }>;

  const totalLights = activeDevices.length;
  const lightsOnCount = activeDevices.filter((d) => d.current_status === 'ON').length;

  // Current power sum across active devices using latest reading of current operating_mode
  let currentPowerW = 0;
  for (const dev of activeDevices) {
    const latest = db
      .prepare(
        `SELECT power_watts FROM energy_readings
         WHERE device_id = ? AND reading_source = ?
         ORDER BY id DESC LIMIT 1`
      )
      .get(dev.device_id, mode) as { power_watts: number } | undefined;
    if (latest) {
      currentPowerW += latest.power_watts;
    }
  }

  const totalEnergyRow = db
    .prepare(`SELECT COALESCE(SUM(energy_kwh), 0) as total_kwh FROM energy_readings WHERE reading_source = ?`)
    .get(mode) as { total_kwh: number };
  const totalEnergyKwh = Number(totalEnergyRow.total_kwh.toFixed(4));
  const estimatedCost = Number(
    (totalEnergyKwh * tariff.rate_per_kwh + tariff.fixed_monthly_charge).toFixed(2)
  );

  const activeAnomaliesCount = (
    db
      .prepare(`SELECT COUNT(*) as c FROM anomaly_logs WHERE status = 'Active' AND reading_source = ?`)
      .get(mode) as { c: number }
  ).c;

  const unreadAlertsCount = (
    db
      .prepare(`SELECT COUNT(*) as c FROM alerts WHERE is_read = 0 AND reading_source = ?`)
      .get(mode) as { c: number }
  ).c;

  const hw = db
    .prepare(`SELECT * FROM hardware_status ORDER BY id ASC LIMIT 1`)
    .get() as Record<string, unknown>;

  let hardwareConnectionLabel = 'Simulation Active';
  if (mode === 'SIMULATION') {
    hardwareConnectionLabel = simConfig.is_running === 1 ? 'Virtual Simulator Online' : 'Simulator Paused';
  } else {
    hardwareConnectionLabel = hw?.esp32_online === 1 ? 'ESP32 Online' : 'ESP32 Offline';
  }

  // Last 24 hours hourly chart for the active reading_source
  const cutoff24h = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const rawHourly = db
    .prepare(
      `SELECT strftime('%H:00', recorded_at) as hour_label,
              ROUND(SUM(energy_kwh), 5) as kwh,
              ROUND(AVG(power_watts), 2) as avg_power_w
       FROM energy_readings
       WHERE reading_source = ? AND recorded_at >= ?
       GROUP BY strftime('%Y-%m-%d %H', recorded_at)
       ORDER BY recorded_at ASC`
    )
    .all(mode, cutoff24h);

  const recentControls = db
    .prepare(
      `SELECT c.*, r.room_number
       FROM appliance_controls c
       JOIN rooms r ON r.id = c.room_id
       ORDER BY c.id DESC LIMIT 6`
    )
    .all();

  const latestReadings = db
    .prepare(
      `SELECT e.*, r.room_number
       FROM energy_readings e
       JOIN rooms r ON r.id = e.room_id
       WHERE e.reading_source = ?
       ORDER BY e.id DESC LIMIT 8`
    )
    .all(mode);

  const latestAlerts = db
    .prepare(
      `SELECT a.*, r.room_number
       FROM alerts a
       JOIN rooms r ON r.id = a.room_id
       WHERE a.reading_source = ?
       ORDER BY a.id DESC LIMIT 5`
    )
    .all(mode);

  const pendingCommandCount = (
    db
      .prepare(`SELECT COUNT(*) as c FROM appliance_controls WHERE command_status = 'PENDING'`)
      .get() as { c: number }
  ).c;

  res.json({
    operating_mode: mode,
    simulation_running: simConfig.is_running === 1,
    simulation_interval_ms: simConfig.interval_ms,
    tariff,
    hardware: hw,
    totals: {
      total_rooms: totalRooms,
      total_lights: totalLights,
      lights_on_count: lightsOnCount,
      primary_device: activeDevices[0] || null,
      current_power_w: Number(currentPowerW.toFixed(2)),
      total_energy_kwh: totalEnergyKwh,
      estimated_cost: estimatedCost,
      active_anomalies_count: activeAnomaliesCount,
      unread_alerts_count: unreadAlertsCount,
      pending_commands_count: pendingCommandCount,
      hardware_connection_label: hardwareConnectionLabel,
    },
    devices: activeDevices,
    daily_chart: rawHourly,
    recent_controls: recentControls,
    latest_readings: latestReadings,
    latest_alerts: latestAlerts,
  });
});

// ============================================================================
// 3. ROOMS & DYNAMIC DEVICES ROUTES
// ============================================================================
app.get('/api/rooms', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  const mode = getOperatingMode();
  const tariff = getActiveTariff();

  const rooms = db.prepare(`SELECT * FROM rooms ORDER BY room_number ASC`).all() as Array<{
    id: number;
    room_number: string;
    room_name: string;
    building: string;
    floor: string;
    status: string;
    created_at: string;
  }>;

  const enriched = rooms.map((r) => {
    const devices = db
      .prepare(`SELECT * FROM devices WHERE room_id = ? AND is_active = 1 ORDER BY relay_channel ASC`)
      .all(r.id) as Array<{ device_id: string; current_status: 'ON' | 'OFF' }>;

    let roomPowerW = 0;
    for (const d of devices) {
      const latest = db
        .prepare(
          `SELECT power_watts FROM energy_readings
           WHERE device_id = ? AND reading_source = ?
           ORDER BY id DESC LIMIT 1`
        )
        .get(d.device_id, mode) as { power_watts: number } | undefined;
      if (latest) roomPowerW += latest.power_watts;
    }

    const kwhRow = db
      .prepare(
        `SELECT COALESCE(SUM(energy_kwh), 0) as kwh
         FROM energy_readings
         WHERE room_id = ? AND reading_source = ?`
      )
      .get(r.id, mode) as { kwh: number };

    return {
      ...r,
      device_count: devices.length,
      lights_on_count: devices.filter((d) => d.current_status === 'ON').length,
      current_power_w: Number(roomPowerW.toFixed(2)),
      total_energy_kwh: Number(kwhRow.kwh.toFixed(4)),
      estimated_cost: Number((kwhRow.kwh * tariff.rate_per_kwh).toFixed(2)),
    };
  });

  res.json({ rooms: enriched, tariff, operating_mode: mode });
});

app.post('/api/rooms', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const roomNumber = String(req.body?.room_number || '').trim();
  const roomName = String(req.body?.room_name || '').trim();
  const building = String(req.body?.building || '').trim();
  const floor = String(req.body?.floor || '').trim();

  if (!roomNumber || !roomName || !building || !floor) {
    res.status(400).json({ error: 'Room number, room name, building, and floor are required.' });
    return;
  }

  const exists = db.prepare(`SELECT id FROM rooms WHERE room_number = ?`).get(roomNumber);
  if (exists) {
    res.status(409).json({ error: `Room ${roomNumber} is already registered.` });
    return;
  }

  const nowIso = toIsoNow();
  const result = db
    .prepare(
      `INSERT INTO rooms (room_number, room_name, building, floor, status, created_at)
       VALUES (?, ?, ?, ?, 'Active', ?)`
    )
    .run(roomNumber, roomName, building, floor, nowIso);

  const created = db.prepare(`SELECT * FROM rooms WHERE id = ?`).get(Number(result.lastInsertRowid));
  res.status(201).json({ room: created });
});

app.delete('/api/rooms/:room_id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const roomIdParam = req.params.room_id;
  const room = db
    .prepare(`SELECT id, room_number, room_name FROM rooms WHERE id = ? OR room_number = ? LIMIT 1`)
    .get(roomIdParam, roomIdParam) as
    | { id: number; room_number: string; room_name: string }
    | undefined;

  if (!room) {
    res.status(404).json({ error: 'Room not found.' });
    return;
  }

  const deleteRoomTx = db.transaction(() => {
    db.prepare(`DELETE FROM alerts WHERE room_id = ?`).run(room.id);
    db.prepare(`DELETE FROM devices WHERE room_id = ?`).run(room.id);
    db.prepare(`DELETE FROM rooms WHERE id = ?`).run(room.id);
  });

  deleteRoomTx();
  res.json({
    success: true,
    message: `Room ${room.room_number} (${room.room_name}) and its appliances were removed.`,
  });
});

app.get('/api/rooms/:room_id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const roomIdParam = req.params.room_id;
  const room = db
    .prepare(`SELECT * FROM rooms WHERE id = ? OR room_number = ? LIMIT 1`)
    .get(roomIdParam, roomIdParam) as
    | {
        id: number;
        room_number: string;
        room_name: string;
        building: string;
        floor: string;
        status: string;
        created_at: string;
      }
    | undefined;

  if (!room) {
    res.status(404).json({ error: 'Requested classroom not found.' });
    return;
  }

  const mode = getOperatingMode();
  const tariff = getActiveTariff();

  const devices = db
    .prepare(`SELECT * FROM devices WHERE room_id = ? ORDER BY is_active DESC, relay_channel ASC`)
    .all(room.id) as Array<{
    id: number;
    device_id: string;
    device_name: string;
    device_type: string;
    room_id: number;
    relay_channel: number;
    gpio_pin: number;
    rated_wattage: number;
    current_status: 'ON' | 'OFF';
    connection_status: string;
    is_active: number;
    last_seen: string | null;
  }>;

  const devicesWithReadings = devices.map((d) => {
    const latest = db
      .prepare(
        `SELECT voltage, current_amp, power_watts, energy_kwh, recorded_at
         FROM energy_readings
         WHERE device_id = ? AND reading_source = ?
         ORDER BY id DESC LIMIT 1`
      )
      .get(d.device_id, mode) as
      | {
          voltage: number;
          current_amp: number;
          power_watts: number;
          energy_kwh: number;
          recorded_at: string;
        }
      | undefined;

    const totalDevKwh = (
      db
        .prepare(
          `SELECT COALESCE(SUM(energy_kwh), 0) as kwh
           FROM energy_readings
           WHERE device_id = ? AND reading_source = ?`
        )
        .get(d.device_id, mode) as { kwh: number }
    ).kwh;

    const pendingCmd = db
      .prepare(
        `SELECT id, command, requested_at FROM appliance_controls
         WHERE device_id = ? AND command_status = 'PENDING'
         ORDER BY id DESC LIMIT 1`
      )
      .get(d.device_id);

    return {
      ...d,
      latest_reading: latest || null,
      total_energy_kwh: Number(totalDevKwh.toFixed(4)),
      pending_command: pendingCmd || null,
    };
  });

  const activeDevices = devicesWithReadings.filter((d) => d.is_active === 1);
  const totalPowerW = activeDevices.reduce(
    (acc, d) => acc + (d.latest_reading ? d.latest_reading.power_watts : 0),
    0
  );
  const totalRoomKwh = (
    db
      .prepare(
        `SELECT COALESCE(SUM(energy_kwh), 0) as kwh
         FROM energy_readings WHERE room_id = ? AND reading_source = ?`
      )
      .get(room.id, mode) as { kwh: number }
  ).kwh;

  const cutoff14d = new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString();
  const dailySeries = db
    .prepare(
      `SELECT strftime('%m-%d', recorded_at) as day_label,
              ROUND(SUM(energy_kwh), 4) as kwh,
              ROUND(AVG(power_watts), 2) as avg_power_w
       FROM energy_readings
       WHERE room_id = ? AND reading_source = ? AND recorded_at >= ?
       GROUP BY strftime('%Y-%m-%d', recorded_at)
       ORDER BY recorded_at ASC`
    )
    .all(room.id, mode, cutoff14d);

  res.json({
    room,
    operating_mode: mode,
    tariff,
    summary: {
      registered_lights: activeDevices.length,
      lights_on: activeDevices.filter((d) => d.current_status === 'ON').length,
      total_power_w: Number(totalPowerW.toFixed(2)),
      total_energy_kwh: Number(totalRoomKwh.toFixed(4)),
      estimated_cost: Number((totalRoomKwh * tariff.rate_per_kwh).toFixed(2)),
    },
    devices: devicesWithReadings,
    energy_chart: dailySeries,
  });
});

app.get('/api/rooms/:room_id/devices', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const devices = db
    .prepare(`SELECT * FROM devices WHERE room_id = ? AND is_active = 1 ORDER BY relay_channel ASC`)
    .all(req.params.room_id);
  res.json({ devices });
});

app.post('/api/rooms/:room_id/devices', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const roomId = Number(req.params.room_id);
  const room = db.prepare(`SELECT id, room_number FROM rooms WHERE id = ?`).get(roomId) as
    | { id: number; room_number: string }
    | undefined;

  if (!room) {
    res.status(404).json({ error: 'Target room does not exist.' });
    return;
  }

  const deviceId = String(req.body?.device_id || '').trim().toUpperCase();
  const deviceName = String(req.body?.device_name || '').trim();
  const deviceType = String(req.body?.device_type || 'Light').trim();
  const relayChannel = Number(req.body?.relay_channel);
  const gpioPin = Number(req.body?.gpio_pin || 27);
  const ratedWattage = Number(req.body?.rated_wattage || 36.0);

  if (!deviceId || !deviceName || !Number.isInteger(relayChannel) || relayChannel < 1) {
    res.status(400).json({
      error: 'Valid device_id, device_name, and positive integer relay_channel are required.',
    });
    return;
  }

  const dupDevice = db.prepare(`SELECT id FROM devices WHERE device_id = ?`).get(deviceId);
  if (dupDevice) {
    res.status(409).json({ error: `Device ID ${deviceId} is already registered.` });
    return;
  }

  const dupChannel = db
    .prepare(`SELECT id FROM devices WHERE room_id = ? AND relay_channel = ?`)
    .get(roomId, relayChannel);
  if (dupChannel) {
    res.status(409).json({
      error: `Relay Channel ${relayChannel} is already assigned in Room ${room.room_number}.`,
    });
    return;
  }

  const mode = getOperatingMode();
  const nowIso = toIsoNow();

  const result = db
    .prepare(
      `INSERT INTO devices (
        device_id, device_name, device_type, room_id, relay_channel, gpio_pin,
        rated_wattage, current_status, connection_status, is_active, last_seen, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'OFF', ?, 1, ?, ?)`
    )
    .run(
      deviceId,
      deviceName,
      deviceType,
      roomId,
      relayChannel,
      gpioPin,
      ratedWattage,
      mode === 'SIMULATION' ? 'Simulation' : 'Offline',
      nowIso,
      nowIso
    );

  const created = db.prepare(`SELECT * FROM devices WHERE id = ?`).get(Number(result.lastInsertRowid));
  res.status(201).json({ device: created });
});

app.get('/api/devices', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  const mode = getOperatingMode();
  const devices = db
    .prepare(
      `SELECT d.*, r.room_number, r.room_name, r.building, r.floor
       FROM devices d
       JOIN rooms r ON r.id = d.room_id
       ORDER BY r.room_number ASC, d.relay_channel ASC`
    )
    .all() as Array<Record<string, unknown> & { device_id: string }>;

  const enriched = devices.map((d) => {
    const lastCmd = db
      .prepare(
        `SELECT id, command, command_status, execution_mode, requested_at, executed_at, response_ms, failure_reason
         FROM appliance_controls
         WHERE device_id = ?
         ORDER BY id DESC LIMIT 1`
      )
      .get(d.device_id);

    const latestReading = db
      .prepare(
        `SELECT voltage, current_amp, power_watts, energy_kwh, recorded_at
         FROM energy_readings
         WHERE device_id = ? AND reading_source = ?
         ORDER BY id DESC LIMIT 1`
      )
      .get(d.device_id, mode);

    return {
      ...d,
      last_command: lastCmd || null,
      latest_reading: latestReading || null,
    };
  });

  res.json({ devices: enriched, operating_mode: mode });
});

app.get('/api/devices/:device_id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const dev = db
    .prepare(
      `SELECT d.*, r.room_number, r.room_name
       FROM devices d JOIN rooms r ON r.id = d.room_id
       WHERE d.device_id = ?`
    )
    .get(req.params.device_id);

  if (!dev) {
    res.status(404).json({ error: 'Device not found.' });
    return;
  }
  res.json({ device: dev });
});

app.patch('/api/devices/:device_id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const isActive = req.body?.is_active === false || req.body?.is_active === 0 ? 0 : 1;
  const dev = db
    .prepare(`SELECT id, device_id FROM devices WHERE device_id = ?`)
    .get(req.params.device_id) as { id: number; device_id: string } | undefined;

  if (!dev) {
    res.status(404).json({ error: 'Device not found.' });
    return;
  }

  db.prepare(`UPDATE devices SET is_active = ?, current_status = CASE WHEN ? = 0 THEN 'OFF' ELSE current_status END WHERE id = ?`).run(
    isActive,
    isActive,
    dev.id
  );
  const updated = db.prepare(`SELECT * FROM devices WHERE id = ?`).get(dev.id);
  res.json({ device: updated });
});

app.delete('/api/devices/:device_id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const dev = db
    .prepare(`SELECT id, device_id, device_name FROM devices WHERE device_id = ?`)
    .get(req.params.device_id) as { id: number; device_id: string; device_name: string } | undefined;

  if (!dev) {
    res.status(404).json({ error: 'Appliance not found.' });
    return;
  }

  const deleteDeviceTx = db.transaction(() => {
    db.prepare(`DELETE FROM alerts WHERE device_id = ?`).run(dev.device_id);
    db.prepare(`DELETE FROM devices WHERE id = ?`).run(dev.id);
  });

  deleteDeviceTx();
  res.json({
    success: true,
    message: `${dev.device_id} (${dev.device_name}) was removed.`,
  });
});

// ============================================================================
// 4. APPLIANCE CONTROL ROUTES (STRICT PENDING -> CONFIRMED / FAILED HANDSHAKE)
// ============================================================================
app.post('/api/control', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const deviceId = String(req.body?.device_id || '').trim();
  const command = String(req.body?.command || '').trim().toUpperCase();

  if (command !== 'ON' && command !== 'OFF') {
    res.status(400).json({ error: 'Command must be either ON or OFF.' });
    return;
  }

  const device = db
    .prepare(`SELECT id, device_id, room_id, is_active FROM devices WHERE device_id = ?`)
    .get(deviceId) as { id: number; device_id: string; room_id: number; is_active: number } | undefined;

  if (!device || device.is_active !== 1) {
    res.status(404).json({ error: 'Active target appliance not found.' });
    return;
  }

  const existingPending = db
    .prepare(
      `SELECT id FROM appliance_controls
       WHERE device_id = ? AND command_status = 'PENDING'
       LIMIT 1`
    )
    .get(deviceId) as { id: number } | undefined;

  if (existingPending) {
    res.status(409).json({
      error: `A command (#${existingPending.id}) is already pending confirmation for ${deviceId}.`,
    });
    return;
  }

  const mode = getOperatingMode();
  const nowIso = toIsoNow();

  const insertRes = db
    .prepare(
      `INSERT INTO appliance_controls (
        device_id, room_id, command, requested_by, execution_mode, command_status, requested_at
      ) VALUES (?, ?, ?, ?, ?, 'PENDING', ?)`
    )
    .run(device.device_id, device.room_id, command, req.user!.username, mode, nowIso);

  const created = db
    .prepare(`SELECT * FROM appliance_controls WHERE id = ?`)
    .get(Number(insertRes.lastInsertRowid));

  res.status(202).json({
    control: created,
    message:
      mode === 'SIMULATION'
        ? `Command queued (PENDING). Waiting for SmartWatt Simulator confirmation...`
        : `Command queued (PENDING). Waiting for ESP32_NODE_101 acknowledgement...`,
  });
});

app.post('/api/rooms/:room_id/control', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const roomId = Number(req.params.room_id);
  const command = String(req.body?.command || '').trim().toUpperCase();

  if (command !== 'ON' && command !== 'OFF') {
    res.status(400).json({ error: 'Group command must be ON or OFF.' });
    return;
  }

  const devices = db
    .prepare(`SELECT device_id, room_id, current_status FROM devices WHERE room_id = ? AND is_active = 1`)
    .all(roomId) as Array<{ device_id: string; room_id: number; current_status: 'ON' | 'OFF' }>;

  if (devices.length === 0) {
    res.status(404).json({ error: 'No active lights registered in this room.' });
    return;
  }

  const mode = getOperatingMode();
  const nowIso = toIsoNow();
  const queuedIds: number[] = [];

  const enqueueTx = db.transaction(() => {
    for (const dev of devices) {
      if (dev.current_status === command) continue;
      const pending = db
        .prepare(
          `SELECT id FROM appliance_controls WHERE device_id = ? AND command_status = 'PENDING'`
        )
        .get(dev.device_id);
      if (pending) continue;

      const r = db
        .prepare(
          `INSERT INTO appliance_controls (
            device_id, room_id, command, requested_by, execution_mode, command_status, requested_at
          ) VALUES (?, ?, ?, ?, ?, 'PENDING', ?)`
        )
        .run(dev.device_id, dev.room_id, command, req.user!.username, mode, nowIso);
      queuedIds.push(Number(r.lastInsertRowid));
    }
  });

  enqueueTx();
  if (queuedIds.length === 0) {
    res.json({
      queued_count: 0,
      command_ids: [],
      message: `All active lights in this room are already ${command}.`,
    });
    return;
  }

  res.status(202).json({
    queued_count: queuedIds.length,
    command_ids: queuedIds,
    message: `Queued ${command} command for ${queuedIds.length} appliance(s). Waiting for execution confirmation.`,
  });
});

app.get('/api/control/history', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const statusFilter = String(req.query.status || 'ALL').toUpperCase();
  const limit = Math.min(100, Math.max(10, Number(req.query.limit || 40)));

  let sql = `
    SELECT c.*, r.room_number, d.device_name, d.relay_channel
    FROM appliance_controls c
    JOIN rooms r ON r.id = c.room_id
    JOIN devices d ON d.device_id = c.device_id
  `;
  const params: unknown[] = [];

  if (statusFilter === 'PENDING' || statusFilter === 'CONFIRMED' || statusFilter === 'FAILED') {
    sql += ` WHERE c.command_status = ?`;
    params.push(statusFilter);
  }

  sql += ` ORDER BY c.id DESC LIMIT ?`;
  params.push(limit);

  const history = db.prepare(sql).all(...params);
  res.json({ history });
});

app.get('/api/control/status', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  const counts = db
    .prepare(
      `SELECT
         SUM(CASE WHEN command_status = 'PENDING' THEN 1 ELSE 0 END) as pending_count,
         SUM(CASE WHEN command_status = 'CONFIRMED' THEN 1 ELSE 0 END) as confirmed_count,
         SUM(CASE WHEN command_status = 'FAILED' THEN 1 ELSE 0 END) as failed_count,
         MAX(requested_at) as last_command_at
       FROM appliance_controls`
    )
    .get() as {
    pending_count: number | null;
    confirmed_count: number | null;
    failed_count: number | null;
    last_command_at: string | null;
  };

  res.json({
    pending_count: counts.pending_count || 0,
    confirmed_count: counts.confirmed_count || 0,
    failed_count: counts.failed_count || 0,
    last_command_at: counts.last_command_at,
  });
});

// ============================================================================
// 5. ENERGY MONITORING & ANALYTICS ROUTES
// ============================================================================
app.get('/api/readings/latest', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const source =
    req.query.source === 'HARDWARE' || req.query.source === 'SIMULATION'
      ? String(req.query.source)
      : getOperatingMode();

  const devices = db
    .prepare(
      `SELECT d.device_id, d.device_name, d.current_status, d.rated_wattage, d.relay_channel, r.room_number, r.room_name
       FROM devices d
       JOIN rooms r ON r.id = d.room_id
       WHERE d.is_active = 1`
    )
    .all() as Array<{
    device_id: string;
    device_name: string;
    current_status: 'ON' | 'OFF';
    rated_wattage: number;
    relay_channel: number;
    room_number: string;
    room_name: string;
  }>;

  const readings = devices.map((d) => {
    const latest = db
      .prepare(
        `SELECT * FROM energy_readings
         WHERE device_id = ? AND reading_source = ?
         ORDER BY id DESC LIMIT 1`
      )
      .get(d.device_id, source);

    const cumulativeKwh = (
      db
        .prepare(
          `SELECT COALESCE(SUM(energy_kwh), 0) as total_kwh
           FROM energy_readings
           WHERE device_id = ? AND reading_source = ?`
        )
        .get(d.device_id, source) as { total_kwh: number }
    ).total_kwh;

    return {
      device: d,
      reading: latest || null,
      cumulative_kwh: Number(cumulativeKwh.toFixed(4)),
    };
  });

  res.json({ source, items: readings });
});

app.get('/api/readings/history', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const source =
    req.query.source === 'HARDWARE' || req.query.source === 'SIMULATION'
      ? String(req.query.source)
      : getOperatingMode();
  const limit = Math.min(120, Math.max(10, Number(req.query.limit || 40)));
  const deviceId = req.query.device_id ? String(req.query.device_id) : null;

  let sql = `
    SELECT e.*, r.room_number, d.device_name
    FROM energy_readings e
    JOIN rooms r ON r.id = e.room_id
    JOIN devices d ON d.device_id = e.device_id
    WHERE e.reading_source = ?
  `;
  const params: unknown[] = [source];

  if (deviceId) {
    sql += ` AND e.device_id = ?`;
    params.push(deviceId);
  }

  sql += ` ORDER BY e.id DESC LIMIT ?`;
  params.push(limit);

  const readings = db.prepare(sql).all(...params);
  res.json({ source, readings });
});

app.post('/api/readings', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const deviceId = String(req.body?.device_id || 'LIGHT_01').trim();
  const voltage = Number(req.body?.voltage ?? 230.0);
  const powerWatts = Number(req.body?.power_watts ?? 0.0);
  const pf = Number(req.body?.power_factor ?? 0.96);
  const currentAmp = Number(
    req.body?.current_amp ?? (powerWatts > 0 && voltage > 0 ? powerWatts / (voltage * pf) : 0)
  );
  const energyKwh = Number(req.body?.energy_kwh ?? powerWatts / 1000 / 60);

  const dev = db
    .prepare(
      `SELECT d.device_id, d.room_id, d.rated_wattage, d.current_status, r.room_number
       FROM devices d JOIN rooms r ON r.id = d.room_id
       WHERE d.device_id = ?`
    )
    .get(deviceId) as
    | {
        device_id: string;
        room_id: number;
        rated_wattage: number;
        current_status: 'ON' | 'OFF';
        room_number: string;
      }
    | undefined;

  if (!dev) {
    res.status(404).json({ error: 'Device not found.' });
    return;
  }

  const prev = db
    .prepare(
      `SELECT power_watts FROM energy_readings
       WHERE device_id = ? AND reading_source = 'SIMULATION'
       ORDER BY id DESC LIMIT 1`
    )
    .get(dev.device_id) as { power_watts: number } | undefined;

  const nowIso = toIsoNow();
  const insertRes = db
    .prepare(
      `INSERT INTO energy_readings (
        device_id, room_id, voltage, current_amp, power_watts, energy_kwh,
        power_factor, frequency_hz, reading_source, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 50.0, 'SIMULATION', ?)`
    )
    .run(
      dev.device_id,
      dev.room_id,
      Number(voltage.toFixed(2)),
      Number(currentAmp.toFixed(4)),
      Number(powerWatts.toFixed(2)),
      Number(energyKwh.toFixed(6)),
      pf,
      nowIso
    );

  const anomalyIds = evaluateReadingForAnomalies({
    room_id: dev.room_id,
    room_number: dev.room_number,
    device_id: dev.device_id,
    device_status: dev.current_status,
    rated_wattage: dev.rated_wattage,
    voltage,
    power_watts: powerWatts,
    previous_power_watts: prev ? prev.power_watts : null,
    reading_source: 'SIMULATION',
    recorded_at: nowIso,
    bypassCooldown: true,
  });

  res.status(201).json({
    id: Number(insertRes.lastInsertRowid),
    anomalies_detected: anomalyIds.length,
  });
});

app.get('/api/rooms/:room_id/analytics', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const roomParam = req.params.room_id;
  const room = db
    .prepare(`SELECT id, room_number, room_name FROM rooms WHERE id = ? OR room_number = ? LIMIT 1`)
    .get(roomParam, roomParam) as { id: number; room_number: string; room_name: string } | undefined;

  if (!room) {
    res.status(404).json({ error: 'Room not found.' });
    return;
  }

  const period = String(req.query.period || 'daily').toLowerCase();
  const source =
    req.query.source === 'HARDWARE' || req.query.source === 'SIMULATION'
      ? String(req.query.source)
      : getOperatingMode();
  const tariff = getActiveTariff();

  let series: Array<{ label: string; kwh: number; avg_power_w: number; peak_power_w: number }> = [];
  let currentWindowKwh = 0;
  let previousWindowKwh = 0;

  if (period === 'hourly') {
    const cutoff = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const prevCutoff = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
    series = db
      .prepare(
        `SELECT strftime('%H:00', recorded_at) as label,
                ROUND(SUM(energy_kwh), 5) as kwh,
                ROUND(AVG(power_watts), 2) as avg_power_w,
                ROUND(MAX(power_watts), 2) as peak_power_w
         FROM energy_readings
         WHERE room_id = ? AND reading_source = ? AND recorded_at >= ?
         GROUP BY strftime('%Y-%m-%d %H', recorded_at)
         ORDER BY recorded_at ASC`
      )
      .all(room.id, source, cutoff) as typeof series;

    currentWindowKwh = series.reduce((s, r) => s + r.kwh, 0);
    previousWindowKwh = (
      db
        .prepare(
          `SELECT COALESCE(SUM(energy_kwh), 0) as kwh FROM energy_readings
           WHERE room_id = ? AND reading_source = ? AND recorded_at >= ? AND recorded_at < ?`
        )
        .get(room.id, source, prevCutoff, cutoff) as { kwh: number }
    ).kwh;
  } else if (period === 'weekly') {
    const cutoff = new Date(Date.now() - 28 * 24 * 3600 * 1000).toISOString();
    series = db
      .prepare(
        `SELECT 'Week ' || strftime('%W', recorded_at) as label,
                ROUND(SUM(energy_kwh), 4) as kwh,
                ROUND(AVG(power_watts), 2) as avg_power_w,
                ROUND(MAX(power_watts), 2) as peak_power_w
         FROM energy_readings
         WHERE room_id = ? AND reading_source = ? AND recorded_at >= ?
         GROUP BY strftime('%Y-%W', recorded_at)
         ORDER BY recorded_at ASC`
      )
      .all(room.id, source, cutoff) as typeof series;

    if (series.length >= 2) {
      currentWindowKwh = series[series.length - 1].kwh;
      previousWindowKwh = series[series.length - 2].kwh;
    } else {
      currentWindowKwh = series.reduce((s, r) => s + r.kwh, 0);
    }
  } else if (period === 'monthly') {
    series = db
      .prepare(
        `SELECT strftime('%Y-%m', recorded_at) as label,
                ROUND(SUM(energy_kwh), 4) as kwh,
                ROUND(AVG(power_watts), 2) as avg_power_w,
                ROUND(MAX(power_watts), 2) as peak_power_w
         FROM energy_readings
         WHERE room_id = ? AND reading_source = ?
         GROUP BY strftime('%Y-%m', recorded_at)
         ORDER BY recorded_at ASC`
      )
      .all(room.id, source) as typeof series;

    if (series.length >= 2) {
      currentWindowKwh = series[series.length - 1].kwh;
      previousWindowKwh = series[series.length - 2].kwh;
    } else {
      currentWindowKwh = series.reduce((s, r) => s + r.kwh, 0);
    }
  } else {
    // Default: daily (14 days)
    const cutoff = new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString();
    const prevCutoff = new Date(Date.now() - 28 * 24 * 3600 * 1000).toISOString();
    series = db
      .prepare(
        `SELECT strftime('%Y-%m-%d', recorded_at) as label,
                ROUND(SUM(energy_kwh), 6) as kwh,
                ROUND(AVG(power_watts), 2) as avg_power_w,
                ROUND(MAX(power_watts), 2) as peak_power_w
         FROM energy_readings
         WHERE room_id = ? AND reading_source = ? AND recorded_at >= ?
         GROUP BY strftime('%Y-%m-%d', recorded_at)
         ORDER BY recorded_at ASC`
      )
      .all(room.id, source, cutoff) as typeof series;

    currentWindowKwh = series.reduce((s, r) => s + r.kwh, 0);
    previousWindowKwh = (
      db
        .prepare(
          `SELECT COALESCE(SUM(energy_kwh), 0) as kwh FROM energy_readings
           WHERE room_id = ? AND reading_source = ? AND recorded_at >= ? AND recorded_at < ?`
        )
        .get(room.id, source, prevCutoff, cutoff) as { kwh: number }
    ).kwh;
  }

  const enrichedSeries = series.map((item) => ({
    ...item,
    estimated_cost: Number((item.kwh * tariff.rate_per_kwh).toFixed(2)),
  }));

  const totalKwh = Number(enrichedSeries.reduce((s, i) => s + i.kwh, 0).toFixed(4));
  const totalCost = Number((totalKwh * tariff.rate_per_kwh).toFixed(2));
  const peakEntry =
    enrichedSeries.length > 0
      ? enrichedSeries.reduce((best, cur) => (cur.kwh > best.kwh ? cur : best), enrichedSeries[0])
      : null;

  const comparisonPct =
    previousWindowKwh > 0
      ? Number((((currentWindowKwh - previousWindowKwh) / previousWindowKwh) * 100).toFixed(1))
      : 0;

  res.json({
    room,
    period,
    source,
    tariff,
    summary: {
      total_kwh: totalKwh,
      total_cost: totalCost,
      current_window_kwh: Number(currentWindowKwh.toFixed(4)),
      previous_window_kwh: Number(previousWindowKwh.toFixed(4)),
      comparison_pct: comparisonPct,
      peak_period_label: peakEntry ? peakEntry.label : 'N/A',
      peak_period_kwh: peakEntry ? peakEntry.kwh : 0,
    },
    series: enrichedSeries,
  });
});

// ============================================================================
// 6. REPORTS & CSV EXPORT ROUTES
// ============================================================================
app.get('/api/reports/summary', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const period = String(req.query.period || 'daily').toLowerCase();
  const source =
    req.query.source === 'HARDWARE' || req.query.source === 'SIMULATION'
      ? String(req.query.source)
      : getOperatingMode();
  const tariff = getActiveTariff();

  let groupExpr = `strftime('%Y-%m-%d', e.recorded_at)`;
  let daysLookback = 14;
  if (period === 'weekly') {
    groupExpr = `strftime('%Y-W%W', e.recorded_at)`;
    daysLookback = 35;
  } else if (period === 'monthly') {
    groupExpr = `strftime('%Y-%m', e.recorded_at)`;
    daysLookback = 180;
  }

  const cutoff = new Date(Date.now() - daysLookback * 24 * 3600 * 1000).toISOString();

  const rows = db
    .prepare(
      `SELECT ${groupExpr} as period_label,
              r.room_number,
              r.room_name,
              e.device_id,
              COUNT(*) as sample_count,
              ROUND(AVG(e.voltage), 2) as avg_voltage_v,
              ROUND(AVG(e.power_watts), 2) as avg_power_w,
              ROUND(MAX(e.power_watts), 2) as peak_power_w,
              ROUND(SUM(e.energy_kwh), 5) as energy_kwh,
              e.reading_source
       FROM energy_readings e
       JOIN rooms r ON r.id = e.room_id
       WHERE e.reading_source = ? AND e.recorded_at >= ?
       GROUP BY ${groupExpr}, r.room_number, e.device_id
       ORDER BY period_label DESC`
    )
    .all(source, cutoff) as Array<{
    period_label: string;
    room_number: string;
    room_name: string;
    device_id: string;
    sample_count: number;
    avg_voltage_v: number;
    avg_power_w: number;
    peak_power_w: number;
    energy_kwh: number;
    reading_source: string;
  }>;

  const withCost = rows.map((row) => ({
    ...row,
    estimated_cost: Number((row.energy_kwh * tariff.rate_per_kwh).toFixed(2)),
  }));

  const totalKwh = Number(withCost.reduce((s, r) => s + r.energy_kwh, 0).toFixed(4));
  const totalCost = Number((totalKwh * tariff.rate_per_kwh).toFixed(2));
  const peakPowerW = withCost.reduce((m, r) => Math.max(m, r.peak_power_w), 0);

  res.json({
    period,
    source,
    tariff,
    totals: {
      row_count: withCost.length,
      total_kwh: totalKwh,
      total_cost: totalCost,
      peak_power_w: peakPowerW,
    },
    rows: withCost,
  });
});

app.get('/api/reports/export.csv', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const period = String(req.query.period || 'daily').toLowerCase();
  const source =
    req.query.source === 'HARDWARE' || req.query.source === 'SIMULATION'
      ? String(req.query.source)
      : getOperatingMode();
  const tariff = getActiveTariff();

  let groupExpr = `strftime('%Y-%m-%d', e.recorded_at)`;
  let daysLookback = 30;
  if (period === 'weekly') {
    groupExpr = `strftime('%Y-W%W', e.recorded_at)`;
    daysLookback = 60;
  } else if (period === 'monthly') {
    groupExpr = `strftime('%Y-%m', e.recorded_at)`;
    daysLookback = 180;
  }

  const cutoff = new Date(Date.now() - daysLookback * 24 * 3600 * 1000).toISOString();
  const rows = db
    .prepare(
      `SELECT ${groupExpr} as period_label,
              r.room_number,
              r.room_name,
              e.device_id,
              COUNT(*) as sample_count,
              ROUND(AVG(e.voltage), 2) as avg_voltage_v,
              ROUND(AVG(e.power_watts), 2) as avg_power_w,
              ROUND(MAX(e.power_watts), 2) as peak_power_w,
              ROUND(SUM(e.energy_kwh), 5) as energy_kwh,
              e.reading_source
       FROM energy_readings e
       JOIN rooms r ON r.id = e.room_id
       WHERE e.reading_source = ? AND e.recorded_at >= ?
       GROUP BY ${groupExpr}, r.room_number, e.device_id
       ORDER BY period_label DESC`
    )
    .all(source, cutoff) as Array<{
    period_label: string;
    room_number: string;
    room_name: string;
    device_id: string;
    sample_count: number;
    avg_voltage_v: number;
    avg_power_w: number;
    peak_power_w: number;
    energy_kwh: number;
    reading_source: string;
  }>;

  const header = [
    'Period',
    'Room Number',
    'Room Name',
    'Device ID',
    'Reading Source',
    'Samples',
    'Avg Voltage (V)',
    'Avg Power (W)',
    'Peak Power (W)',
    'Total Energy (kWh)',
    `Tariff Rate (${tariff.currency_symbol}/kWh)`,
    `Estimated Cost (${tariff.currency_symbol})`,
  ];

  const csvLines = [header.join(',')];
  for (const r of rows) {
    const cost = (r.energy_kwh * tariff.rate_per_kwh).toFixed(2);
    csvLines.push(
      [
        r.period_label,
        r.room_number,
        `"${r.room_name.replace(/"/g, '""')}"`,
        r.device_id,
        r.reading_source,
        r.sample_count,
        r.avg_voltage_v,
        r.avg_power_w,
        r.peak_power_w,
        r.energy_kwh,
        tariff.rate_per_kwh,
        cost,
      ].join(',')
    );
  }

  const filename = `smartwatt_${period}_report_${source.toLowerCase()}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csvLines.join('\n'));
});

// ============================================================================
// 7. ANOMALY DETECTION & ALERTS ROUTES
// ============================================================================
app.get('/api/anomalies', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const statusFilter = String(req.query.status || 'ALL');
  const source =
    req.query.source === 'HARDWARE' || req.query.source === 'SIMULATION'
      ? String(req.query.source)
      : getOperatingMode();

  let sql = `
    SELECT a.*, r.room_number, r.room_name, d.device_name
    FROM anomaly_logs a
    JOIN rooms r ON r.id = a.room_id
    JOIN devices d ON d.device_id = a.device_id
    WHERE a.reading_source = ?
  `;
  const params: unknown[] = [source];

  if (statusFilter === 'Active' || statusFilter === 'Resolved') {
    sql += ` AND a.status = ?`;
    params.push(statusFilter);
  }

  sql += ` ORDER BY a.id DESC LIMIT 100`;
  const anomalies = db.prepare(sql).all(...params);
  res.json({ source, anomalies });
});

app.patch('/api/anomalies/:id/resolve', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const nowIso = toIsoNow();
  db.prepare(`UPDATE anomaly_logs SET status = 'Resolved', resolved_at = ? WHERE id = ?`).run(
    nowIso,
    id
  );
  db.prepare(`UPDATE alerts SET is_read = 1 WHERE anomaly_id = ?`).run(id);
  res.json({ success: true, resolved_at: nowIso });
});

app.post('/api/anomalies/inject', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const mode = getOperatingMode();
  if (mode !== 'SIMULATION') {
    res.status(400).json({
      error: 'Simulated fault injection is only permitted in Simulation Mode.',
    });
    return;
  }

  const deviceId = String(req.body?.device_id || 'LIGHT_01').trim();
  const faultType = String(req.body?.anomaly_type || 'HIGH_POWER').trim() as
    | 'HIGH_POWER'
    | 'PHANTOM_LOAD_WHEN_OFF'
    | 'UNEXPECTED_CONSUMPTION'
    | 'RAPID_POWER_FLUCTUATION'
    | 'IRREGULAR_SENSOR_READING';

  const allowed = [
    'HIGH_POWER',
    'PHANTOM_LOAD_WHEN_OFF',
    'UNEXPECTED_CONSUMPTION',
    'RAPID_POWER_FLUCTUATION',
    'IRREGULAR_SENSOR_READING',
  ];
  if (!allowed.includes(faultType)) {
    res.status(400).json({ error: 'Unsupported simulated anomaly type.' });
    return;
  }

  try {
    const result = injectSimulatedAnomaly(deviceId, faultType);
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Injection failed.' });
  }
});

app.get('/api/alerts', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  const mode = getOperatingMode();
  const alerts = db
    .prepare(
      `SELECT a.*, r.room_number
       FROM alerts a
       JOIN rooms r ON r.id = a.room_id
       WHERE a.reading_source = ?
       ORDER BY a.id DESC LIMIT 50`
    )
    .all(mode);
  res.json({ alerts });
});

app.patch('/api/alerts/:alert_id/read', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  db.prepare(`UPDATE alerts SET is_read = 1 WHERE id = ?`).run(Number(req.params.alert_id));
  res.json({ success: true });
});

app.post('/api/alerts/read-all', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  db.prepare(`UPDATE alerts SET is_read = 1 WHERE is_read = 0`).run();
  res.json({ success: true });
});

// ============================================================================
// 8. SIMULATION CONTROL ROUTES
// ============================================================================
app.get('/api/simulation/status', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  const config = getSimConfig();
  const mode = getOperatingMode();
  res.json({
    operating_mode: mode,
    is_running: config.is_running === 1,
    interval_ms: config.interval_ms,
    nominal_voltage: config.nominal_voltage,
    auto_anomaly_enabled: config.auto_anomaly_enabled === 1,
  });
});

app.post('/api/simulation/start', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  setSimulationRunning(true);
  res.json({ is_running: true, message: 'SmartWatt simulation worker started.' });
});

app.post('/api/simulation/stop', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  setSimulationRunning(false);
  res.json({ is_running: false, message: 'SmartWatt simulation worker paused.' });
});

app.patch('/api/simulation/config', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const current = getSimConfig();
  const intervalMs = Math.max(
    2000,
    Math.min(30000, Number(req.body?.interval_ms ?? current.interval_ms))
  );
  const nominalVoltage = Math.max(
    200,
    Math.min(245, Number(req.body?.nominal_voltage ?? current.nominal_voltage))
  );
  const autoAnomaly =
    req.body?.auto_anomaly_enabled !== undefined
      ? req.body.auto_anomaly_enabled
        ? 1
        : 0
      : current.auto_anomaly_enabled;

  db.prepare(
    `UPDATE simulation_config
     SET interval_ms = ?, nominal_voltage = ?, auto_anomaly_enabled = ?, updated_at = ?
     WHERE id = 1`
  ).run(intervalMs, nominalVoltage, autoAnomaly, toIsoNow());

  restartSimulatorTimers();
  res.json({
    interval_ms: intervalMs,
    nominal_voltage: nominalVoltage,
    auto_anomaly_enabled: autoAnomaly === 1,
    message: 'Simulation parameters updated.',
  });
});

// ============================================================================
// 9. HARDWARE / ESP32 HTTP REST INTEGRATION ROUTES
// ============================================================================
app.get('/api/hardware/status', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  const hw = db.prepare(`SELECT * FROM hardware_status ORDER BY id ASC LIMIT 1`).get();
  const devices = db
    .prepare(
      `SELECT d.*, r.room_number, r.room_name
       FROM devices d
       JOIN rooms r ON r.id = d.room_id
       WHERE d.is_active = 1
       ORDER BY d.relay_channel ASC`
    )
    .all();

  const failedCommands = db
    .prepare(
      `SELECT c.*, r.room_number
       FROM appliance_controls c
       JOIN rooms r ON r.id = c.room_id
       WHERE c.command_status = 'FAILED'
       ORDER BY c.id DESC LIMIT 15`
    )
    .all();

  const simConfig = getSimConfig();
  res.json({
    hardware: hw,
    simulation_running: simConfig.is_running === 1,
    devices,
    failed_commands: failedCommands,
  });
});

// ESP32 Heartbeat Endpoint (Authenticated via X-Device-Key)
app.post('/api/hardware/heartbeat', (req: Request, res: Response) => {
  if (!verifyDeviceKey(req, res)) return;

  const nowIso = toIsoNow();
  const ip = String(req.body?.ip_address || req.ip || '192.168.1.101');
  const mac = String(req.body?.mac_address || '24:6F:28:AA:10:01');
  const rssi = Number(req.body?.wifi_rssi ?? -55);
  const fw = String(req.body?.firmware_version || 'v1.0.0-esp32');
  const pzemStatus = String(req.body?.pzem_sensor_status || 'Online (PZEM-004T)');

  db.prepare(
    `UPDATE hardware_status
     SET esp32_online = 1,
         ip_address = ?,
         mac_address = ?,
         wifi_rssi = ?,
         firmware_version = ?,
         pzem_sensor_status = ?,
         relay_module_status = 'ESP32 GPIO Relay Ready',
         last_heartbeat = ?,
         updated_at = ?`
  ).run(ip, mac, rssi, fw, pzemStatus, nowIso, nowIso);

  if (getOperatingMode() === 'HARDWARE') {
    db.prepare(`UPDATE devices SET connection_status = 'Online', last_seen = ? WHERE is_active = 1`).run(
      nowIso
    );
  }

  res.json({ status: 'ok', server_time: nowIso });
});

// ESP32 Command Polling Endpoint
app.get('/api/hardware/commands', (req: Request, res: Response) => {
  if (!verifyDeviceKey(req, res)) return;

  const roomId = Number(req.query.room_id || 1);
  const commands = db
    .prepare(
      `SELECT id, device_id, room_id, command, requested_at
       FROM appliance_controls
       WHERE room_id = ? AND execution_mode = 'HARDWARE' AND command_status = 'PENDING'
       ORDER BY id ASC`
    )
    .all(roomId);

  res.json({ commands });
});

// ESP32 Command Execution Result Acknowledgement Endpoint
app.post('/api/hardware/command-result', (req: Request, res: Response) => {
  if (!verifyDeviceKey(req, res)) return;

  const commandId = Number(req.body?.command_id);
  const status = String(req.body?.status || '').toUpperCase();
  const failureReason = req.body?.failure_reason ? String(req.body.failure_reason) : null;

  if (status !== 'CONFIRMED' && status !== 'FAILED') {
    res.status(400).json({ error: 'status must be CONFIRMED or FAILED.' });
    return;
  }

  const cmd = db
    .prepare(`SELECT id, device_id, command, requested_at FROM appliance_controls WHERE id = ?`)
    .get(commandId) as
    | { id: number; device_id: string; command: 'ON' | 'OFF'; requested_at: string }
    | undefined;

  if (!cmd) {
    res.status(404).json({ error: 'Command record not found.' });
    return;
  }

  const nowIso = toIsoNow();
  const latencyMs = Math.max(1, Date.now() - new Date(cmd.requested_at).getTime());

  db.prepare(
    `UPDATE appliance_controls
     SET command_status = ?, executed_at = ?, response_ms = ?, failure_reason = ?
     WHERE id = ?`
  ).run(status, nowIso, latencyMs, failureReason, cmd.id);

  if (status === 'CONFIRMED') {
    db.prepare(
      `UPDATE devices SET current_status = ?, connection_status = 'Online', last_seen = ? WHERE device_id = ?`
    ).run(cmd.command, nowIso, cmd.device_id);
  }

  res.json({ success: true, command_id: cmd.id, status });
});

// ESP32 PZEM-004T Hardware Telemetry Endpoint
app.post('/api/hardware/readings', (req: Request, res: Response) => {
  if (!verifyDeviceKey(req, res)) return;

  const deviceId = String(req.body?.device_id || 'LIGHT_01').trim();
  const voltage = Number(req.body?.voltage ?? 230.0);
  const currentAmp = Number(req.body?.current_amp ?? 0.0);
  const powerWatts = Number(req.body?.power_watts ?? 0.0);
  const energyKwh = Number(req.body?.energy_kwh ?? 0.0);
  const pf = Number(req.body?.power_factor ?? 0.96);
  const freq = Number(req.body?.frequency_hz ?? 50.0);

  const dev = db
    .prepare(
      `SELECT d.device_id, d.room_id, d.rated_wattage, d.current_status, r.room_number
       FROM devices d JOIN rooms r ON r.id = d.room_id
       WHERE d.device_id = ?`
    )
    .get(deviceId) as
    | {
        device_id: string;
        room_id: number;
        rated_wattage: number;
        current_status: 'ON' | 'OFF';
        room_number: string;
      }
    | undefined;

  if (!dev) {
    res.status(404).json({ error: 'Unknown device_id.' });
    return;
  }

  const prev = db
    .prepare(
      `SELECT power_watts FROM energy_readings
       WHERE device_id = ? AND reading_source = 'HARDWARE'
       ORDER BY id DESC LIMIT 1`
    )
    .get(dev.device_id) as { power_watts: number } | undefined;

  const nowIso = toIsoNow();
  db.prepare(
    `INSERT INTO energy_readings (
      device_id, room_id, voltage, current_amp, power_watts, energy_kwh,
      power_factor, frequency_hz, reading_source, recorded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'HARDWARE', ?)`
  ).run(dev.device_id, dev.room_id, voltage, currentAmp, powerWatts, energyKwh, pf, freq, nowIso);

  evaluateReadingForAnomalies({
    room_id: dev.room_id,
    room_number: dev.room_number,
    device_id: dev.device_id,
    device_status: dev.current_status,
    rated_wattage: dev.rated_wattage,
    voltage,
    power_watts: powerWatts,
    previous_power_watts: prev ? prev.power_watts : null,
    reading_source: 'HARDWARE',
    recorded_at: nowIso,
  });

  res.status(201).json({ status: 'recorded', source: 'HARDWARE' });
});

// ============================================================================
// 9b. DIRECT CLOUD RELAY & LIVE TELEMETRY ENDPOINTS (ESP32 <-> RENDER <-> UI)
// ============================================================================
interface LiveEsp32Telemetry {
  relayOn: boolean;
  voltageV: number;
  currentA: number;
  powerW: number;
  thresholdW: number;
  alert: boolean;
  message: string;
  updatedAt: string | null;
}

const initialPrimaryDevice = db
  .prepare(`SELECT current_status, rated_wattage FROM devices WHERE is_active = 1 ORDER BY relay_channel ASC LIMIT 1`)
  .get() as { current_status: string; rated_wattage: number } | undefined;

const liveEsp32State: LiveEsp32Telemetry = {
  relayOn: initialPrimaryDevice ? initialPrimaryDevice.current_status === 'ON' : false,
  voltageV: 0,
  currentA: 0,
  powerW: 0,
  thresholdW: initialPrimaryDevice ? Number((initialPrimaryDevice.rated_wattage * 1.35).toFixed(2)) : 48.6,
  alert: false,
  message: 'Awaiting ESP32 telemetry...',
  updatedAt: null,
};

let lastTelemetryPersistMs: number | null = null;

function syncPrimaryDeviceRelay(relayOn: boolean, nowIso: string): void {
  const dev = db
    .prepare(`SELECT device_id, room_id FROM devices WHERE is_active = 1 ORDER BY relay_channel ASC LIMIT 1`)
    .get() as { device_id: string; room_id: number } | undefined;

  if (!dev) return;

  const command = relayOn ? 'ON' : 'OFF';
  db.prepare(`UPDATE devices SET current_status = ?, last_seen = ? WHERE device_id = ?`).run(
    command,
    nowIso,
    dev.device_id
  );

  db.prepare(
    `INSERT INTO appliance_controls (
      device_id, room_id, command, requested_by, execution_mode, command_status, requested_at, executed_at, response_ms
    ) VALUES (?, ?, ?, 'admin', 'HARDWARE', 'CONFIRMED', ?, ?, 25)`
  ).run(dev.device_id, dev.room_id, command, nowIso, nowIso);
}

// ESP32 Telemetry Push Endpoint (no auto-shutoff on alert; persists to SQLite for graphs, analytics, reports, and anomalies)
app.post('/api/telemetry', (req: Request, res: Response) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const nowIso = toIsoNow();
  const nowMs = Date.now();

  const rawVoltage = body.voltageV ?? body.voltage;
  const rawCurrent = body.currentA ?? body.current;
  const rawPower = body.powerW ?? body.power;
  const rawThreshold = body.thresholdW;
  const rawPf = body.power_factor ?? body.powerFactor;
  const rawFreq = body.frequency_hz ?? body.frequencyHz;
  const rawEnergy = body.energy_kwh ?? body.energyKwh;

  if (typeof body.relayOn === 'boolean') {
    liveEsp32State.relayOn = body.relayOn;
  }
  if (rawVoltage !== undefined && Number.isFinite(Number(rawVoltage))) {
    liveEsp32State.voltageV = Number(rawVoltage);
  }
  if (rawCurrent !== undefined && Number.isFinite(Number(rawCurrent))) {
    liveEsp32State.currentA = Number(rawCurrent);
  }
  if (rawPower !== undefined && Number.isFinite(Number(rawPower))) {
    liveEsp32State.powerW = Number(rawPower);
  }
  if (rawThreshold !== undefined && Number.isFinite(Number(rawThreshold))) {
    liveEsp32State.thresholdW = Number(rawThreshold);
  }

  const thresholdExceeded = liveEsp32State.powerW > liveEsp32State.thresholdW;
  liveEsp32State.alert = typeof body.alert === 'boolean' ? body.alert : thresholdExceeded;

  if (typeof body.message === 'string') {
    liveEsp32State.message = body.message;
  } else if (liveEsp32State.alert) {
    liveEsp32State.message = `Power ${liveEsp32State.powerW.toFixed(2)} W exceeded threshold ${liveEsp32State.thresholdW.toFixed(2)} W (Alert Only)`;
  } else {
    liveEsp32State.message = 'Normal operation';
  }

  liveEsp32State.updatedAt = nowIso;

  // Persist reading into SQLite energy_readings (HARDWARE) for graphs, analytics, and reports
  const targetDeviceId = String(body.device_id || '').trim();
  const dev = (
    targetDeviceId
      ? db
          .prepare(
            `SELECT d.device_id, d.room_id, d.rated_wattage, d.current_status, r.room_number
             FROM devices d JOIN rooms r ON r.id = d.room_id
             WHERE d.device_id = ? AND d.is_active = 1`
          )
          .get(targetDeviceId)
      : db
          .prepare(
            `SELECT d.device_id, d.room_id, d.rated_wattage, d.current_status, r.room_number
             FROM devices d JOIN rooms r ON r.id = d.room_id
             WHERE d.is_active = 1
             ORDER BY d.relay_channel ASC LIMIT 1`
          )
          .get()
  ) as
    | {
        device_id: string;
        room_id: number;
        rated_wattage: number;
        current_status: 'ON' | 'OFF';
        room_number: string;
      }
    | undefined;

  if (dev) {
    const voltage = Number(liveEsp32State.voltageV.toFixed(2));
    const currentAmp = Number(liveEsp32State.currentA.toFixed(4));
    const powerWatts = Number(liveEsp32State.powerW.toFixed(2));
    const pf =
      rawPf !== undefined && Number.isFinite(Number(rawPf))
        ? Number(Number(rawPf).toFixed(2))
        : powerWatts > 0 && voltage > 0 && currentAmp > 0
        ? Math.min(1, Number((powerWatts / (voltage * currentAmp)).toFixed(2)))
        : 0.96;
    const freq =
      rawFreq !== undefined && Number.isFinite(Number(rawFreq))
        ? Number(Number(rawFreq).toFixed(2))
        : 50.0;

    const elapsedMs = lastTelemetryPersistMs
      ? Math.min(60000, Math.max(1000, nowMs - lastTelemetryPersistMs))
      : 2000;
    lastTelemetryPersistMs = nowMs;

    const energyKwh =
      rawEnergy !== undefined && Number.isFinite(Number(rawEnergy))
        ? Number(Number(rawEnergy).toFixed(6))
        : Number(((powerWatts * (elapsedMs / 3600000)) / 1000).toFixed(6));

    const prev = db
      .prepare(
        `SELECT power_watts FROM energy_readings
         WHERE device_id = ? AND reading_source = 'HARDWARE'
         ORDER BY id DESC LIMIT 1`
      )
      .get(dev.device_id) as { power_watts: number } | undefined;

    db.prepare(
      `INSERT INTO energy_readings (
        device_id, room_id, voltage, current_amp, power_watts, energy_kwh,
        power_factor, frequency_hz, reading_source, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'HARDWARE', ?)`
    ).run(dev.device_id, dev.room_id, voltage, currentAmp, powerWatts, energyKwh, pf, freq, nowIso);

    const effectiveStatus: 'ON' | 'OFF' =
      typeof body.relayOn === 'boolean' ? (body.relayOn ? 'ON' : 'OFF') : dev.current_status;
    if (typeof body.relayOn === 'boolean') {
      db.prepare(`UPDATE devices SET current_status = ? WHERE device_id = ?`).run(
        effectiveStatus,
        dev.device_id
      );
    }

    // Avoid false voltage-drop anomaly when relay is OFF and load-side PZEM reads 0V
    const evalVoltage = voltage === 0 && effectiveStatus === 'OFF' ? 230.0 : voltage;
    const createdAnomalyIds = evaluateReadingForAnomalies({
      room_id: dev.room_id,
      room_number: dev.room_number,
      device_id: dev.device_id,
      device_status: effectiveStatus,
      rated_wattage: dev.rated_wattage,
      voltage: evalVoltage,
      power_watts: powerWatts,
      previous_power_watts: prev ? prev.power_watts : null,
      reading_source: 'HARDWARE',
      recorded_at: nowIso,
    });

    // If ESP32 flagged an explicit alert (e.g. custom threshold) and rule engine didn't already log one, store it with 60s cooldown
    if (liveEsp32State.alert && createdAnomalyIds.length === 0) {
      const cooldownCutoff = new Date(nowMs - 60 * 1000).toISOString();
      const recentDuplicate = db
        .prepare(
          `SELECT id FROM anomaly_logs
           WHERE device_id = ? AND anomaly_type = 'HIGH_POWER' AND status = 'Active' AND reading_source = 'HARDWARE' AND detected_at >= ?
           LIMIT 1`
        )
        .get(dev.device_id, cooldownCutoff) as { id: number } | undefined;

      if (!recentDuplicate) {
        const alertTitle = `ESP32 Threshold Alert — ${dev.device_id}`;
        const alertDescription =
          liveEsp32State.message ||
          `Measured ${powerWatts.toFixed(2)} W exceeded threshold ${liveEsp32State.thresholdW.toFixed(2)} W.`;

        const anomalyRes = db
          .prepare(
            `INSERT INTO anomaly_logs (
              anomaly_type, room_id, device_id, severity, measured_power_w,
              expected_range_w, reading_source, description, status, detected_at
            ) VALUES ('HIGH_POWER', ?, ?, 'High', ?, ?, 'HARDWARE', ?, 'Active', ?)`
          )
          .run(
            dev.room_id,
            dev.device_id,
            powerWatts,
            `0.0 – ${liveEsp32State.thresholdW.toFixed(1)} W`,
            alertDescription,
            nowIso
          );

        const anomalyId = Number(anomalyRes.lastInsertRowid);
        db.prepare(
          `INSERT INTO alerts (
            anomaly_id, room_id, device_id, title, message, severity, reading_source, is_read, created_at
          ) VALUES (?, ?, ?, ?, ?, 'High', 'HARDWARE', 0, ?)`
        ).run(anomalyId, dev.room_id, dev.device_id, alertTitle, alertDescription, nowIso);
      }
    }
  }

  db.prepare(
    `UPDATE hardware_status
     SET esp32_online = 1,
         pzem_sensor_status = 'Online (PZEM-004T)',
         relay_module_status = 'ESP32 GPIO Relay Ready',
         last_heartbeat = ?,
         updated_at = ?`
  ).run(nowIso, nowIso);

  if (getOperatingMode() === 'HARDWARE') {
    db.prepare(`UPDATE devices SET connection_status = 'Online', last_seen = ? WHERE is_active = 1`).run(nowIso);
  }

  res.status(200).json({ ok: true });
});

// Frontend Live Telemetry Poll Endpoint
app.get('/api/telemetry', (_req: Request, res: Response) => {
  res.status(200).json({ ok: true, ...liveEsp32State });
});

// ESP32 & UI Relay State Endpoint (supports optional ?state=on|off)
app.get('/api/relay', (req: Request, res: Response) => {
  const stateParam = typeof req.query.state === 'string' ? req.query.state.trim().toLowerCase() : '';
  if (stateParam === 'on' || stateParam === 'off') {
    const nowIso = toIsoNow();
    liveEsp32State.relayOn = stateParam === 'on';
    liveEsp32State.updatedAt = nowIso;
    syncPrimaryDeviceRelay(liveEsp32State.relayOn, nowIso);
  }

  res.status(200).json({
    ok: true,
    state: liveEsp32State.relayOn ? 'on' : 'off',
    ...liveEsp32State,
  });
});

// UI Relay Toggle Endpoint
app.post('/api/relay', (req: Request, res: Response) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const stateStr = typeof body.state === 'string' ? body.state.trim().toLowerCase() : '';
  let nextRelayOn: boolean | null = null;

  if (typeof body.relayOn === 'boolean') {
    nextRelayOn = body.relayOn;
  } else if (stateStr === 'on') {
    nextRelayOn = true;
  } else if (stateStr === 'off') {
    nextRelayOn = false;
  }

  if (nextRelayOn === null) {
    res.status(400).json({ error: 'Provide relayOn (boolean) or state ("on" | "off").' });
    return;
  }

  const nowIso = toIsoNow();
  liveEsp32State.relayOn = nextRelayOn;
  liveEsp32State.updatedAt = nowIso;
  syncPrimaryDeviceRelay(liveEsp32State.relayOn, nowIso);

  res.status(200).json({
    ok: true,
    state: liveEsp32State.relayOn ? 'on' : 'off',
    ...liveEsp32State,
  });
});

// ============================================================================
// 10. SETTINGS, TARIFFS & BLUEPRINT FILES ROUTES
// ============================================================================
app.get('/api/settings', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const tariff = getActiveTariff();
  const hw = db.prepare(`SELECT * FROM hardware_status ORDER BY id ASC LIMIT 1`).get();
  const simConfig = getSimConfig();
  const user = db
    .prepare(`SELECT id, username, full_name, email, role, last_login FROM users WHERE id = ?`)
    .get(req.user!.id);

  res.json({
    user,
    tariff,
    hardware: hw,
    simulation: {
      is_running: simConfig.is_running === 1,
      interval_ms: simConfig.interval_ms,
      nominal_voltage: simConfig.nominal_voltage,
      auto_anomaly_enabled: simConfig.auto_anomaly_enabled === 1,
    },
  });
});

app.patch('/api/settings/tariff', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const tariffName = String(req.body?.tariff_name || 'Academic Institutional Tariff LT-II').trim();
  const ratePerKwh = Number(req.body?.rate_per_kwh);
  const currencySymbol = String(req.body?.currency_symbol || '₹').trim() || '₹';
  const fixedCharge = Number(req.body?.fixed_monthly_charge ?? 0);

  if (!Number.isFinite(ratePerKwh) || ratePerKwh <= 0) {
    res.status(400).json({ error: 'Electricity rate per kWh must be greater than 0.' });
    return;
  }

  const nowIso = toIsoNow();
  const active = getActiveTariff();
  db.prepare(
    `UPDATE energy_tariffs
     SET tariff_name = ?, rate_per_kwh = ?, currency_symbol = ?, fixed_monthly_charge = ?, updated_at = ?
     WHERE id = ?`
  ).run(tariffName, ratePerKwh, currencySymbol, fixedCharge, nowIso, active.id);

  res.json({ tariff: getActiveTariff(), message: 'Electricity tariff updated.' });
});

app.patch('/api/settings/mode', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const mode = String(req.body?.operating_mode || '').toUpperCase();
  if (mode !== 'SIMULATION' && mode !== 'HARDWARE') {
    res.status(400).json({ error: 'operating_mode must be SIMULATION or HARDWARE.' });
    return;
  }

  const nowIso = toIsoNow();
  if (mode === 'SIMULATION') {
    db.prepare(
      `UPDATE hardware_status
       SET operating_mode = 'SIMULATION',
           esp32_online = 0,
           pzem_sensor_status = 'Virtual PZEM-004T Simulator',
           relay_module_status = 'Channel 1 Ready (Simulated)',
           updated_at = ?`
    ).run(nowIso);
    db.prepare(`UPDATE devices SET connection_status = 'Simulation' WHERE is_active = 1`).run();
  } else {
    db.prepare(
      `UPDATE hardware_status
       SET operating_mode = 'HARDWARE',
           esp32_online = 0,
           pzem_sensor_status = 'Awaiting ESP32 PZEM-004T Heartbeat',
           relay_module_status = 'Awaiting ESP32_NODE_101 Poll',
           updated_at = ?`
    ).run(nowIso);
    db.prepare(`UPDATE devices SET connection_status = 'Offline' WHERE is_active = 1`).run();
  }

  res.json({
    operating_mode: mode,
    message:
      mode === 'SIMULATION'
        ? 'Switched to Simulation Mode — virtual readings active.'
        : 'Switched to Hardware Mode — awaiting physical ESP32_NODE_101 HTTP REST telemetry.',
  });
});

app.get('/api/blueprint/files', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  const filesToServe = [
    { key: 'schema_sql', label: 'database/schema.sql', relPath: 'database/schema.sql' },
    { key: 'sample_data_sql', label: 'database/sample_data.sql', relPath: 'database/sample_data.sql' },
    {
      key: 'esp32_ino',
      label: 'hardware/esp32/smartwatt_esp32.ino',
      relPath: 'hardware/esp32/smartwatt_esp32.ino',
    },
    { key: 'flask_app', label: 'backend/app.py', relPath: 'backend/app.py' },
    { key: 'flask_models', label: 'backend/models/schema.py', relPath: 'backend/models/schema.py' },
    { key: 'setup_guide', label: 'docs/installation.md', relPath: 'docs/installation.md' },
    {
      key: 'hardware_guide',
      label: 'docs/hardware_integration.md',
      relPath: 'docs/hardware_integration.md',
    },
  ];

  const loaded = filesToServe.map((f) => {
    const abs = path.resolve(process.cwd(), f.relPath);
    const content = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf-8') : '';
    return {
      key: f.key,
      label: f.label,
      content,
    };
  });

  res.json({ files: loaded });
});

// ============================================================================
// VITE DEV MIDDLEWARE / PRODUCTION STATIC ASSETS
// ============================================================================
async function startServer() {
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`SmartWatt server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SmartWatt server:', err);
  process.exit(1);
});
