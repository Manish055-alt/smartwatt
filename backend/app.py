import hashlib
from datetime import datetime
from flask import Flask, jsonify, request
from flask_cors import CORS
from config import Config
from models.schema import (
    Alert,
    AnomalyLog,
    ApplianceControl,
    Device,
    EnergyReading,
    EnergyTariff,
    HardwareStatus,
    Room,
    User,
    db,
)
from simulation.simulator import SimulationWorker

app = Flask(__name__)
app.config.from_object(Config)
CORS(app)
db.init_app(app)

simulator = SimulationWorker(app)


@app.post("/api/login")
def login():
    data = request.get_json(silent=True) or {}
    username = (data.get("username") or "").strip()
    password = data.get("password") or ""
    hashed = hashlib.sha256(password.encode("utf-8")).hexdigest()

    user = User.query.filter_by(username=username).first()
    if not user or user.password_hash != hashed:
        return jsonify({"error": "Invalid username or password."}), 401

    user.last_login = datetime.utcnow()
    db.session.commit()
    return jsonify({
        "token": "flask-local-admin-session",
        "user": {
            "id": user.id,
            "username": user.username,
            "full_name": user.full_name,
            "email": user.email,
            "role": user.role,
        },
    })


@app.get("/api/rooms")
def list_rooms():
    rooms = Room.query.all()
    result = []
    for r in rooms:
        active_devices = [d for d in r.devices if d.is_active]
        result.append({
            "id": r.id,
            "room_number": r.room_number,
            "room_name": r.room_name,
            "building": r.building,
            "floor": r.floor,
            "status": r.status,
            "device_count": len(active_devices),
        })
    return jsonify({"rooms": result})


@app.post("/api/control")
def queue_control():
    data = request.get_json(silent=True) or {}
    device_id = data.get("device_id")
    command = data.get("command")
    if command not in ("ON", "OFF"):
        return jsonify({"error": "Command must be ON or OFF."}), 400

    device = Device.query.filter_by(device_id=device_id, is_active=True).first()
    if not device:
        return jsonify({"error": "Device not found."}), 404

    hw = HardwareStatus.query.first()
    mode = hw.operating_mode if hw else "SIMULATION"

    ctrl = ApplianceControl(
        device_id=device.device_id,
        room_id=device.room_id,
        command=command,
        requested_by="admin",
        execution_mode=mode,
        command_status="PENDING",
    )
    db.session.add(ctrl)
    db.session.commit()
    return jsonify({"id": ctrl.id, "command_status": ctrl.command_status})


@app.post("/api/simulation/start")
def start_sim():
    simulator.start()
    return jsonify({"running": True})


@app.post("/api/simulation/stop")
def stop_sim():
    simulator.stop()
    return jsonify({"running": False})


if __name__ == "__main__":
    with app.app_context():
        db.create_all()
    simulator.start()
    app.run(host="0.0.0.0", port=5000, debug=True)
