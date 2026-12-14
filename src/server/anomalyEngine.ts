import { db, toIsoNow } from './db.ts';

export interface AnomalyFinding {
  anomaly_type:
    | 'HIGH_POWER'
    | 'PHANTOM_LOAD_WHEN_OFF'
    | 'UNEXPECTED_CONSUMPTION'
    | 'RAPID_POWER_FLUCTUATION'
    | 'IRREGULAR_SENSOR_READING';
  severity: 'Low' | 'Medium' | 'High';
  title: string;
  expected_range_w: string;
  description: string;
}

export interface EvaluationInput {
  room_id: number;
  room_number: string;
  device_id: string;
  device_status: 'ON' | 'OFF';
  rated_wattage: number;
  voltage: number;
  power_watts: number;
  previous_power_watts: number | null;
  reading_source: 'SIMULATION' | 'HARDWARE';
  recorded_at: string;
  bypassCooldown?: boolean;
}

/**
 * Threshold-based rule detector designed with a modular evaluation signature
 * so an Isolation Forest or statistical z-score model can be plugged in later.
 * Reports objective electrical engineering diagnostics without accusing theft.
 */
export function evaluateReadingForAnomalies(input: EvaluationInput): number[] {
  const findings: AnomalyFinding[] = [];
  const sampleDate = new Date(input.recorded_at);
  const hour = sampleDate.getHours();

  // Rule 1: Irregular or missing sensor readings (supply voltage out of 195-253V range)
  if (
    !Number.isFinite(input.voltage) ||
    !Number.isFinite(input.power_watts) ||
    input.voltage < 195.0 ||
    input.voltage > 253.0 ||
    input.power_watts < 0
  ) {
    findings.push({
      anomaly_type: 'IRREGULAR_SENSOR_READING',
      severity: 'High',
      title: `Irregular Sensor Reading — ${input.device_id}`,
      expected_range_w: '195.0 – 253.0 V AC',
      description: `Abnormal supply voltage (${input.voltage.toFixed(1)} V) or out-of-range meter frame in Room ${input.room_number}. Inspect PZEM-004T voltage terminals and breaker feed.`,
    });
  }

  // Rule 2: Energy consumption while appliance is switched OFF (phantom load / welded relay)
  if (input.device_status === 'OFF' && input.power_watts > 1.5) {
    findings.push({
      anomaly_type: 'PHANTOM_LOAD_WHEN_OFF',
      severity: 'High',
      title: `Load Detected While OFF — ${input.device_id}`,
      expected_range_w: '0.0 – 0.5 W',
      description: `Active power draw of ${input.power_watts.toFixed(1)} W detected while ${input.device_id} in Room ${input.room_number} is commanded OFF. Check relay contact welding or leakage current.`,
    });
  }

  // Rule 3: Unusually high power consumption (> 135% of rated wattage)
  const maxRatedCeiling = Number((input.rated_wattage * 1.35).toFixed(1));
  if (input.device_status === 'ON' && input.power_watts > maxRatedCeiling) {
    findings.push({
      anomaly_type: 'HIGH_POWER',
      severity: 'High',
      title: `High Power Consumption — ${input.device_id}`,
      expected_range_w: `30.0 – ${maxRatedCeiling} W`,
      description: `Measured ${input.power_watts.toFixed(1)} W on ${input.device_id} (Room ${input.room_number}), exceeding the ${input.rated_wattage.toFixed(0)} W luminaire threshold ceiling (${maxRatedCeiling} W). Inspect LED driver efficiency or circuit loading.`,
    });
  }

  // Rule 4: Unexpected off-hours energy consumption (22:00 - 05:00)
  if ((hour >= 22 || hour < 5) && input.power_watts > 5.0) {
    findings.push({
      anomaly_type: 'UNEXPECTED_CONSUMPTION',
      severity: 'Medium',
      title: `After-Hours Consumption — ${input.device_id}`,
      expected_range_w: '0.0 W (22:00 – 05:00)',
      description: `Unscheduled active load (${input.power_watts.toFixed(1)} W) detected in Room ${input.room_number} during campus closure hours. Appliance may have been left energized.`,
    });
  }

  // Rule 5: Abnormal rapid fluctuation while steady ON
  if (
    input.device_status === 'ON' &&
    input.previous_power_watts !== null &&
    input.previous_power_watts > 5.0 &&
    Math.abs(input.power_watts - input.previous_power_watts) > 20.0
  ) {
    const delta = Math.abs(input.power_watts - input.previous_power_watts);
    findings.push({
      anomaly_type: 'RAPID_POWER_FLUCTUATION',
      severity: 'Medium',
      title: `Rapid Power Fluctuation — ${input.device_id}`,
      expected_range_w: `${(input.rated_wattage - 4).toFixed(1)} – ${(input.rated_wattage + 4).toFixed(1)} W`,
      description: `Sudden ${delta.toFixed(1)} W power swing (${input.previous_power_watts.toFixed(1)} W to ${input.power_watts.toFixed(1)} W) while ${input.device_id} remained ON. Inspect terminal connections or ballast stability.`,
    });
  }

  const createdIds: number[] = [];
  const nowIso = toIsoNow();
  const cooldownCutoff = new Date(Date.now() - 60 * 1000).toISOString();

  for (const finding of findings) {
    if (!input.bypassCooldown) {
      const recentDuplicate = db
        .prepare(
          `SELECT id FROM anomaly_logs
           WHERE device_id = ? AND anomaly_type = ? AND status = 'Active' AND detected_at >= ?
           LIMIT 1`
        )
        .get(input.device_id, finding.anomaly_type, cooldownCutoff) as { id: number } | undefined;

      if (recentDuplicate) {
        continue;
      }
    }

    const anomalyRes = db
      .prepare(
        `INSERT INTO anomaly_logs (
          anomaly_type, room_id, device_id, severity, measured_power_w,
          expected_range_w, reading_source, description, status, detected_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?)`
      )
      .run(
        finding.anomaly_type,
        input.room_id,
        input.device_id,
        finding.severity,
        Number(input.power_watts.toFixed(2)),
        finding.expected_range_w,
        input.reading_source,
        finding.description,
        nowIso
      );

    const anomalyId = Number(anomalyRes.lastInsertRowid);
    createdIds.push(anomalyId);

    db.prepare(
      `INSERT INTO alerts (
        anomaly_id, room_id, device_id, title, message, severity, reading_source, is_read, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).run(
      anomalyId,
      input.room_id,
      input.device_id,
      finding.title,
      finding.description,
      finding.severity,
      input.reading_source,
      nowIso
    );
  }

  return createdIds;
}
