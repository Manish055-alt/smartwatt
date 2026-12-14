# SmartWatt — REST API Documentation

All endpoints exchange `application/json`. Protected admin endpoints accept `Authorization: Bearer <token>`, while ESP32 hardware routes validate `X-Device-Key: <device_api_key>`.

## Authentication
- `POST /api/login` — Authenticate admin (`{ username, password }`) and return session token + profile.
- `POST /api/logout` — Invalidate active admin session.
- `GET /api/profile` — Return authenticated admin profile.
- `PATCH /api/profile` — Update display name, email, or password.

## Rooms & Dynamic Devices
- `GET /api/rooms` — List registered rooms with derived `device_count` and live room power (`W`).
- `POST /api/rooms` — Register an additional room (future multi-room expansion).
- `GET /api/rooms/:room_id` — Detailed room summary, total kWh, estimated cost, and registered devices.
- `GET /api/rooms/:room_id/devices` — List active devices mapped to a room.
- `GET /api/devices` — List all registered campus appliances.
- `GET /api/devices/:device_id` — Single device status & telemetry metadata.
- `POST /api/rooms/:room_id/devices` — Register a new appliance/light with unique `device_id` and `relay_channel`.
- `PATCH /api/devices/:device_id` — Safely deactivate/reactivate an appliance.

## Asynchronous Appliance Control
- `POST /api/control` — Enqueue `ON` or `OFF` command (`command_status = 'PENDING'`). Device status only changes once confirmed by Simulator or ESP32.
- `POST /api/rooms/:room_id/control` — Group `ON` or `OFF` command across all active lights in a room.
- `GET /api/control/history` — Paginated/filterable command execution history with response latency (`ms`).
- `GET /api/control/status` — Aggregate counts of `Pending`, `Confirmed`, and `Failed` commands.

## Energy Monitoring, Analytics & Reports
- `POST /api/readings` — Record an energy sample and evaluate threshold anomalies.
- `GET /api/readings/latest` — Latest voltage, current, power, energy, PF, and frequency per device.
- `GET /api/readings/history` — Historical readings filtered by `source` (`SIMULATION` or `HARDWARE`) and `room_id`.
- `GET /api/rooms/:room_id/analytics?period=hourly|daily|weekly|monthly` — Aggregated Chart.js series & cost comparisons.
- `GET /api/reports/summary?period=daily|weekly|monthly` — Structured SQL report ledger.
- `GET /api/reports/export.csv?period=daily|weekly|monthly` — Downloadable CSV report.

## Anomaly Detection & Alerts
- `GET /api/anomalies` — Active and historical anomaly logs (`status=Active|Resolved|all`).
- `PATCH /api/anomalies/:id/resolve` — Mark an investigated anomaly as `Resolved`.
- `POST /api/anomalies/inject` — Trigger a controlled simulated electrical anomaly (`HIGH_POWER`, `PHANTOM_LOAD_WHEN_OFF`, `UNEXPECTED_CONSUMPTION`, `RAPID_POWER_FLUCTUATION`, `IRREGULAR_SENSOR_READING`) for demonstration testing.
- `GET /api/alerts` — Operator alert notifications.
- `PATCH /api/alerts/:alert_id/read` — Mark alert as read.

## Simulation & ESP32 Hardware Integration
- `POST /api/simulation/start` / `POST /api/simulation/stop` / `GET /api/simulation/status`
- `POST /api/hardware/heartbeat` — ESP32 periodic online ping (`X-Device-Key`).
- `GET /api/hardware/commands` — ESP32 polls `PENDING` commands in `HARDWARE` mode.
- `POST /api/hardware/command-result` — ESP32 confirms (`CONFIRMED` / `FAILED`) relay actuation.
- `POST /api/hardware/readings` — ESP32 posts real PZEM-004T measurements (`reading_source = 'HARDWARE'`).
- `GET /api/hardware/status` — Node connectivity, RSSI, sensor status, and failed command count.
