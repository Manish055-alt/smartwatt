import random
import threading
import time
from datetime import datetime
from models.schema import (
    Alert,
    AnomalyLog,
    ApplianceControl,
    Device,
    EnergyReading,
    HardwareStatus,
    db,
)
from anomaly_detection.detector import ThresholdAnomalyDetector


class SimulationWorker:
    """
    Background Python simulation service for SmartWatt Version 1 (Room 101 / LIGHT_01).
    Executes pending commands, calculates realistic V/I/P/kWh readings,
    persists to MySQL, and runs threshold anomaly checks.
    """

    def __init__(self, app):
        self.app = app
        self.running = False
        self.interval_seconds = 5
        self._thread = None
        self.detector = ThresholdAnomalyDetector()

    def start(self):
        if self.running:
            return
        self.running = True
        self._thread = threading.Thread(target=self._loop, daemon=True)
        self._thread.start()

    def stop(self):
        self.running = False

    def _loop(self):
        while self.running:
            with self.app.app_context():
                hw = HardwareStatus.query.first()
                if hw and hw.operating_mode == "SIMULATION":
                    self._process_pending_commands()
                    self._generate_readings()
                    hw.last_heartbeat = datetime.utcnow()
                    db.session.commit()
            time.sleep(self.interval_seconds)

    def _process_pending_commands(self):
        pending = ApplianceControl.query.filter_by(
            command_status="PENDING", execution_mode="SIMULATION"
        ).all()
        for cmd in pending:
            device = Device.query.filter_by(device_id=cmd.device_id).first()
            if device:
                device.current_status = cmd.command
                device.last_seen = datetime.utcnow()
                cmd.command_status = "CONFIRMED"
                cmd.executed_at = datetime.utcnow()
                cmd.response_ms = random.randint(420, 780)

    def _generate_readings(self):
        devices = Device.query.filter_by(is_active=True).all()
        for dev in devices:
            prev = (
                EnergyReading.query.filter_by(
                    device_id=dev.device_id, reading_source="SIMULATION"
                )
                .order_by(EnergyReading.recorded_at.desc())
                .first()
            )
            voltage = round(230.0 + random.uniform(-1.8, 1.8), 2)
            pf = 0.96
            if dev.current_status == "ON":
                power_w = round(dev.rated_wattage + random.uniform(-0.9, 1.1), 2)
                current_a = round(power_w / (voltage * pf), 4)
            else:
                power_w = 0.0
                current_a = 0.0

            interval_kwh = round((power_w * (self.interval_seconds / 3600.0)) / 1000.0, 6)

            reading = EnergyReading(
                device_id=dev.device_id,
                room_id=dev.room_id,
                voltage=voltage,
                current_amp=current_a,
                power_watts=power_w,
                energy_kwh=interval_kwh,
                power_factor=pf,
                frequency_hz=round(50.0 + random.uniform(-0.04, 0.04), 2),
                reading_source="SIMULATION",
            )
            db.session.add(reading)

            findings = self.detector.evaluate(
                device_status=dev.current_status,
                rated_wattage=dev.rated_wattage,
                voltage=voltage,
                power_watts=power_w,
                previous_power_watts=prev.power_watts if prev else None,
                recorded_hour=datetime.utcnow().hour,
            )
            for item in findings:
                anomaly = AnomalyLog(
                    anomaly_type=item["anomaly_type"],
                    room_id=dev.room_id,
                    device_id=dev.device_id,
                    severity=item["severity"],
                    measured_power_w=power_w,
                    expected_range_w=item["expected_range_w"],
                    reading_source="SIMULATION",
                    description=item["description"],
                )
                db.session.add(anomaly)
                db.session.flush()
                alert = Alert(
                    anomaly_id=anomaly.id,
                    room_id=dev.room_id,
                    device_id=dev.device_id,
                    title=f"{item['anomaly_type'].replace('_', ' ').title()} ({dev.device_id})",
                    message=item["description"],
                    severity=item["severity"],
                    reading_source="SIMULATION",
                )
                db.session.add(alert)
