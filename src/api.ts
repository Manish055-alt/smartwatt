const SESSION_STORAGE_KEY = 'smartwatt_auth_token';
const DEFAULT_INITIAL_TOKEN = 'sw_initial_admin_session';

export function getAuthToken(): string | null {
  const saved = localStorage.getItem(SESSION_STORAGE_KEY);
  if (saved === 'LOGGED_OUT') {
    return null;
  }
  return saved || DEFAULT_INITIAL_TOKEN;
}

export function setAuthToken(token: string): void {
  localStorage.setItem(SESSION_STORAGE_KEY, token);
}

export function clearAuthToken(): void {
  localStorage.setItem(SESSION_STORAGE_KEY, 'LOGGED_OUT');
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(endpoint, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) errMsg = data.error;
    } catch {
      // ignore json parse failure
    }
    throw new ApiError(errMsg, res.status);
  }

  return (await res.json()) as T;
}

export function getCsvDownloadUrl(period: string, source: string): string {
  const token = getAuthToken() || '';
  const params = new URLSearchParams({
    period,
    source,
    token,
  });
  return `/api/reports/export.csv?${params.toString()}`;
}

export const ESP32_BASE_URL = '/api';

export interface Esp32Status {
  relayOn: boolean;
  voltageV?: number;
  currentA?: number;
  powerW: number;
  thresholdW: number;
  alert: boolean;
  message: string;
  updatedAt?: string | null;
}

export async function fetchEsp32Status(): Promise<Esp32Status> {
  const res = await fetch(`${ESP32_BASE_URL}/telemetry`, {
    method: 'GET',
  });
  if (!res.ok) {
    throw new Error(`ESP32 telemetry request failed (${res.status})`);
  }
  return (await res.json()) as Esp32Status;
}

export async function setEsp32Relay(state: 'on' | 'off'): Promise<Esp32Status> {
  const res = await fetch(`${ESP32_BASE_URL}/relay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ state }),
  });
  if (!res.ok) {
    throw new Error(`ESP32 relay request failed (${res.status})`);
  }
  const text = await res.text();
  if (!text) {
    return await fetchEsp32Status();
  }
  try {
    return JSON.parse(text) as Esp32Status;
  } catch {
    return await fetchEsp32Status();
  }
}

