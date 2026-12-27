from fastapi import FastAPI, HTTPException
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

# ---------- Models ----------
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

# ---------- Settings ----------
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

# ---------- Facts ----------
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

# ---------- Voice (from Ears) ----------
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

# ---------- Chat (text only) ----------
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

# ---------- TTS (onboarding) ----------
@app.post("/api/tts")
async def tts(req: TTSRequest):
    try:
        await quasar.send_tts(req.text)
        return {"ok": True}
    except Exception as e:
        raise HTTPException(500, str(e))
