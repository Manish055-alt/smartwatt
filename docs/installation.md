# SmartWatt — Step-by-Step Windows 10/11 + VS Code + XAMPP Setup Guide

This beginner-friendly guide walks through **Phase 1 through Phase 7** so you can run SmartWatt on your Windows laptop using Visual Studio Code, Python Flask, and XAMPP MySQL (`phpMyAdmin`), in addition to the live web preview.

---

## Phase 1: Project Setup (Windows 10/11 + VS Code + XAMPP)

### 1. Verify Python Installation
Open **PowerShell** (or VS Code Terminal via `Ctrl + ~`) and run:
```powershell
python --version
pip --version
```
Expected output:
```text
Python 3.11.x (or 3.12.x)
pip 24.x from ...
```
*Common Fix*: If Windows says `'python' is not recognized`, reinstall Python from `python.org` and check the box **"Add python.exe to PATH"** on the very first installer screen.

### 2. Start XAMPP & MySQL
1. Open **XAMPP Control Panel** as Administrator.
2. Click **Start** next to **Apache** and **Start** next to **MySQL**.
3. Wait until both module labels highlight light green (`Port 80/443` for Apache, `Port 3306` for MySQL).
4. Click **Admin** next to MySQL — your browser opens `http://localhost/phpmyadmin`.

### 3. Open SmartWatt Folder & Set Up Virtual Environment
1. Open **Visual Studio Code** -> `File` -> `Open Folder...` -> select the `smartwatt` folder.
2. Open the integrated terminal (`Terminal` -> `New Terminal`) and run:
```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r backend/requirements.txt
```
*Common Fix*: If PowerShell blocks `Activate.ps1`, run:
```powershell
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
```

---

## Phase 2: Database Creation in phpMyAdmin

1. Open `http://localhost/phpmyadmin`.
2. Click the **Import** tab along the top bar.
3. Click **Choose File**, select `database/schema.sql`, and click **Import** at the bottom.
   - Expected output: Green banner confirming 9 tables (`users`, `rooms`, `devices`, `energy_readings`, `appliance_controls`, `anomaly_logs`, `alerts`, `hardware_status`, `energy_tariffs`) created inside `smartwatt_db`.
4. Click **Import** again, choose `database/sample_data.sql`, and click **Import**.
   - Expected output: **Room 101 (Computer Lab, Block A, Ground Floor)** and **LIGHT_01 (Relay Channel 1, OFF, Simulation)** are now registered.

---

## Phase 3–7: Running Backend, Simulation & Testing

Start the Python Flask backend from the `backend` folder:
```powershell
python backend/app.py
```
Default Admin Login Credentials:
- **Username**: `admin`
- **Password**: `smartwatt123`
