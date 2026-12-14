import React, { useCallback, useEffect, useState } from 'react';
import { Line } from 'react-chartjs-2';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { apiRequest, ESP32_BASE_URL } from '../api';
import '../lib/chartSetup';
import { formatDateTime, formatShortTime } from '../lib/format';
import { useEsp32Live, type Esp32LiveState } from '../lib/useEsp32Live';
import type { EnergyReading, OperatingMode } from '../types';

interface LatestItem {
  device: {
    device_id: string;
    device_name: string;
    current_status: 'ON' | 'OFF';
    rated_wattage: number;
    relay_channel: number;
    room_number: string;
    room_name: string;
  };
  reading: EnergyReading | null;
  cumulative_kwh: number;
}

interface EnergyMonitoringPageProps {
  operatingMode: OperatingMode;
  esp32?: Esp32LiveState;
}

export const EnergyMonitoringPage: React.FC<EnergyMonitoringPageProps> = ({
  operatingMode,
  esp32,
}) => {
  const [sourceFilter, setSourceFilter] = useState<OperatingMode>(operatingMode);
  const [latestItems, setLatestItems] = useState<LatestItem[]>([]);
  const [history, setHistory] = useState<EnergyReading[]>([]);
  const [loading, setLoading] = useState(true);

  const localEsp32 = useEsp32Live(operatingMode !== 'HARDWARE' && sourceFilter === 'HARDWARE');
  const activeEsp32 = operatingMode === 'HARDWARE' ? esp32 : localEsp32;

  useEffect(() => {
    setSourceFilter(operatingMode);
  }, [operatingMode]);

  const fetchReadings = useCallback(async () => {
    try {
      const [latestRes, histRes] = await Promise.all([
        apiRequest<{ source: OperatingMode; items: LatestItem[] }>(
          `/api/readings/latest?source=${sourceFilter}`
        ),
        apiRequest<{ source: OperatingMode; readings: EnergyReading[] }>(
          `/api/readings/history?source=${sourceFilter}&limit=40`
        ),
      ]);
      setLatestItems(latestRes.items);
      setHistory(histRes.readings);
    } finally {
      setLoading(false);
    }
  }, [sourceFilter]);

  useEffect(() => {
    void fetchReadings();
    const timer = setInterval(() => {
      void fetchReadings();
    }, 3000);
    return () => clearInterval(timer);
  }, [fetchReadings]);

  const primary = latestItems[0];
  const latestSample = primary?.reading;
  const isHwFilter = sourceFilter === 'HARDWARE';
  const hwStatus = isHwFilter ? activeEsp32?.status ?? null : null;
  const hwSamples = isHwFilter ? activeEsp32?.samples ?? [] : [];
  const hwAlert = Boolean(
    hwStatus && (hwStatus.alert || hwStatus.powerW > hwStatus.thresholdW)
  );

  const chronological = [...history].slice(0, 24).reverse();

  const chartData =
    isHwFilter && hwSamples.length > 0
      ? {
          labels: hwSamples.map((s) => formatShortTime(s.recordedAt)),
          datasets: [
            {
              label: 'ESP32 Active Power (W)',
              data: hwSamples.map((s) => s.powerW),
              borderColor: '#059669',
              backgroundColor: 'rgba(5, 150, 105, 0.10)',
              fill: true,
              tension: 0.25,
              pointRadius: 2.5,
            },
          ],
        }
      : {
          labels: chronological.map((r) => formatShortTime(r.recorded_at)),
          datasets: [
            {
              label: 'Active Power (W)',
              data: chronological.map((r) => r.power_watts),
              borderColor: '#059669',
              backgroundColor: 'rgba(5, 150, 105, 0.10)',
              fill: true,
              tension: 0.25,
              pointRadius: 2.5,
            },
          ],
        };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 font-display">Energy Monitoring</h1>
          <p className="text-sm text-slate-600 mt-1">
            Real-time voltage, current, active power, and cumulative kWh telemetry (PZEM-004T v3.0
            register compatible).
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['SIMULATION', 'HARDWARE'] as const).map((src) => (
              <button
                key={src}
                type="button"
                onClick={() => setSourceFilter(src)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  sourceFilter === src
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {src === 'SIMULATION' ? 'Simulation Data' : 'Hardware Data'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              void fetchReadings();
              if (isHwFilter && activeEsp32) void activeEsp32.refresh();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {isHwFilter && hwAlert && hwStatus && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-5 py-3.5 flex items-start gap-3 text-xs text-red-900">
          <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">
              Threshold Alert ({hwStatus.powerW.toFixed(2)} W / {hwStatus.thresholdW.toFixed(2)} W):
            </span>{' '}
            <span>
              {hwStatus.message || 'Power threshold crossed.'} (Alert-only — relay remains{' '}
              {hwStatus.relayOn ? 'ON' : 'OFF'} until manually switched.)
            </span>
          </div>
        </div>
      )}

      {/* Live Instrument Panel */}
      <div className="bg-slate-900 text-white rounded-xl p-6 space-y-5 border border-slate-800">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-4">
          <div>
            <div className="text-xs text-slate-400">
              {isHwFilter
                ? `ESP32 Direct HTTP (${ESP32_BASE_URL})`
                : primary
                ? `Room ${primary.device.room_number} (${primary.device.room_name}) · ${primary.device.device_id} (${primary.device.device_name})`
                : 'Room 101 · LIGHT_01'}
            </div>
            <div className="text-base font-semibold text-white mt-0.5">
              Digital Power Analyzer Readout —{' '}
              {sourceFilter === 'SIMULATION'
                ? 'Virtual PZEM-004T Simulator'
                : 'Physical ESP32 Hardware Sensor'}
            </div>
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-400">
            Latest Sample:{' '}
            {isHwFilter && activeEsp32?.lastUpdatedAt
              ? formatDateTime(activeEsp32.lastUpdatedAt)
              : latestSample
              ? formatDateTime(latestSample.recorded_at)
              : 'No sample'}
          </div>
        </div>

        {isHwFilter ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
            <div>
              <div className="text-xs text-slate-400">Live Power</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400 mt-1">
                {hwStatus ? `${hwStatus.powerW.toFixed(2)} W` : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Power Threshold</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-white mt-1">
                {hwStatus ? `${hwStatus.thresholdW.toFixed(2)} W` : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Relay State</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-white mt-1">
                {hwStatus ? (hwStatus.relayOn ? 'ON' : 'OFF') : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Alert Status</div>
              <div
                className={`text-sm font-semibold mt-2 ${
                  hwAlert ? 'text-red-400' : 'text-emerald-400'
                }`}
              >
                {hwStatus
                  ? hwStatus.message || (hwAlert ? 'Threshold Alert' : 'Normal')
                  : activeEsp32?.error || 'Connecting...'}
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-6">
            <div>
              <div className="text-xs text-slate-400">Voltage</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-white mt-1">
                {latestSample ? `${latestSample.voltage.toFixed(1)} V` : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Current</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-white mt-1">
                {latestSample ? `${latestSample.current_amp.toFixed(3)} A` : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Active Power</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400 mt-1">
                {latestSample ? `${latestSample.power_watts.toFixed(2)} W` : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Total Energy</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-white mt-1">
                {primary ? `${primary.cumulative_kwh.toFixed(3)} kWh` : '0.000 kWh'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Power Factor</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-white mt-1">
                {latestSample ? latestSample.power_factor.toFixed(2) : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Frequency</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-white mt-1">
                {latestSample ? `${latestSample.frequency_hz.toFixed(2)} Hz` : '—'}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Live Power Telemetry Chart */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Active Power Consumption Waveform (Recent Samples)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Source:{' '}
              {sourceFilter === 'SIMULATION'
                ? 'Simulation Mode'
                : `ESP32 Hardware Mode (${ESP32_BASE_URL})`}
            </p>
          </div>
        </div>

        <div className="h-64 w-full">
          {(isHwFilter ? hwSamples.length > 0 : chronological.length > 0) ? (
            <Line
              data={chartData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                  x: { grid: { display: false } },
                  y: {
                    beginAtZero: true,
                    ticks: { callback: (v) => `${Number(v).toFixed(0)} W` },
                  },
                },
              }}
            />
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-sm text-slate-500">
              {sourceFilter === 'HARDWARE'
                ? activeEsp32?.error ||
                  `Polling ${ESP32_BASE_URL}/status every 2 seconds for live hardware samples...`
                : 'No simulation readings recorded yet.'}
            </div>
          )}
        </div>
      </div>

      {/* Historical Readings Table */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Historical Energy Readings</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Ordered newest-first from SQL energy_readings ({history.length} recent samples)
          </p>
        </div>

        {loading ? (
          <div className="h-32 bg-slate-100 rounded animate-pulse" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 pr-3">Timestamp</th>
                  <th className="py-2.5 px-3">Device</th>
                  <th className="py-2.5 px-3 text-right">Voltage (V)</th>
                  <th className="py-2.5 px-3 text-right">Current (A)</th>
                  <th className="py-2.5 px-3 text-right">Power (W)</th>
                  <th className="py-2.5 px-3 text-right">Interval Energy (kWh)</th>
                  <th className="py-2.5 pl-3 text-right">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {history.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      No historical readings found for {sourceFilter} source.
                    </td>
                  </tr>
                ) : (
                  history.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-600">
                        {formatDateTime(r.recorded_at)}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">
                        {r.device_id}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                        {r.voltage.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                        {r.current_amp.toFixed(4)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {r.power_watts.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                        {r.energy_kwh.toFixed(6)}
                      </td>
                      <td className="py-2.5 pl-3 text-right text-slate-500">
                        {r.reading_source === 'SIMULATION' ? 'Simulation' : 'Hardware'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
