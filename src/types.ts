export type OperatingMode = 'SIMULATION' | 'HARDWARE';

export type NavPage =
  | 'dashboard'
  | 'rooms'
  | 'devices'
  | 'energy'
  | 'anomalies'
  | 'anomaly_history'
  | 'analytics'
  | 'reports'
  | 'hardware'
  | 'settings';

export interface AdminUser {
  id: number;
  username: string;
  full_name: string;
  email: string;
  role: string;
  last_login?: string | null;
  created_at?: string;
}

export interface Tariff {
  id: number;
  tariff_name: string;
  rate_per_kwh: number;
  currency_symbol: string;
  fixed_monthly_charge: number;
  effective_from: string;
}

export interface RoomItem {
  id: number;
  room_number: string;
  room_name: string;
  building: string;
  floor: string;
  status: string;
  created_at: string;
  device_count?: number;
  lights_on_count?: number;
  current_power_w?: number;
  total_energy_kwh?: number;
  estimated_cost?: number;
}

export interface EnergyReading {
  id: number;
  device_id: string;
  room_id: number;
  room_number?: string;
  device_name?: string;
  voltage: number;
  current_amp: number;
  power_watts: number;
  energy_kwh: number;
  power_factor: number;
  frequency_hz: number;
  reading_source: OperatingMode;
  recorded_at: string;
}

export interface ControlRecord {
  id: number;
  device_id: string;
  device_name?: string;
  relay_channel?: number;
  room_id: number;
  room_number?: string;
  command: 'ON' | 'OFF';
  requested_by: string;
  execution_mode: OperatingMode;
  command_status: 'PENDING' | 'CONFIRMED' | 'FAILED';
  requested_at: string;
  executed_at: string | null;
  response_ms: number | null;
  failure_reason: string | null;
}

export interface DeviceItem {
  id: number;
  device_id: string;
  device_name: string;
  device_type: string;
  room_id: number;
  room_number?: string;
  room_name?: string;
  building?: string;
  floor?: string;
  relay_channel: number;
  gpio_pin: number;
  rated_wattage: number;
  current_status: 'ON' | 'OFF';
  connection_status: string;
  is_active: number;
  last_seen: string | null;
  latest_reading?: {
    voltage: number;
    current_amp: number;
    power_watts: number;
    energy_kwh: number;
    recorded_at: string;
  } | null;
  total_energy_kwh?: number;
  last_command?: ControlRecord | null;
  pending_command?: { id: number; command: 'ON' | 'OFF'; requested_at: string } | null;
}

export interface AnomalyItem {
  id: number;
  anomaly_type: string;
  room_id: number;
  room_number: string;
  room_name?: string;
  device_id: string;
  device_name?: string;
  severity: 'Low' | 'Medium' | 'High';
  measured_power_w: number;
  expected_range_w: string;
  reading_source: OperatingMode;
  description: string;
  status: 'Active' | 'Resolved';
  detected_at: string;
  resolved_at: string | null;
}

export interface AlertItem {
  id: number;
  anomaly_id: number | null;
  room_id: number;
  room_number: string;
  device_id: string;
  title: string;
  message: string;
  severity: 'Low' | 'Medium' | 'High';
  reading_source: OperatingMode;
  is_read: number;
  created_at: string;
}

export interface HardwareNodeStatus {
  id: number;
  controller_id: string;
  room_id: number;
  operating_mode: OperatingMode;
  esp32_online: number;
  ip_address: string | null;
  mac_address: string | null;
  firmware_version: string;
  wifi_rssi: number | null;
  pzem_sensor_status: string;
  relay_module_status: string;
  last_heartbeat: string | null;
  device_api_key: string;
  updated_at: string;
}

export interface DashboardResponse {
  operating_mode: OperatingMode;
  simulation_running: boolean;
  simulation_interval_ms: number;
  tariff: Tariff;
  hardware: HardwareNodeStatus;
  totals: {
    total_rooms: number;
    total_lights: number;
    lights_on_count: number;
    primary_device: DeviceItem | null;
    current_power_w: number;
    total_energy_kwh: number;
    estimated_cost: number;
    active_anomalies_count: number;
    unread_alerts_count: number;
    pending_commands_count: number;
    hardware_connection_label: string;
  };
  devices: DeviceItem[];
  daily_chart: Array<{ hour_label: string; kwh: number; avg_power_w: number }>;
  recent_controls: ControlRecord[];
  latest_readings: EnergyReading[];
  latest_alerts: AlertItem[];
}
