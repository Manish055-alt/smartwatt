from datetime import datetime
from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()


class User(db.Model):
    __tablename__ = "users"
    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(64), unique=True, nullable=False)
    password_hash = db.Column(db.String(255), nullable=False)
    full_name = db.Column(db.String(120), nullable=False)
    email = db.Column(db.String(150), unique=True, nullable=False)
    role = db.Column(db.String(20), nullable=False, default="admin")
    last_login = db.Column(db.DateTime, nullable=True)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class Room(db.Model):
    __tablename__ = "rooms"
    id = db.Column(db.Integer, primary_key=True)
    room_number = db.Column(db.String(32), unique=True, nullable=False)
    room_name = db.Column(db.String(120), nullable=False)
    building = db.Column(db.String(80), nullable=False)
    floor = db.Column(db.String(60), nullable=False)
    status = db.Column(db.String(20), nullable=False, default="Active")
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    devices = db.relationship("Device", backref="room", lazy=True)


class Device(db.Model):
    __tablename__ = "devices"
    id = db.Column(db.Integer, primary_key=True)
    device_id = db.Column(db.String(64), unique=True, nullable=False)
    device_name = db.Column(db.String(120), nullable=False)
    device_type = db.Column(db.String(60), nullable=False, default="Light")
    room_id = db.Column(db.Integer, db.ForeignKey("rooms.id"), nullable=False)
    relay_channel = db.Column(db.Integer, nullable=False)
    gpio_pin = db.Column(db.Integer, nullable=False, default=26)
    rated_wattage = db.Column(db.Float, nullable=False, default=36.0)
    current_status = db.Column(db.String(10), nullable=False, default="OFF")
    connection_status = db.Column(db.String(20), nullable=False, default="Simulation")
    is_active = db.Column(db.Boolean, nullable=False, default=True)
    last_seen = db.Column(db.DateTime, nullable=True)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class EnergyReading(db.Model):
    __tablename__ = "energy_readings"
    id = db.Column(db.Integer, primary_key=True)
    device_id = db.Column(db.String(64), db.ForeignKey("devices.device_id"), nullable=False)
    room_id = db.Column(db.Integer, db.ForeignKey("rooms.id"), nullable=False)
    voltage = db.Column(db.Float, nullable=False)
    current_amp = db.Column(db.Float, nullable=False)
    power_watts = db.Column(db.Float, nullable=False)
    energy_kwh = db.Column(db.Float, nullable=False)
    power_factor = db.Column(db.Float, nullable=False, default=0.96)
    frequency_hz = db.Column(db.Float, nullable=False, default=50.0)
    reading_source = db.Column(db.String(20), nullable=False, default="SIMULATION")
    recorded_at = db.Column(db.DateTime, default=datetime.utcnow)


class ApplianceControl(db.Model):
    __tablename__ = "appliance_controls"
    id = db.Column(db.Integer, primary_key=True)
    device_id = db.Column(db.String(64), db.ForeignKey("devices.device_id"), nullable=False)
    room_id = db.Column(db.Integer, db.ForeignKey("rooms.id"), nullable=False)
    command = db.Column(db.String(10), nullable=False)
    requested_by = db.Column(db.String(64), nullable=False, default="admin")
    execution_mode = db.Column(db.String(20), nullable=False, default="SIMULATION")
    command_status = db.Column(db.String(20), nullable=False, default="PENDING")
    requested_at = db.Column(db.DateTime, default=datetime.utcnow)
    executed_at = db.Column(db.DateTime, nullable=True)
    response_ms = db.Column(db.Integer, nullable=True)
    failure_reason = db.Column(db.String(255), nullable=True)


class AnomalyLog(db.Model):
    __tablename__ = "anomaly_logs"
    id = db.Column(db.Integer, primary_key=True)
    anomaly_type = db.Column(db.String(64), nullable=False)
    room_id = db.Column(db.Integer, db.ForeignKey("rooms.id"), nullable=False)
    device_id = db.Column(db.String(64), db.ForeignKey("devices.device_id"), nullable=False)
    severity = db.Column(db.String(20), nullable=False, default="Medium")
    measured_power_w = db.Column(db.Float, nullable=False, default=0.0)
    expected_range_w = db.Column(db.String(64), nullable=False)
    reading_source = db.Column(db.String(20), nullable=False, default="SIMULATION")
    description = db.Column(db.Text, nullable=False)
    status = db.Column(db.String(20), nullable=False, default="Active")
    detected_at = db.Column(db.DateTime, default=datetime.utcnow)


class Alert(db.Model):
    __tablename__ = "alerts"
    id = db.Column(db.Integer, primary_key=True)
    anomaly_id = db.Column(db.Integer, db.ForeignKey("anomaly_logs.id"), nullable=True)
    room_id = db.Column(db.Integer, db.ForeignKey("rooms.id"), nullable=False)
    device_id = db.Column(db.String(64), nullable=False)
    title = db.Column(db.String(160), nullable=False)
    message = db.Column(db.Text, nullable=False)
    severity = db.Column(db.String(20), nullable=False, default="Medium")
    reading_source = db.Column(db.String(20), nullable=False, default="SIMULATION")
    is_read = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class HardwareStatus(db.Model):
    __tablename__ = "hardware_status"
    id = db.Column(db.Integer, primary_key=True)
    controller_id = db.Column(db.String(64), unique=True, nullable=False)
    room_id = db.Column(db.Integer, db.ForeignKey("rooms.id"), nullable=False)
    operating_mode = db.Column(db.String(20), nullable=False, default="SIMULATION")
    esp32_online = db.Column(db.Boolean, nullable=False, default=False)
    ip_address = db.Column(db.String(45), nullable=True)
    mac_address = db.Column(db.String(32), nullable=True)
    firmware_version = db.Column(db.String(32), nullable=False, default="v1.0.0-esp32")
    wifi_rssi = db.Column(db.Integer, nullable=True)
    pzem_sensor_status = db.Column(db.String(80), nullable=False, default="Virtual PZEM-004T Simulator")
    relay_module_status = db.Column(db.String(80), nullable=False, default="Relay Ch 1 Ready")
    last_heartbeat = db.Column(db.DateTime, nullable=True)
    device_api_key = db.Column(db.String(128), nullable=False)


class EnergyTariff(db.Model):
    __tablename__ = "energy_tariffs"
    id = db.Column(db.Integer, primary_key=True)
    tariff_name = db.Column(db.String(120), nullable=False)
    rate_per_kwh = db.Column(db.Float, nullable=False, default=8.50)
    currency_symbol = db.Column(db.String(8), nullable=False, default="₹")
    fixed_monthly_charge = db.Column(db.Float, nullable=False, default=0.0)
    effective_from = db.Column(db.Date, nullable=False)
    is_active = db.Column(db.Boolean, nullable=False, default=True)
