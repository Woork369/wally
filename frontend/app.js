const API = "https://ВАШ-БЭКЕНД.onrender.com/api"; // заменить после деплоя

const $ = id => document.getElementById(id);
const logEl = $("log");

function log(msg) {
  const line = `[${new Date().toLocaleTimeString()}] ${msg}\n`;
  logEl.textContent += line;
  logEl.scrollTop = logEl.scrollHeight;
  console.log(msg);
}

// ---------- WIZARD ----------
async function checkConnection() {
  $("wizardStatus").textContent = "Отправляем приветствие на колонку...";
  try {
    const res = await fetch(`${API}/tts`, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        text: "Привет! Это Валли. Связь с твоей колонкой установлена, это безопасно. Теперь нажми на сайте кнопку активации микрофона, и мы сможем общаться."
      })
    });
    if (!res.ok) throw new Error(await res.text());
    $("wizardStatus").textContent = "Связь установлена ✅";
    $("btnMicOn").style.display = "inline-block";
    log("TTS приветствие отправлено");
  } catch (e) {
    $("wizardStatus").textContent = "Ошибка: " + e.message;
    log("Ошибка проверки: " + e.message);
  }
}

$("btnCheck").addEventListener("click", checkConnection);

$("btnMicOn").addEventListener("click", () => {
  $("wizard").style.display = "none";
  $("main").style.display = "block";
  startWakeLock();
  startListening();
});

// ---------- WAKE LOCK ----------
let wakeLock = null;
async function startWakeLock() {
  try {
    if ("wakeLock" in navigator) {
      wakeLock = await navigator.wakeLock.request("screen");
      log("Wake Lock активен");
    }
  } catch (e) {
    log("Wake Lock не удался: " + e.message);
  }
}
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible" && wakeLock === null) {
    await startWakeLock();
  }
});

// ---------- SPEECH RECOGNITION ----------
let recognition = null;
let isListening = false;

function startListening() {
  if (!("webkitSpeechRecognition" in window) && !("SpeechRecognition" in window)) {
    log("Web Speech API не поддерживается этим браузером");
    return;
  }
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  recognition = new SpeechRecognition();
  recognition.lang = "ru-RU";
  recognition.continuous = true;      // не останавливаться после первой фразы
  recognition.interimResults = true;  // видеть промежуточные результаты

  recognition.onresult = async (event) => {
    let finalText = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      if (event.results[i].isFinal) {
        finalText += event.results[i][0].transcript + " ";
      }
    }
    if (!finalText.trim()) return;

    const lower = finalText.toLowerCase().trim();
    log("Услышано: " + lower);

    // Ищем ключевое слово "валли" в начале или в любом месте
    const idx = lower.indexOf("валли");
    if (idx === -1) return;

    // Отрезаем всё до "валли" включительно
    let question = finalText.slice(idx + "валли".length).replace(/^[\s,.:;!?]+/, "").trim();
    if (!question) {
      question = "Ты меня звал?";
    }

    log("Вопрос к Валли: " + question);
    await sendVoice(question);
  };

  recognition.onerror = (e) => {
    log("SpeechRecognition error: " + e.error);
    if (e.error === "no-speech" || e.error === "aborted") {
      // перезапускаем
      if (isListening) setTimeout(() => { try { recognition.start(); } catch (_) {} }, 1000);
    }
  };

  recognition.onend = () => {
    if (isListening) {
      log("Распознавание остановилось, перезапуск...");
      setTimeout(() => { try { recognition.start(); } catch (_) {} }, 500);
    }
  };

  isListening = true;
  recognition.start();
  log("🎤 Микрофон активен, жду «Валли»...");
}

async function sendVoice(text) {
  try {
    const res = await fetch(`${API}/voice`, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({text})
    });
    const data = await res.json();
    if (data.reply) {
      log("Валли: " + data.reply);
    }
    if (data.tts_sent) {
      log("TTS отправлен на колонку");
    }
  } catch (e) {
    log("Ошибка /voice: " + e.message);
  }
}

// ---------- SETTINGS ----------
async function loadSettings() {
  const res = await fetch(`${API}/settings`);
  const s = await res.json();
  $("modeToggle").checked = s.mode === "wally";
  $("modeLabel").textContent = s.mode === "wally" ? "Валли ВКЛ" : "Валли ВЫКЛ";
  $("moodSelect").value = s.mood || "friendly";
  $("characterPrompt").value = s.character_prompt || "";
}

$("modeToggle").addEventListener("change", async () => {
  const mode = $("modeToggle").checked ? "wally" : "alice";
  await fetch(`${API}/settings`, {
    method: "POST", headers: {"Content-Type": "application/json"},
    body: JSON.stringify({mode})
  });
  $("modeLabel").textContent = mode === "wally" ? "Валли ВКЛ" : "Валли ВЫКЛ";
});

$("moodSelect").addEventListener("change", async () => {
  await fetch(`${API}/settings`, {
    method: "POST", headers: {"Content-Type": "application/json"},
    body: JSON.stringify({mood: $("moodSelect").value})
  });
});

$("characterPrompt").addEventListener("change", async () => {
  await fetch(`${API}/settings`, {
    method: "POST", headers: {"Content-Type": "application/json"},
    body: JSON.stringify({character_prompt: $("characterPrompt").value})
  });
});

// ---------- FACTS ----------
async function loadFacts() {
  const res = await fetch(`${API}/facts`);
  const facts = await res.json();
  const ul = $("factsList");
  ul.innerHTML = "";
  facts.forEach(f => {
    const li = document.createElement("li");
    li.textContent = f.text + " ";
    const btn = document.createElement("button");
    btn.textContent = "✕";
    btn.style.cssText = "padding:2px 8px;margin-left:6px;background:#e74c3c;";
    btn.onclick = async () => {
      await fetch(`${API}/facts/${f.id}`, {method: "DELETE"});
      loadFacts();
    };
    li.appendChild(btn);
    ul.appendChild(li);
  });
}

$("addFact").addEventListener("click", async () => {
  const text = $("newFact").value.trim();
  if (!text) return;
  await fetch(`${API}/facts`, {
    method: "POST", headers: {"Content-Type": "application/json"},
    body: JSON.stringify({text})
  });
  $("newFact").value = "";
  loadFacts();
});

// ---------- CHAT ----------
const chatBox = $("chatBox");
function addMsg(role, text) {
  const div = document.createElement("div");
  div.className = "msg " + role;
  div.textContent = text;
  chatBox.appendChild(div);
  chatBox.scrollTop = chatBox.scrollHeight;
}

$("sendChat").addEventListener("click", async () => {
  const text = $("chatInput").value.trim();
  if (!text) return;
  addMsg("user", text);
  $("chatInput").value = "";
  const res = await fetch(`${API}/chat`, {
    method: "POST", headers: {"Content-Type": "application/json"},
    body: JSON.stringify({text})
  });
  const data = await res.json();
  addMsg("bot", data.reply || "…");
});

// ---------- INIT ----------
loadSettings();
loadFacts();
