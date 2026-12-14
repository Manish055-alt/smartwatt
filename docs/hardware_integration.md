# SmartWatt — Phase 8: Future ESP32 & PZEM-004T Hardware Integration Guide

## Mandatory Electrical Safety Rules
1. **Start Strictly with Low-Voltage (5V DC) LED Testing**:
   - Never connect 230V AC mains during student breadboard prototyping.
   - Wire a 5V DC LED in series with a `330 Ω` resistor across the relay's `COM` and `NO` dry contacts powered from a safe 5V USB supply.
2. **Verify 3.3V ESP32 GPIO Compatibility**:
   - ESP32 GPIOs output `3.3V` logic and are **not 5V tolerant**.
   - Choose an **opto-isolated 3.3V-compatible relay module** (`JD-VCC` powered from 5V VIN, `IN1` triggered cleanly by `GPIO 26` at 3.3V).
3. **UART Logic Level Shifting for PZEM-004T v3.0**:
   - Use a bidirectional `3.3V <-> 5V` logic level converter between PZEM-004T `TX/RX` and ESP32 `GPIO 16 (RX2)` / `GPIO 17 (TX2)`.
4. **Qualified Electrician Requirement for 230V AC**:
   - Any connection to classroom 230V AC lighting circuits or PZEM-004T AC screw terminals **must** be performed, fused (MCB), and enclosed inside an insulated DIN-rail box by a licensed electrician.

## Switching SmartWatt from Simulation Mode to Hardware Mode
1. Flash `hardware/esp32/smartwatt_esp32.ino` to your ESP32 board using Arduino IDE (install `ArduinoJson` library).
2. Set `WIFI_SSID`, `WIFI_PASSWORD`, and `SERVER_BASE_URL` (your laptop's LAN IP) in the sketch.
3. Open **SmartWatt -> Settings -> System Operating Mode** and switch from **Simulation Mode** to **Hardware Mode**.
4. Verify in **Hardware Status** that `ESP32_NODE_101` transitions to `Online` once the first `/api/hardware/heartbeat` packet arrives.
5. Toggle `LIGHT_01` in **Appliance Control** — SmartWatt queues `PENDING`, ESP32 polls `/api/hardware/commands`, clicks Relay Channel 1 (`GPIO 26`), and posts `CONFIRMED` to `/api/hardware/command-result`!
