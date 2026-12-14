export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatAnomalyType(type: string): string {
  switch (type) {
    case 'HIGH_POWER':
      return 'High Power Consumption';
    case 'PHANTOM_LOAD_WHEN_OFF':
      return 'Consumption While Light OFF';
    case 'UNEXPECTED_CONSUMPTION':
      return 'Unexpected After-Hours Load';
    case 'RAPID_POWER_FLUCTUATION':
      return 'Abnormal Power Fluctuation';
    case 'IRREGULAR_SENSOR_READING':
      return 'Irregular Sensor Reading';
    default:
      return type
        .toLowerCase()
        .split('_')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
  }
}
