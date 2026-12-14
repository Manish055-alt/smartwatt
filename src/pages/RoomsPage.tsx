import React, { useCallback, useEffect, useState } from 'react';
import { Line } from 'react-chartjs-2';
import { Building2, Clock, Plus, Power, Trash2 } from 'lucide-react';
import { apiRequest, ESP32_BASE_URL } from '../api';
import '../lib/chartSetup';
import { formatDateTime } from '../lib/format';
import type { Esp32LiveState } from '../lib/useEsp32Live';
import type { DeviceItem, OperatingMode, RoomItem, Tariff } from '../types';

interface RoomDetailsResponse {
  room: RoomItem;
  operating_mode: OperatingMode;
  tariff: Tariff;
  summary: {
    registered_lights: number;
    lights_on: number;
    total_power_w: number;
    total_energy_kwh: number;
    estimated_cost: number;
  };
  devices: DeviceItem[];
  energy_chart: Array<{ day_label: string; kwh: number; avg_power_w: number }>;
}

interface RoomsPageProps {
  selectedRoomId: number;
  onSelectRoomId: (roomId: number) => void;
  esp32?: Esp32LiveState;
  onChanged?: () => Promise<void>;
}

export const RoomsPage: React.FC<RoomsPageProps> = ({
  selectedRoomId,
  onSelectRoomId,
  esp32,
  onChanged,
}) => {
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [tariff, setTariff] = useState<Tariff | null>(null);
  const [details, setDetails] = useState<RoomDetailsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Add Room Form
  const [showAddRoom, setShowAddRoom] = useState(false);
  const [roomNumber, setRoomNumber] = useState('');
  const [roomName, setRoomName] = useState('');
  const [building, setBuilding] = useState('Block A');
  const [floor, setFloor] = useState('Ground Floor');
  const [submittingRoom, setSubmittingRoom] = useState(false);

  // Add Light Form
  const [showAddLight, setShowAddLight] = useState(false);
  const [deviceId, setDeviceId] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const [relayChannel, setRelayChannel] = useState('1');
  const [gpioPin, setGpioPin] = useState('26');
  const [ratedWattage, setRatedWattage] = useState('36');
  const [submittingLight, setSubmittingLight] = useState(false);

  // Inline Delete Confirmations (no window.confirm)
  const [confirmDeleteRoomId, setConfirmDeleteRoomId] = useState<number | null>(null);
  const [confirmDeleteDeviceId, setConfirmDeleteDeviceId] = useState<string | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadRoomsAndDetails = useCallback(async () => {
    try {
      const roomsRes = await apiRequest<{ rooms: RoomItem[]; tariff: Tariff }>('/api/rooms');
      setRooms(roomsRes.rooms);
      setTariff(roomsRes.tariff);

      if (roomsRes.rooms.length === 0) {
        setDetails(null);
        return;
      }

      const activeId = roomsRes.rooms.some((r) => r.id === selectedRoomId)
        ? selectedRoomId
        : roomsRes.rooms[0].id;

      if (activeId !== selectedRoomId) {
        onSelectRoomId(activeId);
      }

      const detailRes = await apiRequest<RoomDetailsResponse>(`/api/rooms/${activeId}`);
      setDetails(detailRes);
    } finally {
      setLoading(false);
    }
  }, [selectedRoomId, onSelectRoomId]);

  useEffect(() => {
    void loadRoomsAndDetails();
    const timer = setInterval(() => {
      void loadRoomsAndDetails();
    }, 2500);
    return () => clearInterval(timer);
  }, [loadRoomsAndDetails]);

  // Suggest next available relay channel and device ID when opening Add Light form
  const openAddLightForm = () => {
    const nextChannel =
      details && details.devices.length > 0
        ? Math.max(...details.devices.map((d) => d.relay_channel)) + 1
        : 1;
    const nextGpio = 25 + nextChannel;
    const roomNum = details?.room.room_number || '101';
    const suggestedId =
      roomNum === '101'
        ? `LIGHT_0${nextChannel}`
        : `R${roomNum}_LIGHT_0${nextChannel}`;
    setDeviceId(suggestedId);
    setDeviceName(`Light ${nextChannel}`);
    setRelayChannel(String(nextChannel));
    setGpioPin(String(Math.min(33, nextGpio)));
    setRatedWattage('36');
    setShowAddLight((prev) => !prev);
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setErrorMsg(null);
    setSubmittingRoom(true);
    try {
      const res = await apiRequest<{ room: RoomItem }>('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({
          room_number: roomNumber,
          room_name: roomName,
          building,
          floor,
        }),
      });
      setRoomNumber('');
      setRoomName('');
      setShowAddRoom(false);
      onSelectRoomId(res.room.id);
      setNotice(`Room ${res.room.room_number} (${res.room.room_name}) added.`);
      await loadRoomsAndDetails();
      if (onChanged) await onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to add room.');
    } finally {
      setSubmittingRoom(false);
    }
  };

  const handleRemoveRoom = async (roomId: number) => {
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ message: string }>(`/api/rooms/${roomId}`, {
        method: 'DELETE',
      });
      setConfirmDeleteRoomId(null);
      setNotice(res.message);
      await loadRoomsAndDetails();
      if (onChanged) await onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to remove room.');
    }
  };

  const handleAddLight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!details) return;
    setNotice(null);
    setErrorMsg(null);
    setSubmittingLight(true);
    try {
      await apiRequest(`/api/rooms/${details.room.id}/devices`, {
        method: 'POST',
        body: JSON.stringify({
          device_id: deviceId,
          device_name: deviceName,
          device_type: 'Light',
          relay_channel: Number(relayChannel),
          gpio_pin: Number(gpioPin),
          rated_wattage: Number(ratedWattage),
        }),
      });
      setShowAddLight(false);
      setNotice(`Light ${deviceId.toUpperCase()} added to Room ${details.room.room_number}.`);
      await loadRoomsAndDetails();
      if (onChanged) await onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to add light.');
    } finally {
      setSubmittingLight(false);
    }
  };

  const handleRemoveLight = async (targetDeviceId: string) => {
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ message: string }>(`/api/devices/${targetDeviceId}`, {
        method: 'DELETE',
      });
      setConfirmDeleteDeviceId(null);
      setNotice(res.message);
      await loadRoomsAndDetails();
      if (onChanged) await onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to remove light.');
    }
  };

  const handleToggleAppliance = async (dev: DeviceItem) => {
    if (details?.operating_mode === 'HARDWARE' && esp32) {
      const nextState = (esp32.status?.relayOn ?? dev.current_status === 'ON') ? 'off' : 'on';
      setNotice(null);
      setErrorMsg(null);
      const updated = await esp32.setRelay(nextState);
      if (updated) {
        setNotice(
          `ESP32 relay manually switched ${updated.relayOn ? 'ON' : 'OFF'} (${updated.powerW.toFixed(2)} W).`
        );
      } else {
        setErrorMsg(esp32.error || 'Failed to update ESP32 relay.');
      }
      return;
    }

    const nextCmd = dev.current_status === 'ON' ? 'OFF' : 'ON';
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/control', {
        method: 'POST',
        body: JSON.stringify({
          device_id: dev.device_id,
          command: nextCmd,
        }),
      });
      setNotice(res.message);
      await loadRoomsAndDetails();
      if (onChanged) await onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send command.');
    }
  };

  const lineData = details
    ? {
        labels: details.energy_chart.map((c) => c.day_label),
        datasets: [
          {
            label: 'Daily Room Energy (kWh)',
            data: details.energy_chart.map((c) => c.kwh),
            borderColor: '#0f172a',
            backgroundColor: 'rgba(15, 23, 42, 0.08)',
            fill: true,
            tension: 0.3,
            pointRadius: 3,
          },
        ],
      }
    : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 font-display">Room Management</h1>
          <p className="text-sm text-slate-600 mt-1">
            Manage all campus rooms, view room energy details, and add or remove rooms and lights.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAddRoom((prev) => !prev)}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{showAddRoom ? 'Close Add Room' : 'Add Room'}</span>
        </button>
      </div>

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-5 py-3 text-xs font-medium flex items-center justify-between gap-4">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-emerald-800 hover:underline whitespace-nowrap"
          >
            Dismiss
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl px-5 py-3 text-xs font-medium flex items-center justify-between gap-4">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-red-700 hover:underline whitespace-nowrap"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Add Room Form */}
      {showAddRoom && (
        <form
          onSubmit={handleCreateRoom}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900">Add New Campus Room</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Create a new classroom or laboratory. Once added, select it below to add lights.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Room Number</label>
              <input
                type="text"
                required
                value={roomNumber}
                onChange={(e) => setRoomNumber(e.target.value)}
                placeholder="102"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Room Name</label>
              <input
                type="text"
                required
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="Electronics Lab"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Building</label>
              <input
                type="text"
                required
                value={building}
                onChange={(e) => setBuilding(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Floor</label>
              <input
                type="text"
                required
                value={floor}
                onChange={(e) => setFloor(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowAddRoom(false)}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingRoom}
              className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg"
            >
              {submittingRoom ? 'Adding...' : 'Save Room'}
            </button>
          </div>
        </form>
      )}

      {/* All Registered Campus Rooms Table */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              All Registered Rooms ({rooms.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select any room below to inspect its power usage and add or remove lights.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="h-24 bg-slate-100 rounded animate-pulse" />
        ) : rooms.length === 0 ? (
          <div className="py-10 text-center space-y-3">
            <Building2 className="w-8 h-8 text-slate-300 mx-auto" />
            <div className="text-sm text-slate-600">No rooms registered yet.</div>
            <button
              type="button"
              onClick={() => setShowAddRoom(true)}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
            >
              Add First Room
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 pr-4">Room</th>
                  <th className="py-2.5 px-4">Building & Floor</th>
                  <th className="py-2.5 px-4 text-right">Lights</th>
                  <th className="py-2.5 px-4 text-right">Active Power</th>
                  <th className="py-2.5 px-4 text-right">Energy</th>
                  <th className="py-2.5 px-4 text-right">Est. Cost</th>
                  <th className="py-2.5 pl-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {rooms.map((room) => {
                  const isSelected = details?.room.id === room.id;
                  const isConfirmingDelete = confirmDeleteRoomId === room.id;
                  return (
                    <tr
                      key={room.id}
                      onClick={() => onSelectRoomId(room.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-slate-900">
                          <span className="font-mono">Room {room.room_number}</span> ·{' '}
                          {room.room_name}
                        </div>
                        <div className="text-xs text-emerald-700 font-medium">
                          {room.status}
                          {isSelected ? ' · Selected' : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {room.building} · {room.floor}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-900">
                        {room.lights_on_count ?? 0}/{room.device_count ?? 0} ON
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-800">
                        {(room.current_power_w ?? 0).toFixed(2)} W
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                        {(room.total_energy_kwh ?? 0).toFixed(3)} kWh
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                        {tariff?.currency_symbol ?? '₹'}
                        {(room.estimated_cost ?? 0).toFixed(2)}
                      </td>
                      <td
                        className="py-3 pl-4 text-right whitespace-nowrap space-x-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectRoomId(room.id)}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                            isSelected
                              ? 'bg-slate-900 text-white'
                              : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                          }`}
                        >
                          {isSelected ? 'Viewing' : 'Manage'}
                        </button>

                        {isConfirmingDelete ? (
                          <span className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleRemoveRoom(room.id)}
                              className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg"
                            >
                              Confirm Remove
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteRoomId(null)}
                              className="px-2 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRoomId(room.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                            aria-label={`Remove Room ${room.room_number}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Selected Room Details & Light Add/Remove Section */}
      {details && (
        <div className="space-y-6 pt-2 border-t border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <div className="text-xs font-medium text-slate-500">
                Selected Room · {details.room.building} · {details.room.floor}
              </div>
              <h2 className="text-xl font-bold text-slate-900 font-display mt-0.5">
                Room {details.room.room_number} — {details.room.room_name}
              </h2>
            </div>

            <button
              type="button"
              onClick={openAddLightForm}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {showAddLight
                  ? 'Cancel Add Light'
                  : `Add Light to Room ${details.room.room_number}`}
              </span>
            </button>
          </div>

          {/* Add Light Form */}
          {showAddLight && (
            <form
              onSubmit={handleAddLight}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
            >
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Add Light to Room {details.room.room_number}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Assign a unique Device ID, relay channel, and ESP32 GPIO pin.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">Device ID</label>
                  <input
                    type="text"
                    required
                    value={deviceId}
                    onChange={(e) => setDeviceId(e.target.value)}
                    placeholder="LIGHT_02"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">Light Name</label>
                  <input
                    type="text"
                    required
                    value={deviceName}
                    onChange={(e) => setDeviceName(e.target.value)}
                    placeholder="Light 2"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">Relay Channel</label>
                  <input
                    type="number"
                    min={1}
                    max={16}
                    required
                    value={relayChannel}
                    onChange={(e) => setRelayChannel(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">ESP32 GPIO</label>
                  <input
                    type="number"
                    min={1}
                    max={39}
                    required
                    value={gpioPin}
                    onChange={(e) => setGpioPin(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">Rated Power (W)</label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    required
                    value={ratedWattage}
                    onChange={(e) => setRatedWattage(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowAddLight(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingLight}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg"
                >
                  {submittingLight ? 'Adding...' : 'Save Light'}
                </button>
              </div>
            </form>
          )}

          {/* Hardware ESP32 Live Telemetry Strip */}
          {details.operating_mode === 'HARDWARE' && (
            <div
              className={`rounded-xl border px-5 py-3.5 text-xs ${
                esp32?.status &&
                (esp32.status.alert || esp32.status.powerW > esp32.status.thresholdW)
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              {esp32?.status ? (
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                  <span>
                    ESP32 ({ESP32_BASE_URL}) · Relay:{' '}
                    <strong>{esp32.status.relayOn ? 'ON' : 'OFF'}</strong> · Power:{' '}
                    <strong>{esp32.status.powerW.toFixed(2)} W</strong> · Threshold:{' '}
                    <strong>{esp32.status.thresholdW.toFixed(2)} W</strong>
                  </span>
                  <span>
                    {esp32.status.alert || esp32.status.powerW > esp32.status.thresholdW
                      ? `Alert (No Auto-Shutoff): ${esp32.status.message || 'Threshold exceeded'}`
                      : esp32.status.message || 'Status: Normal'}
                  </span>
                </div>
              ) : (
                <span>{esp32?.error || `Connecting to ${ESP32_BASE_URL}...`}</span>
              )}
            </div>
          )}

          {/* Selected Room KPI Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
              <div className="text-xs font-medium text-slate-500">Registered Lights</div>
              <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {details.summary.registered_lights}
              </div>
              <div className="text-xs text-slate-500">
                {details.summary.lights_on} currently ON
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
              <div className="text-xs font-medium text-slate-500">Total Room Power</div>
              <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {details.summary.total_power_w.toFixed(2)} W
              </div>
              <div className="text-xs text-slate-500">Live active load</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
              <div className="text-xs font-medium text-slate-500">Total Room Energy</div>
              <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {details.summary.total_energy_kwh.toFixed(3)} kWh
              </div>
              <div className="text-xs text-slate-500">Recorded room total</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
              <div className="text-xs font-medium text-slate-500">Estimated Room Cost</div>
              <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {details.tariff.currency_symbol}
                {details.summary.estimated_cost.toFixed(2)}
              </div>
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                @ {details.tariff.currency_symbol}
                {details.tariff.rate_per_kwh.toFixed(2)} / kWh
              </div>
            </div>
          </div>

          {/* Lights Table for Selected Room */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Lights in Room {details.room.room_number} ({details.devices.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Switch individual lights ON/OFF or remove lights from this room.
              </p>
            </div>

            {details.devices.length === 0 ? (
              <div className="py-8 text-center space-y-3 text-sm text-slate-500">
                <p>No lights are registered in Room {details.room.room_number} yet.</p>
                <button
                  type="button"
                  onClick={openAddLightForm}
                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                >
                  Add Light to Room {details.room.room_number}
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                      <th className="py-2.5 pr-4">Device ID & Name</th>
                      <th className="py-2.5 px-4">Relay Mapping</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4 text-right">Power</th>
                      <th className="py-2.5 px-4 text-right">Energy</th>
                      <th className="py-2.5 px-4">Last Seen</th>
                      <th className="py-2.5 pl-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {details.devices.map((dev) => {
                      const isConfirmingDevice = confirmDeleteDeviceId === dev.device_id;
                      return (
                        <tr key={dev.id} className="hover:bg-slate-50/70">
                          <td className="py-3 pr-4">
                            <div className="font-mono font-semibold text-slate-900 text-xs">
                              {dev.device_id}
                            </div>
                            <div className="text-xs text-slate-500">{dev.device_name}</div>
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-600">
                            Ch {dev.relay_channel} · GPIO {dev.gpio_pin}
                          </td>
                          <td className="py-3 px-4 text-xs">
                            {dev.pending_command ? (
                              <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                                <Clock className="w-3.5 h-3.5" />
                                <span>Pending {dev.pending_command.command}...</span>
                              </span>
                            ) : (
                              <span
                                className={`font-semibold font-mono ${
                                  dev.current_status === 'ON'
                                    ? 'text-emerald-700'
                                    : 'text-slate-600'
                                }`}
                              >
                                {dev.current_status} ({dev.connection_status})
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-900">
                            {(dev.latest_reading?.power_watts ?? 0).toFixed(2)} W
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                            {(dev.total_energy_kwh ?? 0).toFixed(3)} kWh
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-500">
                            {formatDateTime(dev.last_seen)}
                          </td>
                          <td className="py-3 pl-4 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              disabled={Boolean(dev.pending_command)}
                              onClick={() => void handleToggleAppliance(dev)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors disabled:opacity-50 ${
                                dev.current_status === 'ON'
                                  ? 'bg-slate-900 text-white hover:bg-slate-800'
                                  : 'bg-emerald-600 text-white hover:bg-emerald-700'
                              }`}
                            >
                              <Power className="w-3 h-3" />
                              <span>{dev.current_status === 'ON' ? 'Turn OFF' : 'Turn ON'}</span>
                            </button>

                            {isConfirmingDevice ? (
                              <span className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleRemoveLight(dev.device_id)}
                                  className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteDeviceId(null)}
                                  className="px-2 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteDeviceId(dev.device_id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                                aria-label={`Remove ${dev.device_id}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Remove</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Room Daily Energy Chart */}
          {lineData && details.energy_chart.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Room {details.room.room_number} Daily Energy Trend (Last 14 Days)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Aggregated kWh per day from {details.operating_mode.toLowerCase()} sensor records
                </p>
              </div>
              <div className="h-60 w-full">
                <Line
                  data={lineData}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                      x: { grid: { display: false } },
                      y: {
                        beginAtZero: true,
                        ticks: { callback: (v) => `${Number(v).toFixed(2)} kWh` },
                      },
                    },
                  }}
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
