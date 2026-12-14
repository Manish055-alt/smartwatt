import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, History, Zap } from 'lucide-react';
import { apiRequest, ESP32_BASE_URL } from '../api';
import { formatAnomalyType, formatDateTime } from '../lib/format';
import type { Esp32LiveState } from '../lib/useEsp32Live';
import type { AlertItem, AnomalyItem, NavPage, OperatingMode } from '../types';

interface AnomaliesPageProps {
  viewMode: 'active' | 'history';
  operatingMode: OperatingMode;
  esp32?: Esp32LiveState;
  onNavigate: (page: NavPage) => void;
  onChanged: () => Promise<void>;
}

export const AnomaliesPage: React.FC<AnomaliesPageProps> = ({
  viewMode,
  operatingMode,
  esp32,
  onNavigate,
  onChanged,
}) => {
  const [anomalies, setAnomalies] = useState<AnomalyItem[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [severityFilter, setSeverityFilter] = useState<'ALL' | 'High' | 'Medium' | 'Low'>('ALL');
  const [injectMsg, setInjectMsg] = useState<string | null>(null);
  const [injecting, setInjecting] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    try {
      const statusParam = viewMode === 'active' ? 'Active' : 'ALL';
      const [anomRes, alertRes] = await Promise.all([
        apiRequest<{ anomalies: AnomalyItem[] }>(`/api/anomalies?status=${statusParam}`),
        apiRequest<{ alerts: AlertItem[] }>('/api/alerts'),
      ]);
      setAnomalies(anomRes.anomalies);
      setAlerts(alertRes.alerts);
    } finally {
      setLoading(false);
    }
  }, [viewMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleResolve = async (id: number) => {
    await apiRequest(`/api/anomalies/${id}/resolve`, { method: 'PATCH' });
    await loadData();
    await onChanged();
  };

  const handleInjectFault = async (
    anomalyType:
      | 'HIGH_POWER'
      | 'PHANTOM_LOAD_WHEN_OFF'
      | 'UNEXPECTED_CONSUMPTION'
      | 'RAPID_POWER_FLUCTUATION'
      | 'IRREGULAR_SENSOR_READING'
  ) => {
    setInjecting(true);
    setInjectMsg(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/anomalies/inject', {
        method: 'POST',
        body: JSON.stringify({
          device_id: 'LIGHT_01',
          anomaly_type: anomalyType,
        }),
      });
      setInjectMsg(res.message);
      await loadData();
      await onChanged();
    } catch (err) {
      setInjectMsg(err instanceof Error ? err.message : 'Unable to inject simulated fault.');
    } finally {
      setInjecting(false);
    }
  };

  const handleMarkAllAlertsRead = async () => {
    await apiRequest('/api/alerts/read-all', { method: 'POST' });
    await loadData();
    await onChanged();
  };

  const filteredAnomalies = anomalies.filter((item) =>
    severityFilter === 'ALL' ? true : item.severity === severityFilter
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 font-display">
            {viewMode === 'active'
              ? 'Anomaly Detection & Diagnostics'
              : 'Anomaly History Archive'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {viewMode === 'active'
              ? 'Threshold-based electrical fault rules (architected for future Isolation Forest ML integration).'
              : 'Complete historical audit log of active and resolved classroom electrical anomalies.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate(viewMode === 'active' ? 'anomaly_history' : 'anomalies')}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <History className="w-3.5 h-3.5" />
          <span>
            {viewMode === 'active' ? 'Open Anomaly History Page' : 'Back to Active Detection'}
          </span>
        </button>
      </div>

      {/* Diagnostic Engineering Integrity Note */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-sm font-semibold text-slate-900">
            Engineering Diagnostic Policy — Evidence-Based Fault Reporting
          </div>
          <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">
            SmartWatt evaluates 5 objective electrical conditions: excessive wattage (&gt;135% rated),
            residual current while switched OFF, unscheduled after-hours load, abrupt power steps,
            and supply voltage bounds (195–253 V). Anomalies are logged as circuit or schedule
            deviations and are never falsely classified as electricity theft without physical
            inspection.
          </p>
        </div>
      </div>

      {/* Live ESP32 Threshold Alert Monitor (Hardware Mode) */}
      {operatingMode === 'HARDWARE' && (
        <div
          className={`rounded-xl border p-6 space-y-3 ${
            esp32?.status && (esp32.status.alert || esp32.status.powerW > esp32.status.thresholdW)
              ? 'bg-red-50 border-red-200'
              : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Live ESP32 Threshold Monitor ({ESP32_BASE_URL})
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Polled every 2 seconds. Alert-only mode: threshold crossings display an alert
                without turning off the relay automatically.
              </p>
            </div>
            {esp32?.status && (
              <div className="text-xs font-mono tabular-nums font-semibold text-slate-800">
                Relay: {esp32.status.relayOn ? 'ON' : 'OFF'} · {esp32.status.powerW.toFixed(2)} W /{' '}
                {esp32.status.thresholdW.toFixed(2)} W
              </div>
            )}
          </div>

          {esp32?.status ? (
            <div
              className={`text-sm font-medium ${
                esp32.status.alert || esp32.status.powerW > esp32.status.thresholdW
                  ? 'text-red-800'
                  : 'text-emerald-700'
              }`}
            >
              {esp32.status.alert || esp32.status.powerW > esp32.status.thresholdW
                ? `ALERT: ${esp32.status.message || 'Power exceeded configured threshold.'}`
                : esp32.status.message || 'Normal operation — within threshold.'}
            </div>
          ) : (
            <div className="text-xs text-slate-600">
              {esp32?.error || `Connecting to ${ESP32_BASE_URL}/status...`}
            </div>
          )}
        </div>
      )}

      {/* Simulation Fault Injector (Active View + Simulation Mode Only) */}
      {viewMode === 'active' && operatingMode === 'SIMULATION' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Simulation Anomaly Test Bench (Room 101 · LIGHT_01)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Inject a controlled abnormal reading to demonstrate real-time threshold detection and
              alert generation.
            </p>
          </div>

          {injectMsg && (
            <div className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5">
              {injectMsg}
            </div>
          )}

          <div className="flex flex-wrap gap-2.5">
            {[
              { type: 'HIGH_POWER' as const, label: 'Test High Power (>48.6 W)' },
              { type: 'PHANTOM_LOAD_WHEN_OFF' as const, label: 'Test Load When Light OFF' },
              { type: 'UNEXPECTED_CONSUMPTION' as const, label: 'Test After-Hours Load' },
              { type: 'RAPID_POWER_FLUCTUATION' as const, label: 'Test Power Fluctuation' },
              { type: 'IRREGULAR_SENSOR_READING' as const, label: 'Test Voltage Sag (178 V)' },
            ].map((btn) => (
              <button
                key={btn.type}
                type="button"
                disabled={injecting}
                onClick={() => void handleInjectFault(btn.type)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <Zap className="w-3.5 h-3.5 text-amber-600" />
                <span>{btn.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Anomalies Table */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {viewMode === 'active'
                ? `Active Detected Anomalies (${filteredAnomalies.length})`
                : `Recorded Anomaly Logs (${filteredAnomalies.length})`}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Stored in SQL anomaly_logs table for {operatingMode.toLowerCase()} operating mode
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
            {(['ALL', 'High', 'Medium', 'Low'] as const).map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverityFilter(sev)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  severityFilter === sev
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {sev === 'ALL' ? 'All Severities' : sev}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="h-32 bg-slate-100 rounded animate-pulse" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 pr-3">Anomaly Type</th>
                  <th className="py-2.5 px-3">Room & Device</th>
                  <th className="py-2.5 px-3">Severity</th>
                  <th className="py-2.5 px-3 text-right">Measured</th>
                  <th className="py-2.5 px-3">Description</th>
                  <th className="py-2.5 px-3">Detected At</th>
                  <th className="py-2.5 pl-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredAnomalies.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      No matching anomaly logs found.
                    </td>
                  </tr>
                ) : (
                  filteredAnomalies.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/80 align-top">
                      <td className="py-3 pr-3 font-semibold text-slate-900 whitespace-nowrap">
                        {formatAnomalyType(item.anomaly_type)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900">
                          {item.device_id}
                        </div>
                        <div className="text-slate-500">Room {item.room_number}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            item.severity === 'High'
                              ? 'text-red-700'
                              : item.severity === 'Medium'
                              ? 'text-amber-700'
                              : 'text-slate-700'
                          }`}
                        >
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>{item.severity}</span>
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {item.measured_power_w.toFixed(1)} W
                        </div>
                        <div className="text-slate-400">Exp: {item.expected_range_w}</div>
                      </td>
                      <td className="py-3 px-3 text-slate-600 max-w-md leading-relaxed">
                        {item.description}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {formatDateTime(item.detected_at)}
                      </td>
                      <td className="py-3 pl-3 text-right whitespace-nowrap">
                        {item.status === 'Active' ? (
                          <button
                            type="button"
                            onClick={() => void handleResolve(item.id)}
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
                          >
                            Resolve
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Resolved</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Operator Alert Feed */}
      {viewMode === 'active' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Alert Notifications</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Unread and acknowledged threshold alerts from SQL alerts table
              </p>
            </div>
            {alerts.some((a) => a.is_read === 0) && (
              <button
                type="button"
                onClick={() => void handleMarkAllAlertsRead()}
                className="text-xs font-semibold text-emerald-700 hover:underline whitespace-nowrap"
              >
                Mark all read
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100">
            {alerts.slice(0, 8).map((alert) => (
              <div
                key={alert.id}
                className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="font-semibold text-slate-900">
                    {alert.title}{' '}
                    <span className="font-normal text-slate-400">
                      · {alert.is_read === 0 ? 'Unread' : 'Read'}
                    </span>
                  </div>
                  <div className="text-slate-600">{alert.message}</div>
                </div>
                <div className="font-mono tabular-nums text-slate-400 shrink-0">
                  {formatDateTime(alert.created_at)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
