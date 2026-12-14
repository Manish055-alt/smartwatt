import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Building2,
  Cpu,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Pause,
  Play,
  Power,
  Settings,
  X,
} from 'lucide-react';
import { ESP32_BASE_URL } from '../api';
import type { Esp32LiveState } from '../lib/useEsp32Live';
import type { AdminUser, NavPage, OperatingMode } from '../types';

interface LayoutProps {
  user: AdminUser;
  currentPage: NavPage;
  onNavigate: (page: NavPage) => void;
  operatingMode: OperatingMode;
  simulationRunning: boolean;
  activeAnomaliesCount: number;
  esp32?: Esp32LiveState;
  onToggleSimulation: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}

interface NavGroup {
  groupTitle: string;
  items: Array<{
    id: NavPage;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }>;
}

export const Layout: React.FC<LayoutProps> = ({
  user,
  currentPage,
  onNavigate,
  operatingMode,
  simulationRunning,
  activeAnomaliesCount,
  esp32,
  onToggleSimulation,
  onLogout,
  children,
}) => {
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const navGroups: NavGroup[] = [
    {
      groupTitle: 'Overview',
      items: [{ id: 'dashboard', label: 'Main Dashboard', icon: LayoutDashboard }],
    },
    {
      groupTitle: 'Campus Spaces',
      items: [{ id: 'rooms', label: 'Room Management', icon: Building2 }],
    },
    {
      groupTitle: 'Control & Telemetry',
      items: [
        { id: 'devices', label: 'Appliance Control', icon: Power },
        { id: 'energy', label: 'Energy Monitoring', icon: Activity },
        {
          id: 'anomalies',
          label: 'Anomaly Detection',
          icon: AlertTriangle,
          count: activeAnomaliesCount > 0 ? activeAnomaliesCount : undefined,
        },
        { id: 'anomaly_history', label: 'Anomaly History', icon: History },
      ],
    },
    {
      groupTitle: 'Insights & System',
      items: [
        { id: 'analytics', label: 'Analytics', icon: BarChart3 },
        { id: 'reports', label: 'Reports', icon: FileSpreadsheet },
        { id: 'hardware', label: 'Hardware Status', icon: Cpu },
        { id: 'settings', label: 'Settings', icon: Settings },
      ],
    },
  ];

  const handleSelectPage = (page: NavPage) => {
    onNavigate(page);
    setMobileDrawerOpen(false);
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      <div className="px-6 py-5 border-b border-slate-200 flex items-center justify-between">
        <button
          type="button"
          onClick={() => handleSelectPage('dashboard')}
          className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded"
        >
          <span className="text-lg font-bold tracking-tight text-slate-900 font-display whitespace-nowrap">
            SmartWatt
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileDrawerOpen(false)}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
          aria-label="Close navigation menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-4 py-5 space-y-6">
        {navGroups.map((group) => (
          <div key={group.groupTitle}>
            <div className="px-3 mb-2 text-xs font-medium text-slate-400">{group.groupTitle}</div>
            <div className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = currentPage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectPage(item.id)}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span className="flex items-center gap-3 truncate">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-emerald-400' : 'text-slate-400'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.count !== undefined && (
                      <span
                        className={`text-xs font-mono tabular-nums shrink-0 ${
                          isActive ? 'text-amber-300' : 'text-amber-700 font-semibold'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-4 border-t border-slate-200 space-y-3">
        <div className="px-2">
          <div className="text-sm font-semibold text-slate-900 truncate">{user.full_name}</div>
          <div className="text-xs text-slate-500 truncate">
            {user.username} · {user.role}
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="relative w-64 max-w-[80vw] h-full z-10">{renderSidebarContent()}</div>
        </div>
      )}

      {/* Main Workspace Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Strict 3-Zone Top Header Contract */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-6 py-3.5 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand / Mobile Menu Trigger */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <a
              href="#dashboard"
              onClick={(e) => {
                e.preventDefault();
                handleSelectPage('dashboard');
              }}
              className="text-base font-bold tracking-tight text-slate-900 font-display whitespace-nowrap shrink-0"
            >
              SmartWatt
            </a>
          </div>

          {/* Zone 2: 5 Single-Line Text Navigation Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            {[
              { id: 'dashboard' as NavPage, label: 'Dashboard' },
              { id: 'devices' as NavPage, label: 'Control' },
              { id: 'energy' as NavPage, label: 'Energy' },
              { id: 'anomalies' as NavPage, label: 'Anomalies' },
              { id: 'reports' as NavPage, label: 'Reports' },
            ].map((link) => (
              <button
                key={link.id}
                type="button"
                onClick={() => handleSelectPage(link.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  currentPage === link.id
                    ? 'border-slate-900 text-slate-900 font-semibold'
                    : 'border-transparent hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                {link.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 Primary Action Button */}
          <div className="flex items-center shrink-0">
            {operatingMode === 'SIMULATION' ? (
              <button
                type="button"
                onClick={onToggleSimulation}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  simulationRunning
                    ? 'bg-slate-900 text-white hover:bg-slate-800'
                    : 'bg-emerald-600 text-white hover:bg-emerald-700'
                }`}
              >
                {simulationRunning ? (
                  <>
                    <Pause className="w-3.5 h-3.5 shrink-0" />
                    <span>Pause Simulation</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 shrink-0" />
                    <span>Start Simulation</span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleSelectPage('hardware')}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Cpu className="w-3.5 h-3.5 shrink-0" />
                <span>Hardware Status</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 px-6 py-6 lg:px-8 lg:py-7 max-w-[1360px] w-full mx-auto space-y-6">
          {/* Mandatory Operating Mode Source Identification Strip */}
          {operatingMode === 'SIMULATION' ? (
            <div className="bg-amber-50/90 border border-amber-200 rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3 text-sm text-amber-950">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" />
                <div>
                  <span className="font-semibold">
                    Simulation Mode — Not Real Hardware Data
                  </span>
                  <span className="text-amber-800">
                    {' '}
                    · Virtual simulator is{' '}
                    {simulationRunning ? 'actively generating' : 'paused from generating'} readings
                    for Room 101 (LIGHT_01) and saving to SQL storage.
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleSelectPage('settings')}
                className="text-xs font-semibold text-amber-900 hover:underline whitespace-nowrap shrink-0 self-start sm:self-center"
              >
                Configure Mode
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="bg-emerald-50/80 border border-emerald-200 rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-start sm:items-center gap-3 text-sm text-emerald-950">
                  <Cpu className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5 sm:mt-0" />
                  <div>
                    <span className="font-semibold">Hardware Mode — Direct ESP32 HTTP</span>
                    <span className="text-emerald-800">
                      {' '}
                      {esp32?.status ? (
                        <span className="font-mono tabular-nums">
                          · {ESP32_BASE_URL} · Relay {esp32.status.relayOn ? 'ON' : 'OFF'} · Power{' '}
                          {esp32.status.powerW.toFixed(2)} W / Threshold{' '}
                          {esp32.status.thresholdW.toFixed(2)} W
                        </span>
                      ) : esp32?.error ? (
                        <span>
                          · Polling {ESP32_BASE_URL} ({esp32.error})
                        </span>
                      ) : (
                        <span>· Connecting to {ESP32_BASE_URL}...</span>
                      )}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleSelectPage('hardware')}
                  className="text-xs font-semibold text-emerald-900 hover:underline whitespace-nowrap shrink-0 self-start sm:self-center"
                >
                  Inspect ESP32 Node
                </button>
              </div>

              {esp32?.status &&
                (esp32.status.alert || esp32.status.powerW > esp32.status.thresholdW) && (
                  <div className="bg-red-50 border border-red-200 rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="flex items-start sm:items-center gap-3 text-sm text-red-950">
                      <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5 sm:mt-0" />
                      <div>
                        <span className="font-semibold">
                          ESP32 Power Threshold Alert (Alert Only — Manual Relay Control):
                        </span>{' '}
                        <span className="text-red-800">
                          {esp32.status.message ||
                            `Measured ${esp32.status.powerW.toFixed(2)} W exceeded threshold ${esp32.status.thresholdW.toFixed(2)} W.`}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSelectPage('devices')}
                      className="text-xs font-semibold text-red-900 hover:underline whitespace-nowrap shrink-0 self-start sm:self-center"
                    >
                      Open Appliance Control
                    </button>
                  </div>
                )}
            </div>
          )}

          {children}
        </main>
      </div>
    </div>
  );
};
