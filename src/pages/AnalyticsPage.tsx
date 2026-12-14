import React, { useCallback, useEffect, useState } from 'react';
import { Bar, Line } from 'react-chartjs-2';
import { apiRequest } from '../api';
import '../lib/chartSetup';
import type { OperatingMode, RoomItem, Tariff } from '../types';

type AnalyticsPeriod = 'hourly' | 'daily' | 'weekly' | 'monthly';

interface AnalyticsPayload {
  room: { id: number; room_number: string; room_name: string };
  period: AnalyticsPeriod;
  source: OperatingMode;
  tariff: Tariff;
  summary: {
    total_kwh: number;
    total_cost: number;
    current_window_kwh: number;
    previous_window_kwh: number;
    comparison_pct: number;
    peak_period_label: string;
    peak_period_kwh: number;
  };
  series: Array<{
    label: string;
    kwh: number;
    avg_power_w: number;
    peak_power_w: number;
    estimated_cost: number;
  }>;
}

interface AnalyticsPageProps {
  operatingMode: OperatingMode;
}

export const AnalyticsPage: React.FC<AnalyticsPageProps> = ({ operatingMode }) => {
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [roomId, setRoomId] = useState<number>(1);
  const [period, setPeriod] = useState<AnalyticsPeriod>('daily');
  const [payload, setPayload] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const [roomsRes, analyticsRes] = await Promise.all([
        apiRequest<{ rooms: RoomItem[] }>('/api/rooms'),
        apiRequest<AnalyticsPayload>(
          `/api/rooms/${roomId}/analytics?period=${period}&source=${operatingMode}`
        ),
      ]);
      setRooms(roomsRes.rooms);
      setPayload(analyticsRes);
    } finally {
      setLoading(false);
    }
  }, [roomId, period, operatingMode]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const labels = payload?.series.map((s) => s.label) || [];

  const consumptionBarData = {
    labels,
    datasets: [
      {
        label: 'Energy Consumption (kWh)',
        data: payload?.series.map((s) => s.kwh) || [],
        backgroundColor: '#0f172a',
        borderRadius: 4,
        maxBarThickness: 32,
      },
    ],
  };

  const costLineData = {
    labels,
    datasets: [
      {
        label: `Estimated Cost (${payload?.tariff.currency_symbol || '₹'})`,
        data: payload?.series.map((s) => s.estimated_cost) || [],
        borderColor: '#059669',
        backgroundColor: 'rgba(5, 150, 105, 0.12)',
        fill: true,
        tension: 0.3,
        pointRadius: 3,
      },
    ],
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 font-display">Energy Analytics</h1>
          <p className="text-sm text-slate-600 mt-1">
            Hourly, daily, weekly, and monthly consumption trends, cost curves, and period
            comparisons.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {rooms.length > 1 && (
            <select
              value={roomId}
              onChange={(e) => setRoomId(Number(e.target.value))}
              aria-label="Select room for analytics"
              className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg"
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  Room {r.room_number} — {r.room_name}
                </option>
              ))}
            </select>
          )}

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['hourly', 'daily', 'weekly', 'monthly'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  period === p
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p.charAt(0).toUpperCase() + p.slice(1)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Summary KPIs */}
      {payload && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Window Energy Total</div>
            <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {payload.summary.total_kwh.toFixed(3)} kWh
            </div>
            <div className="text-xs text-slate-500">
              Room {payload.room.room_number} · {period} view
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Estimated Electricity Cost</div>
            <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {payload.tariff.currency_symbol}
              {payload.summary.total_cost.toFixed(2)}
            </div>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              Rate {payload.tariff.currency_symbol}
              {payload.tariff.rate_per_kwh.toFixed(2)} / kWh
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Peak Usage Interval</div>
            <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {payload.summary.peak_period_label}
            </div>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              {payload.summary.peak_period_kwh.toFixed(3)} kWh peak interval
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
            <div className="text-xs font-medium text-slate-500">Period-over-Period Trend</div>
            <div
              className={`text-2xl font-bold font-mono tabular-nums ${
                payload.summary.comparison_pct > 5
                  ? 'text-amber-700'
                  : payload.summary.comparison_pct < -2
                  ? 'text-emerald-700'
                  : 'text-slate-900'
              }`}
            >
              {payload.summary.comparison_pct > 0 ? '+' : ''}
              {payload.summary.comparison_pct.toFixed(1)}%
            </div>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              Prev window: {payload.summary.previous_window_kwh.toFixed(3)} kWh
            </div>
          </div>
        </div>
      )}

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {period.charAt(0).toUpperCase() + period.slice(1)} Energy Consumption (kWh)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Chart.js bar distribution across {labels.length} intervals
            </p>
          </div>
          <div className="h-72 w-full">
            {loading ? (
              <div className="h-full bg-slate-100 rounded animate-pulse" />
            ) : labels.length > 0 ? (
              <Bar
                data={consumptionBarData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: { legend: { display: false } },
                  scales: {
                    x: { grid: { display: false } },
                    y: { beginAtZero: true },
                  },
                }}
              />
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-slate-500">
                No readings available for this timeframe and operating mode.
              </div>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Estimated Cost Progression ({payload?.tariff.currency_symbol || '₹'})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Calculated from recorded kWh multiplied by institutional tariff
            </p>
          </div>
          <div className="h-72 w-full">
            {loading ? (
              <div className="h-full bg-slate-100 rounded animate-pulse" />
            ) : labels.length > 0 ? (
              <Line
                data={costLineData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: { legend: { display: false } },
                  scales: {
                    x: { grid: { display: false } },
                    y: { beginAtZero: true },
                  },
                }}
              />
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-slate-500">
                No cost curve data available yet.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
