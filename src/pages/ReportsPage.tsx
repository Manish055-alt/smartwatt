import React, { useCallback, useEffect, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { apiRequest, getCsvDownloadUrl } from '../api';
import type { OperatingMode, Tariff } from '../types';

interface ReportRow {
  period_label: string;
  room_number: string;
  room_name: string;
  device_id: string;
  sample_count: number;
  avg_voltage_v: number;
  avg_power_w: number;
  peak_power_w: number;
  energy_kwh: number;
  reading_source: OperatingMode;
  estimated_cost: number;
}

interface ReportResponse {
  period: 'daily' | 'weekly' | 'monthly';
  source: OperatingMode;
  tariff: Tariff;
  totals: {
    row_count: number;
    total_kwh: number;
    total_cost: number;
    peak_power_w: number;
  };
  rows: ReportRow[];
}

interface ReportsPageProps {
  operatingMode: OperatingMode;
}

export const ReportsPage: React.FC<ReportsPageProps> = ({ operatingMode }) => {
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [source, setSource] = useState<OperatingMode>(operatingMode);
  const [searchQuery, setSearchQuery] = useState('');
  const [report, setReport] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setSource(operatingMode);
  }, [operatingMode]);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<ReportResponse>(
        `/api/reports/summary?period=${period}&source=${source}`
      );
      setReport(res);
    } finally {
      setLoading(false);
    }
  }, [period, source]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const filteredRows =
    report?.rows.filter((r) => {
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        r.period_label.toLowerCase().includes(q) ||
        r.room_number.toLowerCase().includes(q) ||
        r.device_id.toLowerCase().includes(q)
      );
    }) || [];

  const csvHref = getCsvDownloadUrl(period, source);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 font-display">
            Electricity Consumption Reports
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Generate daily, weekly, and monthly energy statements from SQL storage and export CSV
            ledgers.
          </p>
        </div>

        <a
          href={csvHref}
          download
          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Download CSV Report</span>
        </a>
      </div>

      {/* Controls Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['daily', 'weekly', 'monthly'] as const).map((p) => (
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
                {p.charAt(0).toUpperCase() + p.slice(1)} Report
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['SIMULATION', 'HARDWARE'] as const).map((src) => (
              <button
                key={src}
                type="button"
                onClick={() => setSource(src)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  source === src
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {src === 'SIMULATION' ? 'Simulation Ledger' : 'Hardware Ledger'}
              </button>
            ))}
          </div>
        </div>

        <div className="relative w-full md:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter date, room, or device..."
            className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>
      </div>

      {/* Report Totals */}
      {report && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
            <div className="text-xs font-medium text-slate-500">Report Line Items</div>
            <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {report.totals.row_count}
            </div>
            <div className="text-xs text-slate-500">{period} intervals</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
            <div className="text-xs font-medium text-slate-500">Total Energy Billed</div>
            <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {report.totals.total_kwh.toFixed(4)} kWh
            </div>
            <div className="text-xs text-slate-500">Aggregated from SQL readings</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
            <div className="text-xs font-medium text-slate-500">Peak Recorded Demand</div>
            <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {report.totals.peak_power_w.toFixed(2)} W
            </div>
            <div className="text-xs text-slate-500">Maximum luminaire draw</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
            <div className="text-xs font-medium text-slate-500">Estimated Total Cost</div>
            <div className="text-2xl font-bold text-emerald-700 font-mono tabular-nums">
              {report.tariff.currency_symbol}
              {report.totals.total_cost.toFixed(2)}
            </div>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              @ {report.tariff.currency_symbol}
              {report.tariff.rate_per_kwh.toFixed(2)} / kWh
            </div>
          </div>
        </div>
      )}

      {/* Report Ledger Table */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Statement Breakdown</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Exact rows exported when downloading the CSV statement
          </p>
        </div>

        {loading ? (
          <div className="h-40 bg-slate-100 rounded animate-pulse" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 pr-3">Period</th>
                  <th className="py-2.5 px-3">Room</th>
                  <th className="py-2.5 px-3">Device ID</th>
                  <th className="py-2.5 px-3 text-right">Samples</th>
                  <th className="py-2.5 px-3 text-right">Avg Voltage</th>
                  <th className="py-2.5 px-3 text-right">Peak Power</th>
                  <th className="py-2.5 px-3 text-right">Energy (kWh)</th>
                  <th className="py-2.5 pl-3 text-right">Est. Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500">
                      No report records match your selection.
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row, idx) => (
                    <tr
                      key={`${row.period_label}-${row.device_id}-${idx}`}
                      className="hover:bg-slate-50/80"
                    >
                      <td className="py-2.5 pr-3 font-mono tabular-nums font-medium text-slate-900">
                        {row.period_label}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">
                        Room {row.room_number} ({row.room_name})
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">
                        {row.device_id}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {row.sample_count}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {row.avg_voltage_v.toFixed(1)} V
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                        {row.peak_power_w.toFixed(2)} W
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {row.energy_kwh.toFixed(4)}
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                        {report?.tariff.currency_symbol}
                        {row.estimated_cost.toFixed(2)}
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
