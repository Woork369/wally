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

// ===== ОЗВУЧКА ЧЕРЕЗ КОЛОНКУ =====
// Использует /api/tts (бэкенд берёт x-token и device_id из БД,
// которые уже сохранены на шаге 1).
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

// ===== ПЕРЕКЛЮЧЕНИЕ ШАГОВ =====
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

// ===== ШАГ 1 =====
$("btnTestServer").addEventListener("click", async () => {
  const url = $("setupServerUrl").value.trim().replace(/\/+$/, "");
  if (!url) { $("status1").textContent = "Введи адрес бэкенда."; return; }
  $("status1").textContent = "Проверяем " + url + " ...";
  try {
    const res = await fetch(url + "/api/settings");
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    $("status1").textContent = "Сервер отвечает ✅ Режим: " + data.mode;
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

  // Небольшая пауза, чтобы приветствие успело начаться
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
    $("status2").textContent = "Нейросеть подключена ✅";
  } catch (e) {
    $("status2").textContent = "Ошибка: " + e.message;
    return;
  }

  // Озвучка следующего шага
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

$("btnReopenSetup").addEventListener("click", () => {
  const s = getSetup() || {};
  $("setupServerUrl").value = s.server_url || "";
  $("setupXToken").value = s.x_token || "";
  $("setupDeviceId").value = s.device_id || "";
  $("setupLlmUrl").value = s.llm_url || "";
  $("setupLlmKey").value = s.llm_key || "";
  $("setupModel").value = s.model || "openai/gpt-4o";
  $("setupMood").value = s.mood || "friendly";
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

// ===== НАСТРОЙКИ В ПАНЕЛИ =====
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
      li.textContent = f.text + " ";
      const btn = document.createElement("button");
      btn.textContent = "✕";
      btn.style.cssText = "padding:2px 8px;margin-left:6px;background:#e74c3c;font-size:12px;";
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
  // Всё уже настроено — сразу в панель
  showMain();
} else if (existing && existing.server_url) {
  // Частично настроено — начнём с шага 2, если шаг 1 пройден
  showWizard(2);
} else {
  $("setupLlmUrl").value = "https://models.github.ai/inference";
  showWizard(1);
}
