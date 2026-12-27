import aiosqlite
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
            (key, value)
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
