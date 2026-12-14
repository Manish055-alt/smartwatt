import { evaluateReadingForAnomalies } from './anomalyEngine.ts';
import { db, toIsoNow } from './db.ts';

interface SimConfigRow {
  is_running: number;
  interval_ms: number;
  nominal_voltage: number;
  auto_anomaly_enabled: number;
}

interface DeviceRow {
  id: number;
  device_id: string;
  device_name: string;
  room_id: number;
  room_number: string;
  rated_wattage: number;
  current_status: 'ON' | 'OFF';
}

interface PendingCommandRow {
  id: number;
  device_id: string;
  room_id: number;
  command: 'ON' | 'OFF';
  execution_mode: 'SIMULATION' | 'HARDWARE';
  requested_at: string;
}

let telemetryTimer: ReturnType<typeof setInterval> | null = null;
let commandQueueTimer: ReturnType<typeof setInterval> | null = null;
let tickCount = 0;

export function getSimConfig(): SimConfigRow {
  const row = db
    .prepare(
      `SELECT is_running, interval_ms, nominal_voltage, auto_anomaly_enabled
       FROM simulation_config WHERE id = 1`
    )
    .get() as SimConfigRow | undefined;

  return (
    row || {
      is_running: 1,
      interval_ms: 4000,
      nominal_voltage: 230.0,
      auto_anomaly_enabled: 0,
    }
  );
}

export function getOperatingMode(): 'SIMULATION' | 'HARDWARE' {
  const hw = db
    .prepare(`SELECT operating_mode FROM hardware_status ORDER BY id ASC LIMIT 1`)
    .get() as { operating_mode: 'SIMULATION' | 'HARDWARE' } | undefined;
  return hw?.operating_mode || 'SIMULATION';
}

/**
 * Processes PENDING commands realistically:
 * - In SIMULATION mode (when simulator is running): waits >= 550ms after request
 *   so UI visibly displays PENDING status first, then actuates relay and marks CONFIRMED.
 * - If simulator is stopped while in SIMULATION mode: fails commands after 4s timeout.
 * - In HARDWARE mode: if no physical ESP32 acknowledges within 4.5s and ESP32 is offline,
 *   marks command FAILED with clear controller unreachable diagnostic.
 */
function processCommandQueue(): void {
  const pendingCommands = db
    .prepare(
      `SELECT id, device_id, room_id, command, execution_mode, requested_at
       FROM appliance_controls
       WHERE command_status = 'PENDING'
       ORDER BY id ASC`
    )
    .all() as PendingCommandRow[];

  if (pendingCommands.length === 0) return;

  const simConfig = getSimConfig();
  const hw = db
    .prepare(`SELECT esp32_online, last_heartbeat FROM hardware_status ORDER BY id ASC LIMIT 1`)
    .get() as { esp32_online: number; last_heartbeat: string | null } | undefined;

  const nowMs = Date.now();
  const nowIso = toIsoNow();

  for (const cmd of pendingCommands) {
    const reqMs = new Date(cmd.requested_at).getTime();
    const elapsedMs = Math.max(0, nowMs - reqMs);

    if (cmd.execution_mode === 'SIMULATION') {
      if (simConfig.is_running === 1) {
        // Wait at least 600ms so the operator sees authentic PENDING -> CONFIRMED confirmation
        if (elapsedMs < 600) continue;

        const device = db
          .prepare(
            `SELECT d.device_id, d.room_id, d.rated_wattage, r.room_number
             FROM devices d
             JOIN rooms r ON r.id = d.room_id
             WHERE d.device_id = ? AND d.is_active = 1`
          )
          .get(cmd.device_id) as
          | { device_id: string; room_id: number; rated_wattage: number; room_number: string }
          | undefined;

        if (!device) {
          db.prepare(
            `UPDATE appliance_controls
             SET command_status = 'FAILED', executed_at = ?, response_ms = ?, failure_reason = ?
             WHERE id = ?`
          ).run(nowIso, elapsedMs, 'Target appliance is deactivated or unregistered.', cmd.id);
          continue;
        }

        const confirmTx = db.transaction(() => {
          db.prepare(
            `UPDATE devices
             SET current_status = ?, connection_status = 'Simulation', last_seen = ?
             WHERE device_id = ?`
          ).run(cmd.command, nowIso, cmd.device_id);

          db.prepare(
            `UPDATE appliance_controls
             SET command_status = 'CONFIRMED', executed_at = ?, response_ms = ?
             WHERE id = ?`
          ).run(nowIso, elapsedMs, cmd.id);

          // Immediately record a state-transition meter reading so Dashboard power updates right away
          const voltage = Number((simConfig.nominal_voltage + (Math.random() * 1.6 - 0.8)).toFixed(2));
          const pf = 0.96;
          const powerW =
            cmd.command === 'ON'
              ? Number((device.rated_wattage + (Math.random() * 0.8 - 0.4)).toFixed(2))
              : 0.0;
          const currentA = cmd.command === 'ON' ? Number((powerW / (voltage * pf)).toFixed(4)) : 0.0;

          db.prepare(
            `INSERT INTO energy_readings (
              device_id, room_id, voltage, current_amp, power_watts, energy_kwh,
              power_factor, frequency_hz, reading_source, recorded_at
            ) VALUES (?, ?, ?, ?, ?, 0.0, ?, 50.0, 'SIMULATION', ?)`
          ).run(cmd.device_id, cmd.room_id, voltage, currentA, powerW, pf, nowIso);
        });

        confirmTx();
      } else if (elapsedMs >= 3500) {
        db.prepare(
          `UPDATE appliance_controls
           SET command_status = 'FAILED', executed_at = ?, response_ms = ?, failure_reason = ?
           WHERE id = ?`
        ).run(
          nowIso,
          elapsedMs,
          'Simulation service is stopped — start simulator to confirm virtual relay commands.',
          cmd.id
        );
      }
    } else {
      // HARDWARE MODE: Physical ESP32 polls /api/hardware/commands and posts /api/hardware/command-result.
      // If ESP32 is offline or fails to acknowledge within 4500ms, fail cleanly.
      const isOnline = hw?.esp32_online === 1;
      const timeoutMs = isOnline ? 8000 : 3200;
      if (elapsedMs >= timeoutMs) {
        db.prepare(
          `UPDATE appliance_controls
           SET command_status = 'FAILED', executed_at = ?, response_ms = ?, failure_reason = ?
           WHERE id = ?`
        ).run(
          nowIso,
          elapsedMs,
          'ESP32_NODE_101 did not acknowledge relay actuation within timeout window (controller offline).',
          cmd.id
        );
      }
    }
  }
}

function generateSimulationTick(): void {
  const mode = getOperatingMode();
  const config = getSimConfig();

  // Check ESP32 heartbeat staleness when in HARDWARE mode (> 30s without heartbeat -> offline)
  if (mode === 'HARDWARE') {
    const hw = db
      .prepare(`SELECT id, esp32_online, last_heartbeat FROM hardware_status ORDER BY id ASC LIMIT 1`)
      .get() as { id: number; esp32_online: number; last_heartbeat: string | null } | undefined;

    if (hw && hw.esp32_online === 1 && hw.last_heartbeat) {
      const ageMs = Date.now() - new Date(hw.last_heartbeat).getTime();
      if (ageMs > 30000) {
        db.prepare(`UPDATE hardware_status SET esp32_online = 0, updated_at = ? WHERE id = ?`).run(
          toIsoNow(),
          hw.id
        );
      }
    }
    return;
  }

  if (config.is_running !== 1) return;

  tickCount += 1;
  const nowIso = toIsoNow();
  const intervalHours = config.interval_ms / 3600000;

  const activeDevices = db
    .prepare(
      `SELECT d.id, d.device_id, d.device_name, d.room_id, r.room_number, d.rated_wattage, d.current_status
       FROM devices d
       JOIN rooms r ON r.id = d.room_id
       WHERE d.is_active = 1`
    )
    .all() as DeviceRow[];

  for (const dev of activeDevices) {
    const prevReading = db
      .prepare(
        `SELECT power_watts FROM energy_readings
         WHERE device_id = ? AND reading_source = 'SIMULATION'
         ORDER BY id DESC LIMIT 1`
      )
      .get(dev.device_id) as { power_watts: number } | undefined;

    let voltage = Number((config.nominal_voltage + (Math.random() * 2.8 - 1.4)).toFixed(2));
    const pf = 0.96;
    const freq = Number((50.0 + (Math.random() * 0.08 - 0.04)).toFixed(2));

    let powerW = 0.0;
    if (dev.current_status === 'ON') {
      powerW = Number((dev.rated_wattage + (Math.random() * 1.6 - 0.8)).toFixed(2));
    }

    // Optional occasional automatic anomaly when enabled in Settings
    if (config.auto_anomaly_enabled === 1 && tickCount % 12 === 0) {
      if (dev.current_status === 'ON') {
        powerW = Number((dev.rated_wattage * 1.55).toFixed(2));
      } else {
        powerW = 7.4; // Phantom load while OFF
      }
    }

    const currentA = powerW > 0 ? Number((powerW / (voltage * pf)).toFixed(4)) : 0.0;
    const energyKwh = Number(((powerW * intervalHours) / 1000).toFixed(6));

    db.prepare(
      `INSERT INTO energy_readings (
        device_id, room_id, voltage, current_amp, power_watts, energy_kwh,
        power_factor, frequency_hz, reading_source, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'SIMULATION', ?)`
    ).run(dev.device_id, dev.room_id, voltage, currentA, powerW, energyKwh, pf, freq, nowIso);

    db.prepare(`UPDATE devices SET last_seen = ?, connection_status = 'Simulation' WHERE id = ?`).run(
      nowIso,
      dev.id
    );

    evaluateReadingForAnomalies({
      room_id: dev.room_id,
      room_number: dev.room_number,
      device_id: dev.device_id,
      device_status: dev.current_status,
      rated_wattage: dev.rated_wattage,
      voltage,
      power_watts: powerW,
      previous_power_watts: prevReading ? prevReading.power_watts : null,
      reading_source: 'SIMULATION',
      recorded_at: nowIso,
    });
  }

  db.prepare(
    `UPDATE hardware_status
     SET last_heartbeat = ?, pzem_sensor_status = 'Virtual PZEM-004T Simulator', updated_at = ?
     WHERE operating_mode = 'SIMULATION'`
  ).run(nowIso, nowIso);
}

export function restartSimulatorTimers(): void {
  if (telemetryTimer) clearInterval(telemetryTimer);
  if (commandQueueTimer) clearInterval(commandQueueTimer);

  const config = getSimConfig();
  const safeInterval = Math.max(2000, Math.min(30000, config.interval_ms || 4000));

  commandQueueTimer = setInterval(() => {
    try {
      processCommandQueue();
    } catch (err) {
      console.error('Command queue tick error:', err);
    }
  }, 350);

  telemetryTimer = setInterval(() => {
    try {
      generateSimulationTick();
    } catch (err) {
      console.error('Simulation telemetry tick error:', err);
    }
  }, safeInterval);
}

export function setSimulationRunning(running: boolean): void {
  const nowIso = toIsoNow();
  db.prepare(`UPDATE simulation_config SET is_running = ?, updated_at = ? WHERE id = 1`).run(
    running ? 1 : 0,
    nowIso
  );
  restartSimulatorTimers();
}

export function injectSimulatedAnomaly(
  deviceId: string,
  faultType:
    | 'HIGH_POWER'
    | 'PHANTOM_LOAD_WHEN_OFF'
    | 'UNEXPECTED_CONSUMPTION'
    | 'RAPID_POWER_FLUCTUATION'
    | 'IRREGULAR_SENSOR_READING'
): { createdIds: number[]; message: string } {
  const dev = db
    .prepare(
      `SELECT d.device_id, d.room_id, r.room_number, d.rated_wattage, d.current_status
       FROM devices d
       JOIN rooms r ON r.id = d.room_id
       WHERE d.device_id = ? AND d.is_active = 1`
    )
    .get(deviceId) as
    | {
        device_id: string;
        room_id: number;
        room_number: string;
        rated_wattage: number;
        current_status: 'ON' | 'OFF';
      }
    | undefined;

  if (!dev) {
    throw new Error(`Device ${deviceId} not found.`);
  }

  const nowIso = toIsoNow();
  let voltage = 230.2;
  let powerW = dev.rated_wattage;
  let prevPower: number | null = dev.rated_wattage;
  let effectiveStatus: 'ON' | 'OFF' = dev.current_status;
  let simulatedTimestamp = nowIso;

  switch (faultType) {
    case 'HIGH_POWER':
      effectiveStatus = 'ON';
      powerW = Number((dev.rated_wattage * 1.68).toFixed(2)); // ~60.5 W on 36W light
      break;
    case 'PHANTOM_LOAD_WHEN_OFF':
      effectiveStatus = 'OFF';
      powerW = 9.4; // Residual draw while OFF
      break;
    case 'UNEXPECTED_CONSUMPTION': {
      const nightDate = new Date();
      nightDate.setHours(23, 15, 0, 0);
      simulatedTimestamp = nightDate.toISOString();
      effectiveStatus = 'ON';
      powerW = dev.rated_wattage;
      break;
    }
    case 'RAPID_POWER_FLUCTUATION':
      effectiveStatus = 'ON';
      prevPower = dev.rated_wattage;
      powerW = Number((dev.rated_wattage + 26.5).toFixed(2));
      break;
    case 'IRREGULAR_SENSOR_READING':
      voltage = 178.4; // Severe brownout / loose voltage sense lead
      powerW = dev.current_status === 'ON' ? 28.1 : 0.0;
      break;
  }

  const pf = 0.95;
  const currentA = powerW > 0 && voltage > 0 ? Number((powerW / (voltage * pf)).toFixed(4)) : 0.0;

  db.prepare(
    `INSERT INTO energy_readings (
      device_id, room_id, voltage, current_amp, power_watts, energy_kwh,
      power_factor, frequency_hz, reading_source, recorded_at
    ) VALUES (?, ?, ?, ?, ?, 0.001, ?, 50.0, 'SIMULATION', ?)`
  ).run(dev.device_id, dev.room_id, voltage, currentA, powerW, pf, nowIso);

  const createdIds = evaluateReadingForAnomalies({
    room_id: dev.room_id,
    room_number: dev.room_number,
    device_id: dev.device_id,
    device_status: effectiveStatus,
    rated_wattage: dev.rated_wattage,
    voltage,
    power_watts: powerW,
    previous_power_watts: prevPower,
    reading_source: 'SIMULATION',
    recorded_at: simulatedTimestamp,
    bypassCooldown: true,
  });

  return {
    createdIds,
    message: `Simulated ${faultType.replace(/_/g, ' ').toLowerCase()} injected on ${dev.device_id} and logged to anomaly_logs.`,
  };
}
