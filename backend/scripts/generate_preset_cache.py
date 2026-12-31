"""Generate backend/app/preset_cache.json from live Groq responses.

Usage (from backend/ with GROQ_API_KEY set in env or backend/.env):
    python -m scripts.generate_preset_cache

Requests are spaced out (CACHE_DELAY_SECONDS, default 30) to stay within
Groq free-tier token-per-minute limits.
"""

import asyncio
import json
import os
import sys
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.checklists import PRESETS
from app.groq_client import (
    CACHE_PATH,
    build_analyze_messages,
    call_groq_structured,
    make_preset_cache_key,
)
from app.schemas import ProjectType


async def generate_cache() -> None:
    load_dotenv(BACKEND_DIR / ".env")
    if not os.getenv("GROQ_API_KEY", "").strip():
        raise SystemExit("GROQ_API_KEY must be set to generate preset_cache.json.")

    delay = float(os.getenv("CACHE_DELAY_SECONDS", "30"))
    cache: dict[str, dict] = {}
    for index, preset in enumerate(PRESETS):
        if index > 0 and delay > 0:
            await asyncio.sleep(delay)
        project_type: ProjectType = preset["project_type"]  # type: ignore[assignment]
        text = preset["text"]
        key = make_preset_cache_key(project_type, text)
        messages = build_analyze_messages(text, project_type)
        llm_output = await call_groq_structured(messages)
        cache[key] = llm_output.model_dump()
        print(
            f"Cached preset '{preset.get('label', preset.get('id', index))}' "
            f"(project_type={project_type}, claims={len(llm_output.claims)}, "
            f"questions={len(llm_output.questions)})"
        )

    CACHE_PATH.write_text(
        json.dumps(cache, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    print(f"Wrote {len(cache)} preset entries to {CACHE_PATH}")


if __name__ == "__main__":
    asyncio.run(generate_cache())
