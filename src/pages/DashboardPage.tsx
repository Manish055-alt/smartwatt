import React, { useState } from 'react';
import { Bar } from 'react-chartjs-2';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Power,
  XCircle,
} from 'lucide-react';
import { apiRequest, ESP32_BASE_URL } from '../api';
import '../lib/chartSetup';
import { formatShortTime } from '../lib/format';
import type { Esp32LiveState } from '../lib/useEsp32Live';
import type { DashboardResponse, NavPage } from '../types';

interface DashboardPageProps {
  data: DashboardResponse | null;
  loading: boolean;
  esp32?: Esp32LiveState;
  onRefresh: () => Promise<void>;
  onNavigate: (page: NavPage, roomId?: number) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  data,
  loading,
  esp32,
  onRefresh,
  onNavigate,
}) => {
  const [commandFeedback, setCommandFeedback] = useState<string | null>(null);
  const [submittingDevice, setSubmittingDevice] = useState<string | null>(null);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-64 bg-slate-200 rounded animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 bg-white border border-slate-200 rounded-xl p-5 animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { totals, tariff, daily_chart, recent_controls, latest_readings, latest_alerts } = data;
  const primaryLight = totals.primary_device;
  const isHardwareMode = data.operating_mode === 'HARDWARE';
  const hwStatus = isHardwareMode ? esp32?.status ?? null : null;
  const hwAlertActive = Boolean(
    hwStatus && (hwStatus.alert || hwStatus.powerW > hwStatus.thresholdW)
  );
  const effectiveStatus: 'ON' | 'OFF' = isHardwareMode
    ? hwStatus?.relayOn
      ? 'ON'
      : 'OFF'
    : primaryLight?.current_status || 'OFF';

  const handleQuickToggle = async () => {
    if (isHardwareMode && esp32) {
      const nextState = effectiveStatus === 'ON' ? 'off' : 'on';
      setCommandFeedback(null);
      const updated = await esp32.setRelay(nextState);
      if (updated) {
        setCommandFeedback(
          `ESP32 relay manually switched ${updated.relayOn ? 'ON' : 'OFF'} (${updated.powerW.toFixed(2)} W).`
        );
      } else {
        setCommandFeedback(esp32.error || 'Failed to toggle ESP32 relay.');
      }
      return;
    }

    if (!primaryLight) return;
    const nextCmd = primaryLight.current_status === 'ON' ? 'OFF' : 'ON';
    setSubmittingDevice(primaryLight.device_id);
    setCommandFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/control', {
        method: 'POST',
        body: JSON.stringify({
          device_id: primaryLight.device_id,
          command: nextCmd,
        }),
      });
      setCommandFeedback(res.message);
      await onRefresh();
    } catch (err) {
      setCommandFeedback(err instanceof Error ? err.message : 'Failed to queue command.');
    } finally {
      setSubmittingDevice(null);
    }
  };

  const handleMarkAlertRead = async (alertId: number) => {
    await apiRequest(`/api/alerts/${alertId}/read`, { method: 'PATCH' });
    await onRefresh();
  };

  const chartData = {
    labels: daily_chart.map((d) => d.hour_label),
    datasets: [
      {
        label: 'Energy Consumption (kWh)',
        data: daily_chart.map((d) => d.kwh),
        backgroundColor: '#059669',
        borderRadius: 4,
        maxBarThickness: 26,
      },
    ],
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          label: (ctx: { parsed: { y: number | null } }) =>
            `${(ctx.parsed.y ?? 0).toFixed(4)} kWh`,
        },
      },
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: { maxTicksLimit: 12, font: { size: 11 } },
      },
      y: {
        beginAtZero: true,
        grid: { color: '#f1f5f9' },
        ticks: {
          font: { size: 11 },
          callback: (val: string | number) => `${Number(val).toFixed(3)} kWh`,
        },
      },
    },
  };

  return (
    <div className="space-y-6">
      {/* Page Title & Quick Context */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 font-display">
            Campus Energy Dashboard
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {totals.total_rooms === 1 && primaryLight
              ? `Room ${primaryLight.room_number} · ${primaryLight.room_name} · ${primaryLight.building}`
              : `${totals.total_rooms} Active Campus ${totals.total_rooms === 1 ? 'Room' : 'Rooms'} · ${totals.total_lights} Registered Lights`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {(primaryLight || isHardwareMode) && (
            <button
              type="button"
              disabled={
                submittingDevice !== null ||
                (!isHardwareMode && totals.pending_commands_count > 0) ||
                Boolean(isHardwareMode && esp32?.relayPending)
              }
              onClick={handleQuickToggle}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                effectiveStatus === 'ON'
                  ? 'bg-slate-900 text-white hover:bg-slate-800'
                  : 'bg-emerald-600 text-white hover:bg-emerald-700'
              }`}
            >
              <Power className="w-3.5 h-3.5 shrink-0" />
              <span>
                {isHardwareMode && esp32?.relayPending
                  ? 'Updating ESP32 Relay...'
                  : !isHardwareMode && totals.pending_commands_count > 0
                  ? 'Awaiting Confirmation...'
                  : isHardwareMode
                  ? effectiveStatus === 'ON'
                    ? 'Switch ESP32 Relay OFF'
                    : 'Switch ESP32 Relay ON'
                  : effectiveStatus === 'ON'
                  ? `Switch ${primaryLight?.device_id || 'LIGHT_01'} OFF`
                  : `Switch ${primaryLight?.device_id || 'LIGHT_01'} ON`}
              </span>
            </button>
          )}
        </div>
      </div>

      {commandFeedback && (
        <div className="bg-slate-900 text-slate-100 rounded-xl px-5 py-3 text-sm flex items-center justify-between gap-4">
          <span>{commandFeedback}</span>
          <button
            type="button"
            onClick={() => setCommandFeedback(null)}
            className="text-xs text-slate-300 hover:text-white whitespace-nowrap shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {isHardwareMode && (
        <div
          className={`rounded-xl border p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 ${
            hwAlertActive
              ? 'bg-red-50 border-red-200 text-red-950'
              : 'bg-white border-slate-200 text-slate-900'
          }`}
        >
          <div className="space-y-1">
            <div className="text-xs font-semibold text-slate-500">
              Direct ESP32 Telemetry ({ESP32_BASE_URL}) · Poll every 2s
            </div>
            {hwStatus ? (
              <div className="flex flex-wrap items-center gap-4 text-sm font-mono tabular-nums">
                <span>
                  Voltage: <strong>{(hwStatus.voltageV ?? 0).toFixed(1)} V</strong>
                </span>
                <span>
                  Current: <strong>{(hwStatus.currentA ?? 0).toFixed(3)} A</strong>
                </span>
                <span>
                  Power: <strong>{hwStatus.powerW.toFixed(2)} W</strong>
                </span>
                <span>
                  Threshold: <strong>{hwStatus.thresholdW.toFixed(2)} W</strong>
                </span>
                <span>
                  Relay: <strong>{hwStatus.relayOn ? 'ON' : 'OFF'}</strong>
                </span>
                <span className={hwAlertActive ? 'text-red-700 font-semibold' : 'text-emerald-700'}>
                  {hwAlertActive
                    ? `Alert: ${hwStatus.message || 'Threshold exceeded (Alert Only)'}`
                    : hwStatus.message || 'Normal operation'}
                </span>
              </div>
            ) : (
              <div className="text-xs text-slate-600">
                {esp32?.error || `Connecting to ESP32 at ${ESP32_BASE_URL}...`}
              </div>
            )}
          </div>
          <div className="text-xs text-slate-600 shrink-0">
            Alert-only policy: manual relay control enabled
          </div>
        </div>
      )}

      {/* 8 Required KPI Metrics (2 Clean 4-Column Strips) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* 1. Total Rooms */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">Total Rooms</div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {totals.total_rooms}
          </div>
          <div className="text-xs text-slate-500">
            {totals.total_rooms === 1 && primaryLight
              ? `Room ${primaryLight.room_number} · ${primaryLight.building}`
              : 'Active campus spaces'}
          </div>
        </div>

        {/* 2. Total Lights */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">Total Registered Lights</div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {totals.total_lights}
          </div>
          <div className="text-xs text-slate-500">
            {totals.lights_on_count} Active · {totals.total_lights - totals.lights_on_count} Standby
          </div>
        </div>

        {/* 3. Light ON/OFF Status */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">
            Appliance Status ({primaryLight?.device_id || 'LIGHT_01'})
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`text-2xl font-bold font-mono tabular-nums ${
                effectiveStatus === 'ON' ? 'text-emerald-700' : 'text-slate-700'
              }`}
            >
              {effectiveStatus}
            </span>
          </div>
          <div className="text-xs text-slate-500">
            {isHardwareMode
              ? hwStatus
                ? `Direct ESP32 Relay (${ESP32_BASE_URL})`
                : 'Awaiting ESP32 /status'
              : totals.pending_commands_count > 0
              ? 'Command pending confirmation'
              : `Relay Channel ${primaryLight?.relay_channel ?? 1} · Confirmed`}
          </div>
        </div>

        {/* 4. Current Power Consumption */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">Current Power Consumption</div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {isHardwareMode && hwStatus
              ? hwStatus.powerW.toFixed(2)
              : totals.current_power_w.toFixed(2)}{' '}
            W
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {isHardwareMode && hwStatus
              ? `Threshold ${hwStatus.thresholdW.toFixed(2)} W`
              : `Rated ${primaryLight?.rated_wattage?.toFixed(0) ?? 36} W LED Luminaire`}
          </div>
        </div>

        {/* 5. Total Energy Consumption */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">Total Energy Consumption</div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {totals.total_energy_kwh.toFixed(3)} kWh
          </div>
          <div className="text-xs text-slate-500">
            Cumulative ({data.operating_mode === 'SIMULATION' ? 'Simulation' : 'Hardware'} ledger)
          </div>
        </div>

        {/* 6. Estimated Electricity Cost */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">Estimated Electricity Cost</div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {tariff.currency_symbol}
            {totals.estimated_cost.toFixed(2)}
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            Tariff {tariff.currency_symbol}
            {tariff.rate_per_kwh.toFixed(2)} / kWh
          </div>
        </div>

        {/* 7. Active Anomalies */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">Active Anomalies</div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums ${
              hwAlertActive || totals.active_anomalies_count > 0
                ? 'text-amber-700'
                : 'text-slate-900'
            }`}
          >
            {hwAlertActive
              ? Math.max(1, totals.active_anomalies_count)
              : totals.active_anomalies_count}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('anomalies')}
            className="text-xs font-medium text-slate-700 hover:text-slate-900 inline-flex items-center gap-1"
          >
            <span>{hwAlertActive ? hwStatus?.message || 'Alert active' : 'Inspect diagnostics'}</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        {/* 8. Hardware Connection Status */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-slate-500">Controller Connection</div>
          <div className="text-lg font-bold text-slate-900 truncate">
            {isHardwareMode
              ? hwStatus
                ? 'ESP32 HTTP Online'
                : esp32?.error
                ? 'ESP32 Unreachable'
                : 'Connecting...'
              : totals.hardware_connection_label}
          </div>
          <div className="text-xs text-slate-500">
            {isHardwareMode
              ? `${ESP32_BASE_URL}`
              : `Node ${data.hardware.controller_id} · Simulation`}
          </div>
        </div>
      </div>

      {/* Chart + Alerts Two-Column Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Daily Energy Chart */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                24-Hour Energy Consumption Profile
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Hourly energy intervals (kWh) recorded across campus
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="text-xs font-medium text-emerald-700 hover:text-emerald-800 hover:underline whitespace-nowrap shrink-0"
            >
              Open Full Analytics
            </button>
          </div>

          <div className="h-64 w-full">
            {daily_chart.length > 0 ? (
              <Bar data={chartData} options={chartOptions} />
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-sm text-slate-500">
                <p>No readings recorded yet for {data.operating_mode} mode.</p>
              </div>
            )}
          </div>
        </div>

        {/* Latest Alerts */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Latest Diagnostic Alerts</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {totals.unread_alerts_count} unread threshold notifications
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('anomalies')}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
            >
              View All
            </button>
          </div>

          <div className="flex-1 divide-y divide-slate-100">
            {latest_alerts.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                No alerts recorded for the active operating mode.
              </div>
            ) : (
              latest_alerts.map((alert) => (
                <div key={alert.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      <AlertTriangle
                        className={`w-3.5 h-3.5 shrink-0 ${
                          alert.severity === 'High' ? 'text-red-600' : 'text-amber-600'
                        }`}
                      />
                      <span>{alert.title}</span>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                      {formatShortTime(alert.created_at)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{alert.message}</p>
                  <div className="flex items-center justify-between text-xs text-slate-500 pt-0.5">
                    <span>
                      Room {alert.room_number} · {alert.severity} Severity
                    </span>
                    {alert.is_read === 0 && (
                      <button
                        type="button"
                        onClick={() => handleMarkAlertRead(alert.id)}
                        className="font-medium text-emerald-700 hover:underline"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Bottom Tables: Latest Energy Readings & Recent Control Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Latest Energy Readings */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Latest Energy Readings</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Live stream stored in SQL energy_readings table
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('energy')}
              className="text-xs font-medium text-emerald-700 hover:underline whitespace-nowrap"
            >
              Energy Monitor
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 pr-3">Device</th>
                  <th className="py-2.5 px-3 text-right">Voltage</th>
                  <th className="py-2.5 px-3 text-right">Current</th>
                  <th className="py-2.5 px-3 text-right">Power</th>
                  <th className="py-2.5 pl-3 text-right">Recorded</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {latest_readings.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500 text-xs">
                      No telemetry packets available yet.
                    </td>
                  </tr>
                ) : (
                  latest_readings.slice(0, 6).map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 pr-3 font-mono text-xs text-slate-900">
                        {r.device_id}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs text-slate-700">
                        {r.voltage.toFixed(1)} V
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs text-slate-700">
                        {r.current_amp.toFixed(3)} A
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs font-semibold text-slate-900">
                        {r.power_watts.toFixed(2)} W
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-xs text-slate-500">
                        {formatShortTime(r.recorded_at)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Recent Appliance Control Activity */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Recent Control Activity</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Confirmed and pending relay commands
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('devices')}
              className="text-xs font-medium text-emerald-700 hover:underline whitespace-nowrap"
            >
              Control Panel
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {recent_controls.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No relay commands issued yet.
              </div>
            ) : (
              recent_controls.map((c) => (
                <div
                  key={c.id}
                  className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="font-medium text-slate-900">
                      <span className="font-mono">{c.device_id}</span> · Switch {c.command}
                    </div>
                    <div className="text-slate-500">
                      Room {c.room_number} · {c.execution_mode === 'SIMULATION' ? 'Simulation' : 'Hardware'}
                    </div>
                  </div>
                  <div className="text-right space-y-0.5 shrink-0">
                    <div className="inline-flex items-center justify-end gap-1 font-medium">
                      {c.command_status === 'CONFIRMED' && (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="text-emerald-700">Confirmed</span>
                        </>
                      )}
                      {c.command_status === 'PENDING' && (
                        <>
                          <Clock className="w-3.5 h-3.5 text-amber-600" />
                          <span className="text-amber-700">Pending</span>
                        </>
                      )}
                      {c.command_status === 'FAILED' && (
                        <>
                          <XCircle className="w-3.5 h-3.5 text-red-600" />
                          <span className="text-red-700">Failed</span>
                        </>
                      )}
                    </div>
                    <div className="font-mono tabular-nums text-slate-400">
                      {formatShortTime(c.requested_at)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
