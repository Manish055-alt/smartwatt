/*
 * ============================================================================
 * SmartWatt - ESP32 Node Firmware (Room 101 - Block A)
 * Controller ID: ESP32_NODE_101 | Initial Device: LIGHT_01 (Relay Ch 1 / GPIO 26)
 * ============================================================================
 * ELECTRICAL SAFETY NOTICE (READ BEFORE WIRING):
 * 1. BEGIN WITH LOW-VOLTAGE 5V / 12V LED TESTING ONLY!
 *    Connect a 5V LED + 330-ohm resistor across the Relay NO (Normally Open)
 *    dry contact powered by a low-voltage DC supply to verify end-to-end
 *    command polling, relay switching, and acknowledgement safely.
 * 2. VERIFY 3.3V GPIO COMPATIBILITY:
 *    ESP32 logic pins operate strictly at 3.3V. Use a 3.3V-trigger compatible
 *    opto-isolated relay module (powered via JD-VCC 5V, signal IN1 at 3.3V).
 * 3. LEVEL SHIFTING FOR PZEM-004T v3.0:
 *    PZEM-004T UART TX outputs 5V TTL logic unless modified or level-shifted.
 *    Always use a bidirectional 3.3V <-> 5V logic level shifter on RX2/TX2
 *    before connecting to ESP32 GPIO 16 / GPIO 17.
 * 4. 230V AC MAINS WARNING:
 *    Do NOT attempt 230V AC mains wiring yourself as a student beginner.
 *    Any connection to 230V AC lighting circuits or PZEM-004T CT/mains terminals
 *    MUST be installed, fused, and enclosed by a licensed, qualified electrician.
 * ============================================================================
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>

// -------------------- USER CONFIGURATION --------------------
const char* WIFI_SSID       = "YOUR_CAMPUS_OR_LAB_WIFI";
const char* WIFI_PASSWORD   = "YOUR_WIFI_PASSWORD";

// Replace with your computer's local IPv4 address running SmartWatt Backend
const char* SERVER_BASE_URL = "http://192.168.1.50:3000";
const char* DEVICE_API_KEY  = "sw_esp32_room101_key_2026";
const char* CONTROLLER_ID   = "ESP32_NODE_101";
const int   ROOM_ID         = 1;

// Dynamic Relay Mapping Structure (Supports future expansion to multi-channel)
struct RelayChannel {
  const char* deviceId;
  int channelNumber;
  int gpioPin;
  bool activeLow;
  bool isOn;
};

RelayChannel channels[] = {
  { "LIGHT_01", 1, 26, true, false }
  // Future expansion example:
  // { "LIGHT_02", 2, 27, true, false },
};
const int NUM_CHANNELS = sizeof(channels) / sizeof(channels[0]);

// Timing intervals (non-blocking millis)
unsigned long lastCommandPollMs = 0;
unsigned long lastHeartbeatMs   = 0;
unsigned long lastReadingPostMs = 0;

const unsigned long COMMAND_POLL_INTERVAL_MS = 1500;
const unsigned long HEARTBEAT_INTERVAL_MS    = 10000;
const unsigned long READING_INTERVAL_MS      = 5000;

void applyRelayState(int idx, bool turnOn) {
  channels[idx].isOn = turnOn;
  if (channels[idx].activeLow) {
    digitalWrite(channels[idx].gpioPin, turnOn ? LOW : HIGH);
  } else {
    digitalWrite(channels[idx].gpioPin, turnOn ? HIGH : LOW);
  }
}

void sendHeartbeat() {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  String url = String(SERVER_BASE_URL) + "/api/hardware/heartbeat";
  http.begin(url);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", DEVICE_API_KEY);

  StaticJsonDocument<256> doc;
  doc["controller_id"] = CONTROLLER_ID;
  doc["room_id"]       = ROOM_ID;
  doc["ip_address"]    = WiFi.localIP().toString();
  doc["mac_address"]   = WiFi.macAddress();
  doc["wifi_rssi"]     = WiFi.RSSI();
  doc["firmware_version"] = "v1.0.0-esp32";
  doc["pzem_sensor_status"] = "Online (Low-Voltage Test Bench)";

  String payload;
  serializeJson(doc, payload);
  int httpCode = http.POST(payload);
  Serial.printf("[Heartbeat] HTTP %d\n", httpCode);
  http.end();
}

void acknowledgeCommand(long commandId, const char* deviceId, const char* status, const char* reason) {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  String url = String(SERVER_BASE_URL) + "/api/hardware/command-result";
  http.begin(url);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", DEVICE_API_KEY);

  StaticJsonDocument<256> doc;
  doc["command_id"] = commandId;
  doc["device_id"]  = deviceId;
  doc["status"]     = status; // "CONFIRMED" or "FAILED"
  if (reason != nullptr) {
    doc["failure_reason"] = reason;
  }

  String payload;
  serializeJson(doc, payload);
  http.POST(payload);
  http.end();
}

void pollPendingCommands() {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  String url = String(SERVER_BASE_URL) + "/api/hardware/commands?room_id=" + String(ROOM_ID);
  http.begin(url);
  http.addHeader("X-Device-Key", DEVICE_API_KEY);

  int httpCode = http.GET();
  if (httpCode == 200) {
    String body = http.getString();
    StaticJsonDocument<1024> doc;
    DeserializationError err = deserializeJson(doc, body);
    if (!err) {
      JsonArray commands = doc["commands"].as<JsonArray>();
      for (JsonObject cmd : commands) {
        long cmdId = cmd["id"];
        const char* devId = cmd["device_id"];
        const char* action = cmd["command"];

        bool matched = false;
        for (int i = 0; i < NUM_CHANNELS; i++) {
          if (strcmp(channels[i].deviceId, devId) == 0) {
            matched = true;
            bool turnOn = (strcmp(action, "ON") == 0);
            applyRelayState(i, turnOn);
            Serial.printf("[Relay] %s -> %s (GPIO %d)\n", devId, action, channels[i].gpioPin);
            acknowledgeCommand(cmdId, devId, "CONFIRMED", nullptr);
            break;
          }
        }
        if (!matched) {
          acknowledgeCommand(cmdId, devId, "FAILED", "Unknown device_id on ESP32 node");
        }
      }
    }
  }
  http.end();
}

void postSensorReading() {
  if (WiFi.status() != WL_CONNECTED) return;

  // Replace placeholder test-bench values below with PZEM004Tv30 readings
  // once installed with proper 3.3V<->5V UART level shifting.
  for (int i = 0; i < NUM_CHANNELS; i++) {
    float voltage = 230.2;
    float powerW  = channels[i].isOn ? 36.1 : 0.0;
    float pf      = 0.96;
    float currentA = channels[i].isOn ? (powerW / (voltage * pf)) : 0.0;
    float intervalKwh = (powerW * (READING_INTERVAL_MS / 3600000.0)) / 1000.0;

    HTTPClient http;
    String url = String(SERVER_BASE_URL) + "/api/hardware/readings";
    http.begin(url);
    http.addHeader("Content-Type", "application/json");
    http.addHeader("X-Device-Key", DEVICE_API_KEY);

    StaticJsonDocument<384> doc;
    doc["device_id"]    = channels[i].deviceId;
    doc["room_id"]      = ROOM_ID;
    doc["voltage"]      = voltage;
    doc["current_amp"]  = currentA;
    doc["power_watts"]  = powerW;
    doc["energy_kwh"]   = intervalKwh;
    doc["power_factor"] = pf;
    doc["frequency_hz"] = 50.0;

    String payload;
    serializeJson(doc, payload);
    http.POST(payload);
    http.end();
  }
}

void setup() {
  Serial.begin(115200);
  for (int i = 0; i < NUM_CHANNELS; i++) {
    pinMode(channels[i].gpioPin, OUTPUT);
    applyRelayState(i, false); // Safe default OFF on boot
  }

  Serial.printf("Connecting to Wi-Fi: %s\n", WIFI_SSID);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.printf("\nConnected! IP: %s\n", WiFi.localIP().toString().c_str());
  sendHeartbeat();
}

void loop() {
  unsigned long now = millis();

  if (now - lastCommandPollMs >= COMMAND_POLL_INTERVAL_MS) {
    lastCommandPollMs = now;
    pollPendingCommands();
  }

  if (now - lastHeartbeatMs >= HEARTBEAT_INTERVAL_MS) {
    lastHeartbeatMs = now;
    sendHeartbeat();
  }

  if (now - lastReadingPostMs >= READING_INTERVAL_MS) {
    lastReadingPostMs = now;
    postSensorReading();
  }
}
