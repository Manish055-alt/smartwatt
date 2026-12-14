# SmartWatt — AIoT-Based Smart Campus Energy Monitoring, Anomaly Detection & Remote Control System

SmartWatt is a modular smart campus energy monitoring, threshold anomaly detection, electricity analytics, and remote appliance control platform.

## Version 1 Scope & Expansion Readiness
- **Initial Classroom**: Room `101` — *Computer Lab*, Block A, Ground Floor.
- **Initial Registered Appliance**: `LIGHT_01` — *Light 1* (Relay Channel 1, GPIO 26, Rated 36 W).
- **Dynamic Architecture**: Normalized 1-to-many relational schema (`rooms` -> `devices` -> `energy_readings` / `appliance_controls` / `anomaly_logs`) supports adding lights or rooms dynamically without rewriting backend or frontend logic.
- **Strict Source Separation**: Clearly distinguishes `SIMULATION` data (`Simulation Mode — Not Real Hardware Data`) from physical `HARDWARE` ESP32/PZEM-004T telemetry (`Hardware Mode — Real Device Data`).
- **Confirmed Command Execution**: Relay commands enter `PENDING` state and only show `CONFIRMED` after acknowledgement from the background simulator or physical ESP32 node.

## Repository Structure
- `src/` & `server.ts` — Full-stack live web application (Express REST API + SQLite `smartwatt.db` persistence + Chart.js interactive dashboard).
- `backend/` — Modular Python Flask + SQLAlchemy implementation for local Windows + XAMPP MySQL deployment.
- `database/schema.sql` & `database/sample_data.sql` — Complete MySQL 8 / MariaDB scripts ready for phpMyAdmin import.
- `hardware/esp32/smartwatt_esp32.ino` — ESP32 Wi-Fi HTTP REST firmware with heartbeat, command polling, and safety documentation.
- `docs/` — Beginner-friendly Windows installation, REST API, and hardware integration guides.
