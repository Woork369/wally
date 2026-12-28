const $ = id => document.getElementById(id);

// ===== ХРАНИЛИЩЕ =====
function getSetup() {
  try { return JSON.parse(localStorage.getItem("wally_setup") || "null"); }
  catch { return null; }
}
function saveSetup(obj) {
  localStorage.setItem("wally_setup", JSON.stringify(obj));
}

// ===== ДИНАМИЧЕСКИЙ API =====
function getApiBase() {
  const s = getSetup();
  if (!s || !s.server_url) return "";
  return s.server_url.replace(/\/+$/, "");
}
function api(path) {
  const base = getApiBase();
  if (!base) throw new Error("Сервер не настроен.");
  return base + path;
}

// ===== ОЗВУЧКА =====
async function speak(text) {
  try {
    await fetch(api("/api/tts"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    return true;
  } catch (e) {
    console.warn("TTS error:", e);
    return false;
  }
}

// ===== ФАЙЛЫ БЭКЕНДА (генерация ZIP) =====
const BACKEND_FILES = {
  "main.py": String.raw`from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import db
import llm
import quasar

app = FastAPI(title="Wally Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def startup():
    await db.init_db()


class SettingUpdate(BaseModel):
    mode: str | None = None
    mood: str | None = None
    character_prompt: str | None = None


class FactCreate(BaseModel):
    text: str


class TextRequest(BaseModel):
    text: str


class TTSRequest(BaseModel):
    text: str


class ConnectRequest(BaseModel):
    x_token: str
    device_id: str
    llm_url: str
    llm_key: str
    model: str
    server: str | None = ""
    ip: str | None = ""


@app.post("/api/connect")
async def connect(req: ConnectRequest):
    await db.set_setting("yandex_x_token", req.x_token)
    await db.set_setting("station_device_id", req.device_id)
    await db.set_setting("llm_url", req.llm_url)
    await db.set_setting("llm_key", req.llm_key)
    await db.set_setting("llm_model", req.model)
    if req.server:
        await db.set_setting("server", req.server)
    if req.ip:
        await db.set_setting("ip", req.ip)

    try:
        await quasar.send_tts("Привет! Это Валли. Связь установлена.")
    except Exception as e:
        raise HTTPException(500, f"TTS не отправился: {e}")

    return {"ok": True}


@app.get("/api/settings")
async def get_settings():
    return {
        "mode": await db.get_setting("mode", "alice"),
        "mood": await db.get_setting("mood", "friendly"),
        "character_prompt": await db.get_setting("character_prompt", ""),
    }


@app.post("/api/settings")
async def update_settings(upd: SettingUpdate):
    if upd.mode is not None:
        await db.set_setting("mode", upd.mode)
    if upd.mood is not None:
        await db.set_setting("mood", upd.mood)
    if upd.character_prompt is not None:
        await db.set_setting("character_prompt", upd.character_prompt)
    return {"ok": True}


@app.get("/api/facts")
async def facts_list():
    return await db.get_facts()


@app.post("/api/facts")
async def facts_add(f: FactCreate):
    if not f.text.strip():
        raise HTTPException(400, "empty text")
    await db.add_fact(f.text.strip())
    return {"ok": True}


@app.delete("/api/facts/{fact_id}")
async def facts_delete(fact_id: int):
    await db.delete_fact(fact_id)
    return {"ok": True}


@app.post("/api/voice")
async def voice(req: TextRequest):
    text = req.text.strip()
    if not text:
        raise HTTPException(400, "empty")

    mode = await db.get_setting("mode", "alice")
    if mode != "wally":
        return {"reply": "", "tts_sent": False, "skipped": "mode=alice"}

    facts = [f["text"] for f in await db.get_facts()]
    mood = await db.get_setting("mood", "friendly")
    extra = await db.get_setting("character_prompt", "")

    reply = await llm.ask_llm(text, facts, mood, extra)

    tts_sent = False
    try:
        await quasar.send_tts(reply)
        tts_sent = True
    except Exception as e:
        print("TTS error:", e)

    return {"reply": reply, "tts_sent": tts_sent}


@app.post("/api/chat")
async def chat(req: TextRequest):
    text = req.text.strip()
    if not text:
        raise HTTPException(400, "empty")
    facts = [f["text"] for f in await db.get_facts()]
    mood = await db.get_setting("mood", "friendly")
    extra = await db.get_setting("character_prompt", "")
    reply = await llm.ask_llm(text, facts, mood, extra)
    return {"reply": reply}


@app.post("/api/tts")
async def tts(req: TTSRequest):
    try:
        await quasar.send_tts(req.text)
        return {"ok": True}
    except Exception as e:
        raise HTTPException(500, str(e))
`,

  "db.py": String.raw`import aiosqlite
import os

DB_PATH = os.getenv("DB_PATH", "/app/data/wally.db")


async def init_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute("""
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT
            )
        """)
        await db.execute("""
            CREATE TABLE IF NOT EXISTS facts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                text TEXT NOT NULL
            )
        """)
        await db.commit()


async def get_setting(key: str, default: str = "") -> str:
    async with aiosqlite.connect(DB_PATH) as db:
        cur = await db.execute("SELECT value FROM settings WHERE key=?", (key,))
        row = await cur.fetchone()
        return row[0] if row else default


async def set_setting(key: str, value: str):
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute(
            "INSERT INTO settings (key,value) VALUES (?,?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (key, value),
        )
        await db.commit()


async def get_facts():
    async with aiosqlite.connect(DB_PATH) as db:
        cur = await db.execute("SELECT id, text FROM facts ORDER BY id")
        rows = await cur.fetchall()
        return [{"id": r[0], "text": r[1]} for r in rows]


async def add_fact(text: str):
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute("INSERT INTO facts (text) VALUES (?)", (text,))
        await db.commit()


async def delete_fact(fact_id: int):
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute("DELETE FROM facts WHERE id=?", (fact_id,))
        await db.commit()
`,

  "llm.py": String.raw`import os
from openai import AsyncOpenAI
import db

MOOD_PROMPTS = {
    "friendly": "Ты дружелюбный и тёплый собеседник.",
    "cheerful": "Ты весёлый и энергичный, используй лёгкий юмор.",
    "sarcastic": "Ты слегка саркастичен, но не груб.",
    "calm": "Ты спокойный и рассудительный.",
    "strict": "Ты строгий и прямой, без лишних эмоций.",
}


async def ask_llm(user_text: str, facts: list[str], mood: str, extra_prompt: str = "") -> str:
    base_url = await db.get_setting("llm_url", "https://models.github.ai/inference")
    api_key = await db.get_setting("llm_key", os.getenv("LLM_API_KEY", ""))
    model = await db.get_setting("llm_model", "openai/gpt-4o")

    if not api_key:
        return "LLM не настроена: вставь GitHub PAT в мастере подключения."

    client = AsyncOpenAI(base_url=base_url, api_key=api_key)

    system = (
        f"{MOOD_PROMPTS.get(mood, MOOD_PROMPTS['friendly'])} "
        "Ты голосовой ассистент Валли. Отвечай на русском, 1–2 предложения, без списков и разметки. "
    )
    if extra_prompt:
        system += extra_prompt + " "
    if facts:
        system += "Важные факты о пользователе: " + "; ".join(facts) + ". "

    try:
        resp = await client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": user_text},
            ],
            max_tokens=160,
            temperature=0.6,
        )
        return resp.choices[0].message.content.strip()
    except Exception as e:
        print("LLM error:", e)
        return "Нейросеть не ответила. Попробуй ещё раз."
`,

  "quasar.py": String.raw`import httpx
import db

BASE = "https://iot.quasar.yandex.ru/m"


async def _headers():
    token = await db.get_setting("yandex_x_token", "")
    if not token:
        raise RuntimeError("x-token не задан")
    return {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    }


async def _get_device_id() -> str:
    device_id = await db.get_setting("station_device_id", "")
    if device_id:
        return device_id
    headers = await _headers()
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.get(f"{BASE}/v3/user/devices", headers=headers)
        r.raise_for_status()
        data = r.json()
        for household in data.get("households", []):
            for device in household.get("devices", []):
                if device.get("type") == "station":
                    did = device["id"]
                    await db.set_setting("station_device_id", did)
                    return did
        raise RuntimeError("Колонка не найдена в списке устройств")


async def send_tts(text: str) -> bool:
    headers = await _headers()
    device_id = await _get_device_id()

    payload = {
        "name": "wally_tts",
        "icon": "home",
        "triggers": [{"type": "scenario.trigger.voice", "value": "wally_tts"}],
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
                            "value": text,
                        },
                    }],
                }],
            },
        }],
    }

    async with httpx.AsyncClient(timeout=20) as client:
        r = await client.post(f"{BASE}/user/scenarios", json=payload, headers=headers)
        if r.status_code >= 400:
            raise RuntimeError(f"Scenario create failed: {r.status_code} {r.text}")
        resp = r.json()
        sid = resp.get("scenario_id")
        if not sid:
            raise RuntimeError(f"Нет scenario_id: {resp}")

        r2 = await client.post(f"{BASE}/user/scenarios/{sid}/actions", headers=headers)
        if r2.status_code >= 400:
            raise RuntimeError(f"Scenario run failed: {r2.status_code} {r2.text}")
        return True
`,

  "requirements.txt": String.raw`fastapi==0.115.6
uvicorn[standard]==0.34.0
aiosqlite==0.20.0
httpx==0.28.1
openai==1.59.9
`,

  "Dockerfile": String.raw`FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

RUN mkdir -p /app/data

EXPOSE 8000

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
`
};

// ===== СКАЧИВАНИЕ АРХИВА БЭКЕНДА =====
async function downloadBackendZip() {
  if (typeof JSZip === "undefined") {
    alert("JSZip не загружен. Проверь интернет-соединение и обнови страницу.");
    return;
  }

  try {
    const zip = new JSZip();
    const folder = zip.folder("wally-backend");
    for (const [name, content] of Object.entries(BACKEND_FILES)) {
      folder.file(name, content);
    }

    const blob = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "wally-backend.zip";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch (e) {
    alert("Ошибка генерации архива: " + e.message);
  }
}

// ===== ШАГИ МАСТЕРА =====
function showStep(n) {
  document.querySelectorAll(".wizard-step").forEach(el => {
    el.style.display = (el.dataset.step === String(n)) ? "block" : "none";
  });
  document.querySelectorAll(".step-dot").forEach(dot => {
    const s = Number(dot.dataset.stepDot);
    dot.classList.toggle("active", s === n);
    dot.classList.toggle("done", s < n);
  });
}

function showWizard(startStep = 1) {
  $("setupWizard").style.display = "block";
  $("mainPanel").style.display = "none";
  showStep(startStep);
}
function showMain() {
  $("setupWizard").style.display = "none";
  $("mainPanel").style.display = "block";
  loadSettings();
  loadFacts();
  updateCurrentServerLabel();
}

function updateCurrentServerLabel() {
  const s = getSetup();
  if (s && s.server_url) {
    $("currentServer").textContent = "Текущий сервер: " + s.server_url;
  }
}

// ===== ОБРАБОТЧИКИ КНОПОК СКАЧИВАНИЯ =====
$("btnDownloadBackend").addEventListener("click", downloadBackendZip);
$("btnDownloadBackend2").addEventListener("click", downloadBackendZip);

// ===== ШАГ 1 =====
$("btnTestServer").addEventListener("click", async () => {
  const url = $("setupServerUrl").value.trim().replace(/\/+$/, "");
  if (!url) { $("status1").textContent = "Введи адрес бэкенда."; return; }
  $("status1").textContent = "Проверяем " + url + " ...";
  try {
    const res = await fetch(url + "/api/settings");
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    $("status1").textContent = "Сервер отвечает ✓ Режим: " + data.mode;
  } catch (e) {
    $("status1").textContent = "Сервер не отвечает: " + e.message;
  }
});

$("btnStep1Next").addEventListener("click", async () => {
  const setup = {
    server_url: $("setupServerUrl").value.trim().replace(/\/+$/, ""),
    x_token: $("setupXToken").value.trim(),
    device_id: $("setupDeviceId").value.trim(),
    llm_url: "",
    llm_key: "",
    model: "openai/gpt-4o",
    mood: "friendly",
  };

  if (!setup.server_url) { alert("Укажи адрес бэкенда."); return; }
  if (!setup.x_token) { alert("Укажи x-token Яндекса."); return; }
  if (!setup.device_id) { alert("Укажи ID колонки."); return; }

  saveSetup(setup);
  $("status1").textContent = "Отправляем приветствие на колонку...";

  try {
    const res = await fetch(setup.server_url + "/api/connect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(setup),
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(txt || ("HTTP " + res.status));
    }
    $("status1").textContent = "Колонка должна была сказать приветствие 🔊";
  } catch (e) {
    $("status1").textContent = "Не удалось озвучить: " + e.message + " (продолжаем)";
  }

  setTimeout(() => showStep(2), 1200);
});

// ===== ШАГ 2 =====
$("btnReplay1").addEventListener("click", async () => {
  $("status2").textContent = "Озвучиваем ещё раз...";
  await speak("Теперь укажи ключ нейросети на сайте. Это последний шаг перед тем, как Валли научится думать.");
  $("status2").textContent = "Отправлено 🔊";
});

$("btnStep2Next").addEventListener("click", async () => {
  const s = getSetup() || {};
  const llm_url = $("setupLlmUrl").value.trim().replace(/\/+$/, "");
  const llm_key = $("setupLlmKey").value.trim();
  const model = $("setupModel").value;

  if (!llm_url) { alert("Укажи ссылку на нейросеть."); return; }
  if (!llm_key) { alert("Укажи ключ нейросети."); return; }

  s.llm_url = llm_url;
  s.llm_key = llm_key;
  s.model = model;
  saveSetup(s);

  $("status2").textContent = "Сохраняем нейросеть...";
  try {
    const res = await fetch(s.server_url + "/api/connect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(s),
    });
    if (!res.ok) throw new Error(await res.text());
    $("status2").textContent = "Нейросеть подключена ✓";
  } catch (e) {
    $("status2").textContent = "Ошибка: " + e.message;
    return;
  }

  await speak("Отлично, нейросеть подключена. Теперь выбери настроение для Валли на сайте. Например, весёлый, спокойный или саркастичный.");
  setTimeout(() => showStep(3), 1200);
});

// ===== ШАГ 3 =====
$("btnReplay2").addEventListener("click", async () => {
  $("status3").textContent = "Озвучиваем ещё раз...";
  await speak("Выбери настроение для Валли на сайте. Например, весёлый, спокойный или саркастичный.");
  $("status3").textContent = "Отправлено 🔊";
});

$("btnStep3Next").addEventListener("click", async () => {
  const s = getSetup() || {};
  const mood = $("setupMood").value;

  s.mood = mood;
  saveSetup(s);

  try {
    await fetch(s.server_url + "/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mood }),
    });
  } catch (e) {
    $("status3").textContent = "Ошибка сохранения настроения: " + e.message;
  }

  $("status3").textContent = "Озвучиваем финал...";
  await speak("Готово! Валли активирован. Нажми на сайте кнопку включения микрофона и скажи Валли, чтобы начать общение.");
  setTimeout(() => showStep(4), 1200);
});

// ===== ШАГ 4 =====
$("btnFinish").addEventListener("click", () => {
  showMain();
});

// ===== ПРОЙТИ МАСТЕР ЗАНОВО — ПОЛНЫЙ СБРОС =====
$("btnReopenSetup").addEventListener("click", () => {
  if (!confirm("Сбросить все настройки и пройти мастер заново?")) return;

  localStorage.removeItem("wally_setup");
  $("setupServerUrl").value = "";
  $("setupXToken").value = "";
  $("setupDeviceId").value = "";
  $("setupLlmUrl").value = "https://models.github.ai/inference";
  $("setupLlmKey").value = "";
  $("setupModel").value = "openai/gpt-4o";
  $("setupMood").value = "friendly";
  $("status1").textContent = "";
  $("status2").textContent = "";
  $("status3").textContent = "";
  showWizard(1);
});

// ===== ВКЛАДКИ =====
document.querySelectorAll(".tab").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach(p => p.style.display = "none");
    btn.classList.add("active");
    $("tab-" + btn.dataset.tab).style.display = "block";
  });
});

// ===== НАСТРОЙКИ =====
async function loadSettings() {
  try {
    const res = await fetch(api("/api/settings"));
    const s = await res.json();
    $("modeToggle").checked = s.mode === "wally";
    $("modeLabel").textContent = s.mode === "wally" ? "Валли ВКЛ" : "Валли ВЫКЛ";
    $("moodSelect").value = s.mood || "friendly";
  } catch (e) {
    console.error("loadSettings:", e);
  }
}

$("modeToggle").addEventListener("change", async () => {
  const mode = $("modeToggle").checked ? "wally" : "alice";
  try {
    await fetch(api("/api/settings"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode }),
    });
    $("modeLabel").textContent = mode === "wally" ? "Валли ВКЛ" : "Валли ВЫКЛ";
  } catch (e) { console.error(e); }
});

$("moodSelect").addEventListener("change", async () => {
  try {
    await fetch(api("/api/settings"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mood: $("moodSelect").value }),
    });
  } catch (e) { console.error(e); }
});

// ===== ФАКТЫ =====
async function loadFacts() {
  try {
    const res = await fetch(api("/api/facts"));
    const facts = await res.json();
    const ul = $("factsList");
    ul.innerHTML = "";
    facts.forEach(f => {
      const li = document.createElement("li");
      li.innerHTML = "<span>" + f.text + "</span>";
      const btn = document.createElement("button");
      btn.textContent = "✕";
      btn.onclick = async () => {
        await fetch(api("/api/facts/" + f.id), { method: "DELETE" });
        loadFacts();
      };
      li.appendChild(btn);
      ul.appendChild(li);
    });
  } catch (e) { console.error("loadFacts:", e); }
}

$("addFact").addEventListener("click", async () => {
  const text = $("newFact").value.trim();
  if (!text) return;
  try {
    await fetch(api("/api/facts"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    $("newFact").value = "";
    loadFacts();
  } catch (e) { console.error(e); }
});

// ===== ЧАТ =====
function appendMsg(role, text) {
  const div = document.createElement("div");
  div.className = "msg " + role;
  div.textContent = text;
  $("chatBox").appendChild(div);
  $("chatBox").scrollTop = $("chatBox").scrollHeight;
}

$("sendChat").addEventListener("click", async () => {
  const text = $("chatInput").value.trim();
  if (!text) return;
  appendMsg("user", text);
  $("chatInput").value = "";
  try {
    const res = await fetch(api("/api/chat"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    const data = await res.json();
    appendMsg("bot", data.reply || "…");
  } catch (e) {
    appendMsg("bot", "Ошибка: " + e.message);
  }
});

$("chatInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("sendChat").click();
});

// ===== УШИ (МИКРОФОН) =====
let recognition = null;
let isListening = false;
let wakeLock = null;

async function startWakeLock() {
  try {
    if ("wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen");
  } catch (e) {}
}

function startListening() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { $("earsStatus").textContent = "Браузер не поддерживает распознавание речи."; return; }

  recognition = new SR();
  recognition.lang = "ru-RU";
  recognition.continuous = true;
  recognition.interimResults = true;

  recognition.onresult = async (event) => {
    let finalText = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      if (event.results[i].isFinal) finalText += event.results[i][0].transcript + " ";
    }
    if (!finalText.trim()) return;

    const lower = finalText.toLowerCase().trim();
    const idx = lower.indexOf("валли");
    if (idx === -1) return;

    let question = finalText.slice(idx + "валли".length).replace(/^[\s,.:;!?]+/, "").trim();
    if (!question) question = "Ты меня звал?";
    $("heardText").textContent = "Услышано: " + question;

    try {
      const res = await fetch(api("/api/voice"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: question }),
      });
      const data = await res.json();
      if (data.reply) $("heardText").textContent += " → " + data.reply;
    } catch (e) {
      $("heardText").textContent += " (ошибка: " + e.message + ")";
    }
  };

  recognition.onerror = (e) => {
    if (e.error === "no-speech" || e.error === "aborted") {
      if (isListening) setTimeout(() => { try { recognition.start(); } catch (_) {} }, 1000);
    }
  };
  recognition.onend = () => {
    if (isListening) setTimeout(() => { try { recognition.start(); } catch (_) {} }, 500);
  };

  isListening = true;
  recognition.start();
  $("earsStatus").textContent = "🎤 Микрофон активен. Скажи «Валли»...";
}

$("btnEars").addEventListener("click", async () => {
  if (isListening) {
    isListening = false;
    try { recognition.stop(); } catch (_) {}
    $("earsStatus").textContent = "Микрофон выключен.";
    $("btnEars").textContent = "🎤 Включить микрофон";
    return;
  }
  await startWakeLock();
  startListening();
  $("btnEars").textContent = "🎤 Выключить микрофон";
});

// ===== СТАРТ =====
const existing = getSetup();
if (existing && existing.server_url && existing.x_token && existing.device_id && existing.llm_key) {
  showMain();
} else if (existing && existing.server_url && existing.x_token && existing.device_id) {
  showWizard(2);
} else {
  $("setupLlmUrl").value = "https://models.github.ai/inference";
  showWizard(1);
}
