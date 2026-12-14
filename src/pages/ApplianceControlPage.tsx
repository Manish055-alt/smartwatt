import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Power,
  XCircle,
} from 'lucide-react';
import { apiRequest, ESP32_BASE_URL } from '../api';
import { formatDateTime } from '../lib/format';
import type { Esp32LiveState } from '../lib/useEsp32Live';
import type { ControlRecord, DeviceItem, OperatingMode, RoomItem } from '../types';

interface ControlStatusCounts {
  pending_count: number;
  confirmed_count: number;
  failed_count: number;
  last_command_at: string | null;
}

interface ApplianceControlPageProps {
  esp32?: Esp32LiveState;
}

export const ApplianceControlPage: React.FC<ApplianceControlPageProps> = ({ esp32 }) => {
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [devices, setDevices] = useState<DeviceItem[]>([]);
  const [operatingMode, setOperatingMode] = useState<OperatingMode>('SIMULATION');
  const [selectedRoomFilter, setSelectedRoomFilter] = useState<number | 'ALL'>('ALL');
  const [expandedRoomIds, setExpandedRoomIds] = useState<number[]>([]);
  const initializedRoomsRef = useRef(false);
  const [counts, setCounts] = useState<ControlStatusCounts>({
    pending_count: 0,
    confirmed_count: 0,
    failed_count: 0,
    last_command_at: null,
  });
  const [history, setHistory] = useState<ControlRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'CONFIRMED' | 'PENDING' | 'FAILED'>(
    'ALL'
  );
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadControlState = useCallback(async () => {
    try {
      const [roomsRes, devRes, statRes, histRes] = await Promise.all([
        apiRequest<{ rooms: RoomItem[] }>('/api/rooms'),
        apiRequest<{ devices: DeviceItem[]; operating_mode: OperatingMode }>('/api/devices'),
        apiRequest<ControlStatusCounts>('/api/control/status'),
        apiRequest<{ history: ControlRecord[] }>(`/api/control/history?status=${statusFilter}`),
      ]);
      setRooms(roomsRes.rooms);
      if (!initializedRoomsRef.current && roomsRes.rooms.length > 0) {
        initializedRoomsRef.current = true;
        setExpandedRoomIds([roomsRes.rooms[0].id]);
      }
      setDevices(devRes.devices.filter((d) => d.is_active === 1));
      setOperatingMode(devRes.operating_mode);
      setCounts(statRes);
      setHistory(histRes.history);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadControlState();
    const pollMs = counts.pending_count > 0 ? 600 : 2500;
    const timer = setInterval(() => {
      void loadControlState();
    }, pollMs);
    return () => clearInterval(timer);
  }, [loadControlState, counts.pending_count]);

  const handleEsp32ManualRelay = async (state: 'on' | 'off') => {
    if (!esp32) return;
    setBannerMessage(null);
    const updated = await esp32.setRelay(state);
    if (updated) {
      setBannerMessage(
        `ESP32 relay manually set ${updated.relayOn ? 'ON' : 'OFF'} (Power: ${updated.powerW.toFixed(2)} W).`
      );
    } else {
      setBannerMessage(esp32.error || 'Failed to reach ESP32 relay endpoint.');
    }
  };

  const sendDeviceCommand = async (deviceId: string, command: 'ON' | 'OFF') => {
    if (operatingMode === 'HARDWARE' && esp32) {
      await handleEsp32ManualRelay(command === 'ON' ? 'on' : 'off');
      return;
    }
    setBannerMessage(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/control', {
        method: 'POST',
        body: JSON.stringify({ device_id: deviceId, command }),
      });
      setBannerMessage(res.message);
      await loadControlState();
    } catch (err) {
      setBannerMessage(err instanceof Error ? err.message : 'Command dispatch failed.');
    }
  };

  const sendRoomGroupCommand = async (roomId: number, command: 'ON' | 'OFF') => {
    if (operatingMode === 'HARDWARE' && esp32) {
      await handleEsp32ManualRelay(command === 'ON' ? 'on' : 'off');
      return;
    }
    setBannerMessage(null);
    try {
      const res = await apiRequest<{ message: string }>(`/api/rooms/${roomId}/control`, {
        method: 'POST',
        body: JSON.stringify({ command }),
      });
      setBannerMessage(res.message);
      await loadControlState();
    } catch (err) {
      setBannerMessage(err instanceof Error ? err.message : 'Room control command failed.');
    }
  };

  const toggleRoomDropdown = (roomId: number) => {
    setExpandedRoomIds((prev) =>
      prev.includes(roomId) ? prev.filter((id) => id !== roomId) : [...prev, roomId]
    );
  };

  const handleSelectRoomFilter = (value: string) => {
    if (value === 'ALL') {
      setSelectedRoomFilter('ALL');
      return;
    }
    const id = Number(value);
    setSelectedRoomFilter(id);
    setExpandedRoomIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  const visibleRooms =
    selectedRoomFilter === 'ALL'
      ? rooms
      : rooms.filter((r) => r.id === selectedRoomFilter);

  return (
    <div className="space-y-6">
      {/* Header & Room Select Dropdown */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 font-display">Appliance Control</h1>
          <p className="text-sm text-slate-600 mt-1">
            Select a room from the dropdown or expand rooms one by one below. Commands update state
            only after {operatingMode === 'SIMULATION' ? 'Simulator' : 'ESP32_NODE_101'} confirmation.
          </p>
        </div>

        {rooms.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            <label htmlFor="room-control-filter" className="text-xs font-medium text-slate-600">
              Room:
            </label>
            <select
              id="room-control-filter"
              value={selectedRoomFilter === 'ALL' ? 'ALL' : String(selectedRoomFilter)}
              onChange={(e) => handleSelectRoomFilter(e.target.value)}
              className="px-3 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 min-w-[210px]"
            >
              <option value="ALL">All Rooms ({rooms.length})</option>
              {rooms.map((r) => (
                <option key={r.id} value={String(r.id)}>
                  Room {r.room_number} — {r.room_name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {bannerMessage && (
        <div className="bg-slate-900 text-white rounded-xl px-5 py-3 text-xs flex items-center justify-between gap-4">
          <span>{bannerMessage}</span>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="text-slate-300 hover:text-white whitespace-nowrap"
          >
            Close
          </button>
        </div>
      )}

      {/* Command Execution Status Counters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Pending Commands</div>
          <div className="text-2xl font-bold text-amber-700 font-mono tabular-nums">
            {counts.pending_count}
          </div>
          <div className="text-xs text-slate-500">Awaiting acknowledgement</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Successful Commands</div>
          <div className="text-2xl font-bold text-emerald-700 font-mono tabular-nums">
            {counts.confirmed_count}
          </div>
          <div className="text-xs text-slate-500">Confirmed relay actuation</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Failed Commands</div>
          <div className="text-2xl font-bold text-red-700 font-mono tabular-nums">
            {counts.failed_count}
          </div>
          <div className="text-xs text-slate-500">Timeout or offline controller</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Last Command Time</div>
          <div className="text-sm font-bold text-slate-900 font-mono tabular-nums pt-1">
            {formatDateTime(counts.last_command_at)}
          </div>
          <div className="text-xs text-slate-500">Latest dispatch timestamp</div>
        </div>
      </div>

      {/* Direct ESP32 Hardware Relay & Threshold Card */}
      {operatingMode === 'HARDWARE' && (
        <div
          className={`rounded-xl border p-6 space-y-4 ${
            esp32?.status && (esp32.status.alert || esp32.status.powerW > esp32.status.thresholdW)
              ? 'bg-red-50 border-red-200'
              : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-500">
                Direct ESP32 HTTP Controller ({ESP32_BASE_URL})
              </div>
              <h2 className="text-base font-bold text-slate-900">
                Hardware Relay & Threshold Monitor
              </h2>
              {esp32?.status ? (
                <div className="text-xs font-mono tabular-nums text-slate-700 space-y-1 pt-1">
                  <div>
                    Relay State:{' '}
                    <strong
                      className={esp32.status.relayOn ? 'text-emerald-700' : 'text-slate-900'}
                    >
                      {esp32.status.relayOn ? 'ON' : 'OFF'}
                    </strong>{' '}
                    · Live Power: <strong>{esp32.status.powerW.toFixed(2)} W</strong> · Threshold:{' '}
                    <strong>{esp32.status.thresholdW.toFixed(2)} W</strong>
                  </div>
                  <div
                    className={
                      esp32.status.alert || esp32.status.powerW > esp32.status.thresholdW
                        ? 'text-red-700 font-semibold'
                        : 'text-emerald-700'
                    }
                  >
                    Alert Status:{' '}
                    {esp32.status.alert || esp32.status.powerW > esp32.status.thresholdW
                      ? `ALERT — ${esp32.status.message || 'Threshold crossed (Alert only — relay stays in current state until you manually switch it)'}`
                      : esp32.status.message || 'Normal (No threshold alert)'}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-600 pt-1">
                  {esp32?.error || `Connecting to ${ESP32_BASE_URL}/status...`}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={Boolean(esp32?.relayPending)}
                onClick={() => void handleEsp32ManualRelay('on')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
              >
                <Power className="w-3.5 h-3.5" />
                <span>Switch ESP32 ON</span>
              </button>
              <button
                type="button"
                disabled={Boolean(esp32?.relayPending)}
                onClick={() => void handleEsp32ManualRelay('off')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
              >
                <Power className="w-3.5 h-3.5" />
                <span>Switch ESP32 OFF</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Vertical List of Collapsible Room Dropdowns */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Campus Rooms ({visibleRooms.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any room to open its dropdown list of lights and controls.
            </p>
          </div>
          {visibleRooms.length > 1 && (
            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => setExpandedRoomIds(visibleRooms.map((r) => r.id))}
                className="font-medium text-emerald-700 hover:underline"
              >
                Expand All
              </button>
              <button
                type="button"
                onClick={() => setExpandedRoomIds([])}
                className="font-medium text-slate-600 hover:text-slate-900"
              >
                Collapse All
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <div className="p-6">
            <div className="h-32 bg-slate-100 rounded-lg animate-pulse" />
          </div>
        ) : visibleRooms.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Building2 className="w-8 h-8 text-slate-300 mx-auto" />
            <div className="text-sm font-medium text-slate-700">No rooms available</div>
            <p className="text-xs text-slate-500">
              Add a room and lights in Room Management to control them here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {visibleRooms.map((room) => {
              const roomDevices = devices.filter((d) => d.room_id === room.id);
              const isExpanded = expandedRoomIds.includes(room.id);
              const isHw = operatingMode === 'HARDWARE';
              const hwStatus = isHw ? esp32?.status ?? null : null;
              const hasPendingInRoom = isHw
                ? Boolean(esp32?.relayPending)
                : roomDevices.some((d) => d.last_command?.command_status === 'PENDING');
              const allOn = isHw
                ? Boolean(hwStatus?.relayOn)
                : roomDevices.length > 0 && roomDevices.every((d) => d.current_status === 'ON');
              const allOff = isHw
                ? hwStatus
                  ? !hwStatus.relayOn
                  : false
                : roomDevices.length > 0 && roomDevices.every((d) => d.current_status === 'OFF');

              return (
                <div key={room.id}>
                  {/* Room Dropdown Trigger Row */}
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={isExpanded}
                    onClick={() => toggleRoomDropdown(room.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleRoomDropdown(room.id);
                      }
                    }}
                    className={`px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer transition-colors ${
                      isExpanded ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span className="mt-1 text-slate-500 shrink-0">
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </span>
                      <div>
                        <div className="text-base font-bold text-slate-900 font-display">
                          Room {room.room_number} — {room.room_name}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {room.building} · {room.floor} ·{' '}
                          {isHw && hwStatus
                            ? `${hwStatus.relayOn ? roomDevices.length : 0}/${roomDevices.length}`
                            : `${room.lights_on_count ?? 0}/${roomDevices.length}`}{' '}
                          Lights ON ·{' '}
                          <span className="font-mono tabular-nums">
                            {isHw && hwStatus
                              ? hwStatus.powerW.toFixed(2)
                              : (room.current_power_w ?? 0).toFixed(2)}{' '}
                            W
                          </span>
                        </div>
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-2 shrink-0 pl-7 sm:pl-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={roomDevices.length === 0 || hasPendingInRoom || allOn}
                        onClick={() => void sendRoomGroupCommand(room.id, 'ON')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>All ON</span>
                      </button>
                      <button
                        type="button"
                        disabled={roomDevices.length === 0 || hasPendingInRoom || allOff}
                        onClick={() => void sendRoomGroupCommand(room.id, 'OFF')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>All OFF</span>
                      </button>
                    </div>
                  </div>

                  {/* Expanded Room Lights List */}
                  {isExpanded && (
                    <div className="bg-white border-t border-slate-100">
                      {roomDevices.length === 0 ? (
                        <div className="px-12 py-5 text-xs text-slate-500">
                          No lights registered in Room {room.room_number} yet. Add lights in Room
                          Management.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {roomDevices.map((dev) => {
                            const isPending = isHw
                              ? Boolean(esp32?.relayPending)
                              : dev.last_command?.command_status === 'PENDING';
                            const effectiveStatus: 'ON' | 'OFF' =
                              isHw && hwStatus
                                ? hwStatus.relayOn
                                  ? 'ON'
                                  : 'OFF'
                                : dev.current_status;
                            const drawWatts =
                              isHw && hwStatus
                                ? hwStatus.powerW
                                : dev.latest_reading?.power_watts ?? 0;

                            return (
                              <div
                                key={dev.id}
                                className="pl-12 pr-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                              >
                                <div className="space-y-1">
                                  <div className="flex items-center gap-3">
                                    <span className="text-sm font-bold text-slate-900 font-display">
                                      {dev.device_id} — {dev.device_name}
                                    </span>
                                    <span className="text-slate-300">·</span>
                                    <span
                                      className={`text-xs font-bold font-mono ${
                                        effectiveStatus === 'ON'
                                          ? 'text-emerald-700'
                                          : 'text-slate-600'
                                      }`}
                                    >
                                      Confirmed State: {effectiveStatus}
                                    </span>
                                  </div>
                                  <div className="text-xs text-slate-500 font-mono tabular-nums">
                                    Relay Ch {dev.relay_channel} · GPIO {dev.gpio_pin} · Draw:{' '}
                                    {drawWatts.toFixed(2)} W ·{' '}
                                    {isHw && hwStatus ? (
                                      <span>
                                        Threshold: {hwStatus.thresholdW.toFixed(2)} W ·{' '}
                                        {hwStatus.alert
                                          ? `Alert: ${hwStatus.message}`
                                          : hwStatus.message || 'Normal'}
                                      </span>
                                    ) : (
                                      <>
                                        Voltage:{' '}
                                        {(dev.latest_reading?.voltage ?? 230.0).toFixed(1)} V · Last
                                        Command:{' '}
                                        {dev.last_command
                                          ? `${dev.last_command.command} (${dev.last_command.command_status}) at ${formatDateTime(
                                              dev.last_command.requested_at
                                            )}`
                                          : 'None'}
                                      </>
                                    )}
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                                  {isPending && (
                                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 mr-1">
                                      <Clock className="w-3.5 h-3.5" />
                                      <span>Waiting for confirmation...</span>
                                    </span>
                                  )}

                                  <button
                                    type="button"
                                    disabled={isPending || effectiveStatus === 'ON'}
                                    onClick={() => void sendDeviceCommand(dev.device_id, 'ON')}
                                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
                                  >
                                    <Power className="w-3.5 h-3.5" />
                                    <span>Switch ON</span>
                                  </button>

                                  <button
                                    type="button"
                                    disabled={isPending || effectiveStatus === 'OFF'}
                                    onClick={() => void sendDeviceCommand(dev.device_id, 'OFF')}
                                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
                                  >
                                    <Power className="w-3.5 h-3.5" />
                                    <span>Switch OFF</span>
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Control History Audit Log */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Control Execution History</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Complete audit log from SQL appliance_controls table
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
            {(['ALL', 'CONFIRMED', 'PENDING', 'FAILED'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === tab
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab === 'ALL' ? 'All' : tab.charAt(0) + tab.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-2.5 pr-3">ID</th>
                <th className="py-2.5 px-3">Room</th>
                <th className="py-2.5 px-3">Device</th>
                <th className="py-2.5 px-3">Command</th>
                <th className="py-2.5 px-3">Mode</th>
                <th className="py-2.5 px-3">Execution Status</th>
                <th className="py-2.5 px-3 text-right">Response</th>
                <th className="py-2.5 pl-3 text-right">Requested At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    No commands match the selected status filter.
                  </td>
                </tr>
              ) : (
                history.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/80">
                    <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-500">
                      #{item.id}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-700">
                      Room {item.room_number}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">
                      {item.device_id}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-slate-800">
                      {item.command}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">
                      {item.execution_mode === 'SIMULATION' ? 'Simulation' : 'Hardware'}
                    </td>
                    <td className="py-2.5 px-3">
                      {item.command_status === 'CONFIRMED' && (
                        <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Confirmed</span>
                        </span>
                      )}
                      {item.command_status === 'PENDING' && (
                        <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                          <Clock className="w-3.5 h-3.5" />
                          <span>Pending</span>
                        </span>
                      )}
                      {item.command_status === 'FAILED' && (
                        <div className="space-y-0.5">
                          <span className="inline-flex items-center gap-1.5 font-medium text-red-700">
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Failed</span>
                          </span>
                          {item.failure_reason && (
                            <div className="text-[11px] text-slate-500">{item.failure_reason}</div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {item.response_ms !== null ? `${item.response_ms} ms` : '—'}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-slate-500">
                      {formatDateTime(item.requested_at)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
