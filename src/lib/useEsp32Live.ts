import { useCallback, useEffect, useState } from 'react';
import { fetchEsp32Status, setEsp32Relay, type Esp32Status } from '../api';

export interface Esp32LiveSample {
  recordedAt: string;
  powerW: number;
  thresholdW: number;
  relayOn: boolean;
  alert: boolean;
}

export interface Esp32LiveState {
  status: Esp32Status | null;
  samples: Esp32LiveSample[];
  error: string | null;
  loading: boolean;
  relayPending: boolean;
  lastUpdatedAt: string | null;
  refresh: () => Promise<void>;
  setRelay: (state: 'on' | 'off') => Promise<Esp32Status | null>;
}

export function useEsp32Live(enabled: boolean): Esp32LiveState {
  const [status, setStatus] = useState<Esp32Status | null>(null);
  const [samples, setSamples] = useState<Esp32LiveSample[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(enabled);
  const [relayPending, setRelayPending] = useState<boolean>(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      const next = await fetchEsp32Status();
      const nowIso = new Date().toISOString();
      setStatus(next);
      setError(null);
      setLastUpdatedAt(nowIso);
      setSamples((prev) => [
        ...prev.slice(-29),
        {
          recordedAt: nowIso,
          powerW: next.powerW,
          thresholdW: next.thresholdW,
          relayOn: next.relayOn,
          alert: next.alert,
        },
      ]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to reach SmartWatt telemetry endpoint (/api/telemetry)'
      );
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      setStatus(null);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    void refresh();
    const timer = setInterval(() => {
      void refresh();
    }, 2000);
    return () => clearInterval(timer);
  }, [enabled, refresh]);

  const setRelay = useCallback(
    async (nextState: 'on' | 'off'): Promise<Esp32Status | null> => {
      setRelayPending(true);
      try {
        const updated = await setEsp32Relay(nextState);
        const nowIso = new Date().toISOString();
        setStatus(updated);
        setError(null);
        setLastUpdatedAt(nowIso);
        setSamples((prev) => [
          ...prev.slice(-29),
          {
            recordedAt: nowIso,
            powerW: updated.powerW,
            thresholdW: updated.thresholdW,
            relayOn: updated.relayOn,
            alert: updated.alert,
          },
        ]);
        return updated;
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to send relay command to ESP32'
        );
        return null;
      } finally {
        setRelayPending(false);
      }
    },
    []
  );

  return {
    status,
    samples,
    error,
    loading,
    relayPending,
    lastUpdatedAt,
    refresh,
    setRelay,
  };
}
