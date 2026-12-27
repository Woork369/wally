import os
from openai import AsyncOpenAI

client = AsyncOpenAI(
    base_url=os.getenv("LLM_BASE_URL", "https://openrouter.ai/api/v1"),
    api_key=os.getenv("LLM_API_KEY", ""),
)

MODEL = os.getenv("LLM_MODEL", "deepseek/deepseek-chat")

MOOD_PROMPTS = {
    "friendly": "Ты дружелюбный и тёплый собеседник.",
    "cheerful": "Ты весёлый и энергичный, используй лёгкий юмор.",
    "sarcastic": "Ты слегка саркастичен, но не груб.",
    "calm": "Ты спокойный и рассудительный.",
    "strict": "Ты строгий и прямой, без лишних эмоций.",
}

async def ask_llm(user_text: str, facts: list[str], mood: str, extra_prompt: str = "") -> str:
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
            model=MODEL,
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
