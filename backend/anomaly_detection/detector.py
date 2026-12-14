from datetime import datetime
from typing import Dict, List, Optional


class ThresholdAnomalyDetector:
    """
    Rule-based threshold anomaly detector for SmartWatt Version 1.
    Designed with a clean .evaluate() contract so an IsolationForest
    scikit-learn model can be plugged in later without changing API routes.
    Note: Anomalies report objective electrical deviations and never
    accuse electricity theft without physical inspection evidence.
    """

    def evaluate(
        self,
        device_status: str,
        rated_wattage: float,
        voltage: float,
        power_watts: float,
        previous_power_watts: Optional[float],
        recorded_hour: int,
    ) -> List[Dict[str, str]]:
        findings: List[Dict[str, str]] = []

        # 1. Missing or irregular sensor reading (voltage out of bounds)
        if voltage < 195.0 or voltage > 253.0 or power_watts < 0:
            findings.append({
                "anomaly_type": "IRREGULAR_SENSOR_READING",
                "severity": "High",
                "expected_range_w": "195 V - 253 V AC",
                "description": (
                    f"Irregular supply voltage ({voltage:.1f} V) or invalid meter frame detected. "
                    "Verify PZEM-004T sensing leads and classroom breaker supply."
                ),
            })

        # 2. Energy consumption when the light is OFF (phantom load / welded relay)
        if device_status == "OFF" and power_watts > 1.5:
            findings.append({
                "anomaly_type": "PHANTOM_LOAD_WHEN_OFF",
                "severity": "High",
                "expected_range_w": "0.0 - 0.5 W",
                "description": (
                    f"Active draw of {power_watts:.1f} W measured while appliance is switched OFF. "
                    "Inspect relay channel contacts for welding or circuit leakage."
                ),
            })

        # 3. Unusually high power consumption (> 135% of rated luminaire wattage)
        max_expected = rated_wattage * 1.35
        if device_status == "ON" and power_watts > max_expected:
            findings.append({
                "anomaly_type": "HIGH_POWER",
                "severity": "High",
                "expected_range_w": f"30.0 - {max_expected:.1f} W",
                "description": (
                    f"Measured load ({power_watts:.1f} W) exceeds rated {rated_wattage:.0f} W luminaire "
                    "ceiling by over 35%. Check LED driver ballast or unauthorized branch load."
                ),
            })

        # 4. Unexpected off-hours energy consumption (22:00 - 05:00)
        if (recorded_hour >= 22 or recorded_hour < 5) and power_watts > 5.0:
            findings.append({
                "anomaly_type": "UNEXPECTED_CONSUMPTION",
                "severity": "Medium",
                "expected_range_w": "0.0 W (After-Hours Schedule)",
                "description": (
                    f"After-hours load ({power_watts:.1f} W) active outside scheduled academic hours "
                    "(22:00 - 05:00). Classroom lighting may have been left energized."
                ),
            })

        # 5. Abnormal rapid changes in power readings while steady ON
        if (
            device_status == "ON"
            and previous_power_watts is not None
            and previous_power_watts > 5.0
            and abs(power_watts - previous_power_watts) > 20.0
        ):
            findings.append({
                "anomaly_type": "RAPID_POWER_FLUCTUATION",
                "severity": "Medium",
                "expected_range_w": f"{rated_wattage - 4:.1f} - {rated_wattage + 4:.1f} W",
                "description": (
                    f"Abrupt load step of {abs(power_watts - previous_power_watts):.1f} W between consecutive "
                    "samples without a switching command. Inspect neutral terminal tightness."
                ),
            })

        return findings
