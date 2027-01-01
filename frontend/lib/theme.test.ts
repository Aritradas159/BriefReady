import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_MODE,
  DEFAULT_THEME,
  parseThemePreference,
  THEMES,
} from "./theme";

test("parseThemePreference defaults to Midnight Violet + light on null or corrupt storage", () => {
  assert.deepEqual(parseThemePreference(null), {
    theme: DEFAULT_THEME,
    mode: DEFAULT_MODE,
  });
  assert.deepEqual(parseThemePreference("not-json{"), {
    theme: "midnight-violet",
    mode: "light",
  });
  assert.deepEqual(parseThemePreference(JSON.stringify({ theme: "unknown", mode: "sepia" })), {
    theme: "midnight-violet",
    mode: "light",
  });
});

test("parseThemePreference accepts all 4 themes with light and dark modes independently", () => {
  for (const t of THEMES) {
    for (const mode of ["light", "dark"] as const) {
      const parsed = parseThemePreference(JSON.stringify({ theme: t.id, mode }));
      assert.deepEqual(parsed, { theme: t.id, mode });
    }
  }
});
