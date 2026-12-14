import React, { useCallback, useEffect, useState } from 'react';
import { Code2, Download, Play, Square } from 'lucide-react';
import { apiRequest } from '../api';
import type { AdminUser, HardwareNodeStatus, OperatingMode, Tariff } from '../types';

interface SettingsResponse {
  user: AdminUser;
  tariff: Tariff;
  hardware: HardwareNodeStatus;
  simulation: {
    is_running: boolean;
    interval_ms: number;
    nominal_voltage: number;
    auto_anomaly_enabled: boolean;
  };
}

interface BlueprintFile {
  key: string;
  label: string;
  content: string;
}

interface SettingsPageProps {
  onGlobalRefresh: () => Promise<void>;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ onGlobalRefresh }) => {
  const [settings, setSettings] = useState<SettingsResponse | null>(null);
  const [blueprintFiles, setBlueprintFiles] = useState<BlueprintFile[]>([]);
  const [selectedFileKey, setSelectedFileKey] = useState<string>('schema_sql');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Form states
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [tariffName, setTariffName] = useState('');
  const [ratePerKwh, setRatePerKwh] = useState('8.50');
  const [currencySymbol, setCurrencySymbol] = useState('₹');
  const [fixedCharge, setFixedCharge] = useState('0');

  const [intervalSec, setIntervalSec] = useState('4');
  const [nominalVoltage, setNominalVoltage] = useState('230');
  const [autoAnomaly, setAutoAnomaly] = useState(false);

  const loadSettings = useCallback(async () => {
    const [res, bpRes] = await Promise.all([
      apiRequest<SettingsResponse>('/api/settings'),
      apiRequest<{ files: BlueprintFile[] }>('/api/blueprint/files'),
    ]);
    setSettings(res);
    setBlueprintFiles(bpRes.files);

    setFullName(res.user.full_name);
    setEmail(res.user.email);

    setTariffName(res.tariff.tariff_name);
    setRatePerKwh(String(res.tariff.rate_per_kwh));
    setCurrencySymbol(res.tariff.currency_symbol);
    setFixedCharge(String(res.tariff.fixed_monthly_charge));

    setIntervalSec(String(Math.round(res.simulation.interval_ms / 1000)));
    setNominalVoltage(String(res.simulation.nominal_voltage));
    setAutoAnomaly(res.simulation.auto_anomaly_enabled);
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setError(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          full_name: fullName,
          email,
          current_password: currentPassword || undefined,
          new_password: newPassword || undefined,
        }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setNotice(res.message);
      await loadSettings();
      await onGlobalRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update profile.');
    }
  };

  const handleSaveTariff = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setError(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/settings/tariff', {
        method: 'PATCH',
        body: JSON.stringify({
          tariff_name: tariffName,
          rate_per_kwh: Number(ratePerKwh),
          currency_symbol: currencySymbol,
          fixed_monthly_charge: Number(fixedCharge),
        }),
      });
      setNotice(res.message);
      await loadSettings();
      await onGlobalRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update tariff.');
    }
  };

  const handleSwitchMode = async (mode: OperatingMode) => {
    setNotice(null);
    setError(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/settings/mode', {
        method: 'PATCH',
        body: JSON.stringify({ operating_mode: mode }),
      });
      setNotice(res.message);
      await loadSettings();
      await onGlobalRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to switch operating mode.');
    }
  };

  const handleToggleSimulator = async (start: boolean) => {
    setNotice(null);
    await apiRequest(start ? '/api/simulation/start' : '/api/simulation/stop', {
      method: 'POST',
    });
    setNotice(start ? 'Simulation service started.' : 'Simulation service stopped.');
    await loadSettings();
    await onGlobalRefresh();
  };

  const handleSaveSimConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setError(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/simulation/config', {
        method: 'PATCH',
        body: JSON.stringify({
          interval_ms: Number(intervalSec) * 1000,
          nominal_voltage: Number(nominalVoltage),
          auto_anomaly_enabled: autoAnomaly,
        }),
      });
      setNotice(res.message);
      await loadSettings();
      await onGlobalRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update simulator parameters.');
    }
  };

  const downloadFileContent = (file: BlueprintFile) => {
    const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const parts = file.label.split('/');
    a.download = parts[parts.length - 1];
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const activeFile = blueprintFiles.find((f) => f.key === selectedFileKey) || blueprintFiles[0];

  if (!settings) {
    return <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 font-display">System Settings</h1>
        <p className="text-sm text-slate-600 mt-1">
          Configure administrator credentials, institutional electricity tariff, operating mode,
          simulator parameters, and downloadable project blueprints.
        </p>
      </div>

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-5 py-3 text-xs font-medium">
          {notice}
        </div>
      )}
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl px-5 py-3 text-xs font-medium">
          {error}
        </div>
      )}

      {/* Operating Mode & Simulation Service */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Operating Mode */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">System Operating Mode</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              SmartWatt strictly separates virtual simulation readings from physical ESP32 sensor
              data.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => void handleSwitchMode('SIMULATION')}
              className={`flex-1 py-2 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                settings.hardware.operating_mode === 'SIMULATION'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Simulation Mode (Virtual Data)
            </button>
            <button
              type="button"
              onClick={() => void handleSwitchMode('HARDWARE')}
              className={`flex-1 py-2 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                settings.hardware.operating_mode === 'HARDWARE'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Hardware Mode (ESP32 Real Data)
            </button>
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-600">Background Simulator Worker</span>
              <span className="font-semibold text-slate-900">
                {settings.simulation.is_running ? 'Running' : 'Stopped'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={settings.simulation.is_running}
                onClick={() => void handleToggleSimulator(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 rounded-lg whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Start Simulation</span>
              </button>
              <button
                type="button"
                disabled={!settings.simulation.is_running}
                onClick={() => void handleToggleSimulator(false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-lg whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop Simulation</span>
              </button>
            </div>
          </div>
        </div>

        {/* Simulation Engine Tuning */}
        <form
          onSubmit={handleSaveSimConfig}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900">Simulation Parameters</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Adjust virtual meter sampling frequency and automatic anomaly frequency.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">
                Sampling Interval (Seconds)
              </label>
              <input
                type="number"
                min={2}
                max={30}
                value={intervalSec}
                onChange={(e) => setIntervalSec(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">
                Nominal Supply Voltage (V)
              </label>
              <input
                type="number"
                min={200}
                max={245}
                step="0.5"
                value={nominalVoltage}
                onChange={(e) => setNominalVoltage(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={autoAnomaly}
              onChange={(e) => setAutoAnomaly(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
            />
            <span>Automatically generate periodic simulated load anomalies every 12 ticks</span>
          </label>

          <div className="flex justify-end">
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
            >
              Save Simulation Settings
            </button>
          </div>
        </form>
      </div>

      {/* Electricity Tariff & Admin Profile */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Electricity Tariff */}
        <form
          onSubmit={handleSaveTariff}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Electricity Tariff Configuration
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Updates cost calculations across Dashboard, Room Management, Analytics, and CSV Reports.
            </p>
          </div>

          <div className="space-y-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Tariff Schedule Name</label>
              <input
                type="text"
                required
                value={tariffName}
                onChange={(e) => setTariffName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Currency</label>
                <input
                  type="text"
                  maxLength={4}
                  required
                  value={currencySymbol}
                  onChange={(e) => setCurrencySymbol(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Rate per kWh</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.1"
                  required
                  value={ratePerKwh}
                  onChange={(e) => setRatePerKwh(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Fixed Charge</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  required
                  value={fixedCharge}
                  onChange={(e) => setFixedCharge(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
            >
              Update Tariff
            </button>
          </div>
        </form>

        {/* Admin Profile */}
        <form
          onSubmit={handleSaveProfile}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900">Administrator Profile</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Account username: <span className="font-mono text-slate-800">{settings.user.username}</span>
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Full Name</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">
                Current Password (optional)
              </label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Required only to change password"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">
                New Password (optional)
              </label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min 6 characters"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
            >
              Save Profile
            </button>
          </div>
        </form>
      </div>

      {/* Engineering Project Source Pack (MySQL, ESP32 Firmware, Python Flask & Setup Guides) */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Code2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Engineering Mini-Project Reference Files (MySQL, Python Flask & ESP32)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Inspect and download phpMyAdmin SQL scripts, ESP32 Arduino sketch, Python Flask
                modules, and Windows/XAMPP setup guides.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeFile && (
              <button
                type="button"
                onClick={() => downloadFileContent(activeFile)}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download {activeFile.label.split('/').pop()}</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 p-1 bg-slate-100 rounded-lg">
          {blueprintFiles.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setSelectedFileKey(f.key)}
              className={`px-3 py-1.5 text-xs font-mono rounded-md transition-colors whitespace-nowrap ${
                selectedFileKey === f.key
                  ? 'bg-white text-slate-900 font-semibold shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {activeFile && (
          <pre className="bg-slate-950 text-slate-100 rounded-xl p-4 text-xs font-mono overflow-x-auto max-h-96 leading-relaxed">
            <code>{activeFile.content}</code>
          </pre>
        )}
      </div>
    </div>
  );
};
