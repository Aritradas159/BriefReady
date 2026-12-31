"""Generate frontend/lib/presets.ts from backend PRESETS (character-for-character)."""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from app.checklists import PRESETS  # noqa: E402

out = ROOT / "frontend" / "lib" / "presets.ts"
lines = [
    "// AUTO-GENERATED from backend/app/checklists.py PRESETS by",
    "// backend/scripts/export_presets_ts.py. Do not edit by hand: the text must",
    "// match the backend character for character so the preset cache is hit.",
    'import type { ProjectType } from "./types";',
    "",
    "export interface Preset {",
    "  id: string;",
    "  label: string;",
    "  project_type: ProjectType;",
    "  text: string;",
    "}",
    "",
    "export const PRESETS: readonly Preset[] = "
    + json.dumps(list(PRESETS), indent=2, ensure_ascii=False)
    + ";",
    "",
]
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text("\n".join(lines), encoding="utf-8")
print(f"Wrote {len(PRESETS)} presets to {out}")
