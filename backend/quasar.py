import os
import httpx

X_TOKEN = os.getenv("YANDEX_X_TOKEN", "")
BASE = "https://iot.quasar.yandex.ru/m"
DEVICE_ID = os.getenv("STATION_DEVICE_ID", "")

HEADERS = {
    "Authorization": f"Bearer {X_TOKEN}",
    "Content-Type": "application/json",
}

async def _ensure_device_id():
    global DEVICE_ID
    if DEVICE_ID:
        return DEVICE_ID
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.get(f"{BASE}/v3/user/devices", headers=HEADERS)
        r.raise_for_status()
        data = r.json()
        # Ищем первую колонку
        for household in data.get("households", []):
            for device in household.get("devices", []):
                if device.get("type") == "station":
                    DEVICE_ID = device["id"]
                    return DEVICE_ID
        raise RuntimeError("Колонка не найдена в списке устройств")

async def send_tts(text: str) -> bool:
    """Отправляет TTS на колонку через phrase_action."""
    device_id = await _ensure_device_id()
    payload = {
        "name": f"wally_tts_{abs(hash(text))}",
        "icon": "home",
        "triggers": [{"type": "scenario.trigger.voice", "value": f"wally_tts_{abs(hash(text))}"}],
        "steps": [{
            "type": "scenarios.steps.actions",
            "parameters": {
                "requested_speaker_capabilities": [],
                "launch_devices": [{
                    "id": device_id,
                    "capabilities": [{
                        "type": "devices.capabilities.quasar.server_action",
                        "state": {
                            "instance": "phrase_action",
                            "value": text
                        }
                    }]
                }]
            }
        }]
    }

    async with httpx.AsyncClient(timeout=20) as client:
        r = await client.post(f"{BASE}/user/scenarios", json=payload, headers=HEADERS)
        r.raise_for_status()
        resp = r.json()
        if resp.get("status") != "ok":
            raise RuntimeError(f"Scenario create failed: {resp}")
        sid = resp["scenario_id"]

        r2 = await client.post(f"{BASE}/user/scenarios/{sid}/actions", headers=HEADERS)
        r2.raise_for_status()
        return True
