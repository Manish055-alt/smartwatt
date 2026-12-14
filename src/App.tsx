import React, { useCallback, useEffect, useState } from 'react';
import { ApiError, apiRequest, clearAuthToken, getAuthToken } from './api';
import { Layout } from './components/Layout';
import { useEsp32Live } from './lib/useEsp32Live';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AnomaliesPage } from './pages/AnomaliesPage';
import { ApplianceControlPage } from './pages/ApplianceControlPage';
import { DashboardPage } from './pages/DashboardPage';
import { EnergyMonitoringPage } from './pages/EnergyMonitoringPage';
import { HardwareStatusPage } from './pages/HardwareStatusPage';
import { LoginPage } from './pages/LoginPage';
import { ReportsPage } from './pages/ReportsPage';
import { RoomsPage } from './pages/RoomsPage';
import { SettingsPage } from './pages/SettingsPage';
import type { AdminUser, DashboardResponse, NavPage } from './types';

export default function App() {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [currentPage, setCurrentPage] = useState<NavPage>('dashboard');
  const [selectedRoomId, setSelectedRoomId] = useState<number>(1);
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    try {
      const snap = await apiRequest<DashboardResponse>('/api/dashboard');
      setDashboard(snap);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearAuthToken();
        setUser(null);
      }
    } finally {
      setDashboardLoading(false);
    }
  }, []);

  useEffect(() => {
    const verifySession = async () => {
      const token = getAuthToken();
      if (!token) {
        setAuthChecking(false);
        return;
      }
      try {
        const res = await apiRequest<{ user: AdminUser }>('/api/profile');
        setUser(res.user);
        await loadDashboard();
      } catch {
        clearAuthToken();
        setUser(null);
      } finally {
        setAuthChecking(false);
      }
    };
    void verifySession();
  }, [loadDashboard]);

  // Poll dashboard state periodically so live simulation updates propagate automatically
  useEffect(() => {
    if (!user) return;
    const pollMs =
      dashboard && dashboard.totals.pending_commands_count > 0 ? 650 : 3000;
    const timer = setInterval(() => {
      void loadDashboard();
    }, pollMs);
    return () => clearInterval(timer);
  }, [user, dashboard, loadDashboard]);

  const operatingMode = dashboard?.operating_mode || 'SIMULATION';
  const esp32 = useEsp32Live(Boolean(user) && operatingMode === 'HARDWARE');

  const handleToggleSimulation = async () => {
    if (!dashboard) return;
    const endpoint = dashboard.simulation_running
      ? '/api/simulation/stop'
      : '/api/simulation/start';
    await apiRequest(endpoint, { method: 'POST' });
    await loadDashboard();
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/logout', { method: 'POST' });
    } catch {
      // ignore if session already invalidated
    }
    clearAuthToken();
    setUser(null);
    setDashboard(null);
  };

  const handleLoginSuccess = async (loggedInUser: AdminUser) => {
    setUser(loggedInUser);
    setCurrentPage('dashboard');
    setDashboardLoading(true);
    await loadDashboard();
  };

  const handleNavigate = (page: NavPage, roomId?: number) => {
    if (roomId !== undefined) {
      setSelectedRoomId(roomId);
    }
    setCurrentPage(page);
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <div className="text-sm font-medium text-slate-600">Loading SmartWatt workspace...</div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage onLoginSuccess={(u) => void handleLoginSuccess(u)} />;
  }

  const simulationRunning = dashboard?.simulation_running ?? true;
  const esp32HasAlert =
    operatingMode === 'HARDWARE' &&
    Boolean(
      esp32.status && (esp32.status.alert || esp32.status.powerW > esp32.status.thresholdW)
    );
  const activeAnomaliesCount = esp32HasAlert
    ? Math.max(1, dashboard?.totals.active_anomalies_count ?? 0)
    : dashboard?.totals.active_anomalies_count ?? 0;

  return (
    <Layout
      user={user}
      currentPage={currentPage}
      onNavigate={(p) => handleNavigate(p)}
      operatingMode={operatingMode}
      simulationRunning={simulationRunning}
      activeAnomaliesCount={activeAnomaliesCount}
      esp32={esp32}
      onToggleSimulation={() => void handleToggleSimulation()}
      onLogout={() => void handleLogout()}
    >
      {currentPage === 'dashboard' && (
        <DashboardPage
          data={dashboard}
          loading={dashboardLoading}
          esp32={esp32}
          onRefresh={loadDashboard}
          onNavigate={handleNavigate}
        />
      )}

      {currentPage === 'rooms' && (
        <RoomsPage
          selectedRoomId={selectedRoomId}
          onSelectRoomId={(id) => setSelectedRoomId(id)}
          esp32={esp32}
          onChanged={loadDashboard}
        />
      )}

      {currentPage === 'devices' && <ApplianceControlPage esp32={esp32} />}

      {currentPage === 'energy' && (
        <EnergyMonitoringPage operatingMode={operatingMode} esp32={esp32} />
      )}

      {currentPage === 'anomalies' && (
        <AnomaliesPage
          viewMode="active"
          operatingMode={operatingMode}
          esp32={esp32}
          onNavigate={(p) => handleNavigate(p)}
          onChanged={loadDashboard}
        />
      )}

      {currentPage === 'anomaly_history' && (
        <AnomaliesPage
          viewMode="history"
          operatingMode={operatingMode}
          esp32={esp32}
          onNavigate={(p) => handleNavigate(p)}
          onChanged={loadDashboard}
        />
      )}

      {currentPage === 'analytics' && <AnalyticsPage operatingMode={operatingMode} />}

      {currentPage === 'reports' && <ReportsPage operatingMode={operatingMode} />}

      {currentPage === 'hardware' && <HardwareStatusPage esp32={esp32} />}

      {currentPage === 'settings' && <SettingsPage onGlobalRefresh={loadDashboard} />}
    </Layout>
  );
}
