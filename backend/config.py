import os
from dotenv import load_dotenv

load_dotenv()


class Config:
    SECRET_KEY = os.getenv("SESSION_SECRET", "smartwatt-campus-dev-secret")
    SQLALCHEMY_DATABASE_URI = os.getenv(
        "MYSQL_DATABASE_URI",
        "mysql+pymysql://root:@localhost:3306/smartwatt_db"
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    DEVICE_API_KEY = os.getenv("ESP32_DEVICE_API_KEY", "sw_esp32_room101_key_2026")
