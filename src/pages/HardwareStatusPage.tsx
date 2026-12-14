import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Cpu, Power, Radio, ShieldAlert, XCircle } from 'lucide-react';
import { apiRequest, ESP32_BASE_URL } from '../api';
import { GENERATED_IMAGES, SafeImage } from '../components/SafeImage';
import { formatDateTime } from '../lib/format';
import type { Esp32LiveState } from '../lib/useEsp32Live';
import type { ControlRecord, DeviceItem, HardwareNodeStatus } from '../types';

interface HardwareStatusResponse {
  hardware: HardwareNodeStatus;
  simulation_running: boolean;
  devices: DeviceItem[];
  failed_commands: ControlRecord[];
}

interface HardwareStatusPageProps {
  esp32?: Esp32LiveState;
}

export const HardwareStatusPage: React.FC<HardwareStatusPageProps> = ({ esp32 }) => {
  const [data, setData] = useState<HardwareStatusResponse | null>(null);
  const [pingMsg, setPingMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadHardware = useCallback(async () => {
    try {
      const res = await apiRequest<HardwareStatusResponse>('/api/hardware/status');
      setData(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHardware();
    const timer = setInterval(() => {
      void loadHardware();
    }, 3000);
    return () => clearInterval(timer);
  }, [loadHardware]);

  const handleTestHeartbeat = async () => {
    if (!data) return;
    setPingMsg(null);
    try {
      const res = await fetch('/api/hardware/heartbeat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Key': data.hardware.device_api_key,
        },
        body: JSON.stringify({
          controller_id: data.hardware.controller_id,
          room_id: data.hardware.room_id,
          ip_address: '192.168.1.101 (Test Bench)',
          mac_address: '24:6F:28:AA:10:01',
          wifi_rssi: -49,
          firmware_version: 'v1.0.0-esp32-bench',
          pzem_sensor_status: 'Online (Low-Voltage LED Bench)',
        }),
      });
      if (res.ok) {
        setPingMsg(
          'Authenticated POST /api/hardware/heartbeat verified with X-Device-Key header.'
        );
        await loadHardware();
      }
    } catch {
      setPingMsg('Heartbeat test request failed.');
    }
  };

  if (loading && !data) {
    return <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  if (!data) return null;

  const { hardware, simulation_running, devices, failed_commands } = data;
  const isSim = hardware.operating_mode === 'SIMULATION';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 font-display">
            Hardware & Controller Status
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Node {hardware.controller_id} telemetry, relay pinout mapping, failed command diagnostics,
            and ESP32 integration readiness.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleTestHeartbeat()}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Radio className="w-3.5 h-3.5 text-emerald-600" />
          <span>Verify Heartbeat Endpoint</span>
        </button>
      </div>

      {pingMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-5 py-3 text-xs font-medium">
          {pingMsg}
        </div>
      )}

      {/* Hardware Telemetry Split Card */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-5 relative min-h-[240px] bg-slate-900">
          <SafeImage
            src={GENERATED_IMAGES.esp32Node}
            alt="ESP32 DIN-rail smart relay and digital power meter enclosure"
            fallbackTitle="ESP32_NODE_101 Hardware Enclosure"
            className="w-full h-full object-cover"
          />
        </div>

        <div className="lg:col-span-7 p-6 lg:p-8 flex flex-col justify-between space-y-6">
          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-500">
              Controller {hardware.controller_id} · Firmware {hardware.firmware_version}
            </div>
            <h2 className="text-xl font-bold text-slate-900 font-display">
              {isSim
                ? 'Operating in Software Simulation Mode'
                : esp32?.status
                ? `ESP32 HTTP Server Online (${ESP32_BASE_URL})`
                : hardware.esp32_online === 1
                ? 'ESP32 Controller Online (Wi-Fi REST)'
                : `ESP32 HTTP Mode (${ESP32_BASE_URL})`}
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              {isSim
                ? 'Virtual controller emulates relay actuation and PZEM-004T readings so SmartWatt operates completely before purchasing physical hardware.'
                : `Hardware mode polls GET ${ESP32_BASE_URL}/status every 2 seconds and sends manual relay commands via GET ${ESP32_BASE_URL}/relay?state=on|off.`}
            </p>
          </div>

          {!isSim && (
            <div
              className={`rounded-lg border p-4 space-y-2 text-xs ${
                esp32?.status &&
                (esp32.status.alert || esp32.status.powerW > esp32.status.thresholdW)
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              {esp32?.status ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 font-mono tabular-nums">
                    <div>
                      Power: <strong>{esp32.status.powerW.toFixed(2)} W</strong> · Threshold:{' '}
                      <strong>{esp32.status.thresholdW.toFixed(2)} W</strong> · Relay:{' '}
                      <strong>{esp32.status.relayOn ? 'ON' : 'OFF'}</strong>
                    </div>
                    <div
                      className={
                        esp32.status.alert || esp32.status.powerW > esp32.status.thresholdW
                          ? 'text-red-700 font-semibold'
                          : 'text-emerald-700'
                      }
                    >
                      {esp32.status.alert || esp32.status.powerW > esp32.status.thresholdW
                        ? `Alert (Alert-Only): ${esp32.status.message || 'Threshold crossed'}`
                        : esp32.status.message || 'Status: Normal'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={esp32.relayPending}
                      onClick={() => void esp32.setRelay('on')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 rounded-lg"
                    >
                      <Power className="w-3 h-3" />
                      <span>Relay ON</span>
                    </button>
                    <button
                      type="button"
                      disabled={esp32.relayPending}
                      onClick={() => void esp32.setRelay('off')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-lg"
                    >
                      <Power className="w-3 h-3" />
                      <span>Relay OFF</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div>{esp32?.error || `Connecting to ${ESP32_BASE_URL}/status...`}</div>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-100 text-xs">
            <div>
              <div className="text-slate-500">Operating Mode</div>
              <div className="font-semibold text-slate-900 mt-0.5">
                {isSim ? 'Simulation Mode' : 'Hardware Mode'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">ESP32 Node Status</div>
              <div className="font-semibold mt-0.5">
                {isSim ? (
                  <span className="text-amber-700">
                    Simulated ({simulation_running ? 'Active' : 'Paused'})
                  </span>
                ) : esp32?.status || hardware.esp32_online === 1 ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Online</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-red-700">
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Offline</span>
                  </span>
                )}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Last Communication</div>
              <div className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                {!isSim && esp32?.lastUpdatedAt
                  ? formatDateTime(esp32.lastUpdatedAt)
                  : formatDateTime(hardware.last_heartbeat)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Energy Meter Sensor</div>
              <div className="font-medium text-slate-900 mt-0.5">
                {hardware.pzem_sensor_status}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Relay Driver Status</div>
              <div className="font-medium text-slate-900 mt-0.5">
                {hardware.relay_module_status}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Endpoint / IP</div>
              <div className="font-mono tabular-nums text-slate-900 mt-0.5">
                {!isSim ? ESP32_BASE_URL : hardware.ip_address || '—'}{' '}
                {hardware.wifi_rssi ? `(${hardware.wifi_rssi} dBm)` : ''}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Device Relay Mapping & Connection Table */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Appliance Relay & GPIO Channel Mapping
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Maps logical database device_id records to physical ESP32 GPIO pins and relay channels
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-2.5 pr-4">Device ID</th>
                <th className="py-2.5 px-4">Appliance</th>
                <th className="py-2.5 px-4">Room</th>
                <th className="py-2.5 px-4">Relay Channel</th>
                <th className="py-2.5 px-4">ESP32 GPIO</th>
                <th className="py-2.5 px-4">Connection Status</th>
                <th className="py-2.5 pl-4 text-right">Last Seen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {devices.map((d) => (
                <tr key={d.id}>
                  <td className="py-2.5 pr-4 font-mono font-semibold text-slate-900">
                    {d.device_id}
                  </td>
                  <td className="py-2.5 px-4 text-slate-800">{d.device_name}</td>
                  <td className="py-2.5 px-4 text-slate-600">Room {d.room_number}</td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-slate-800">
                    Channel {d.relay_channel}
                  </td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-slate-800">
                    GPIO {d.gpio_pin}
                  </td>
                  <td className="py-2.5 px-4 font-medium text-slate-700">{d.connection_status}</td>
                  <td className="py-2.5 pl-4 text-right font-mono tabular-nums text-slate-500">
                    {formatDateTime(d.last_seen)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Failed Commands & Safety Guidelines */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Failed Commands */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Failed Command Log</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Commands that timed out without simulator or ESP32 acknowledgement
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {failed_commands.length} failed
            </span>
          </div>

          <div className="divide-y divide-slate-100">
            {failed_commands.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Zero failed commands recorded. All dispatched relay commands were acknowledged.
              </div>
            ) : (
              failed_commands.map((cmd) => (
                <div key={cmd.id} className="py-2.5 first:pt-0 last:pb-0 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-red-700">
                      #{cmd.id} · {cmd.device_id} ({cmd.command})
                    </span>
                    <span className="font-mono tabular-nums text-slate-400">
                      {formatDateTime(cmd.requested_at)}
                    </span>
                  </div>
                  <div className="text-slate-600">{cmd.failure_reason}</div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Mandatory Hardware Electrical Safety Card */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
            <h2 className="text-base font-semibold text-slate-900">
              Phase 8 Hardware Safety & Integration Rules
            </h2>
          </div>

          <ul className="space-y-2.5 text-xs text-slate-600 leading-relaxed">
            <li>
              <strong className="text-slate-900">1. Start with Low-Voltage LED Testing:</strong>{' '}
              Validate ESP32 Wi-Fi command polling and relay actuation using a safe 5V DC LED + 330Ω
              resistor across the relay dry contacts before any high-voltage integration.
            </li>
            <li>
              <strong className="text-slate-900">2. ESP32 3.3V Logic Verification:</strong> Verify
              your relay board supports 3.3V opto-isolated input triggers on GPIO 26, and place a
              3.3V-to-5V UART logic level shifter on PZEM-004T RX/TX lines.
            </li>
            <li>
              <strong className="text-slate-900">3. Qualified Electrician for 230V AC:</strong>{' '}
              Never wire 230V AC mains or PZEM-004T AC screw terminals yourself. All AC classroom
              wiring must be installed and enclosed by a qualified electrician.
            </li>
            <li>
              <strong className="text-slate-900">4. Device API Key Header:</strong> Configure{' '}
              <span className="font-mono text-slate-900">
                X-Device-Key: {hardware.device_api_key}
              </span>{' '}
              inside <span className="font-mono text-slate-900">smartwatt_esp32.ino</span>.
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
};
