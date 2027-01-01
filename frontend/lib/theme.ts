export type ThemeId =
  | "midnight-violet"
  | "executive-blue"
  | "emerald-professional"
  | "warm-minimal";

export type ThemeMode = "light" | "dark";

export interface ThemePreference {
  theme: ThemeId;
  mode: ThemeMode;
}

export interface ThemeOption {
  id: ThemeId;
  label: string;
  lightSwatch: string;
  darkSwatch: string;
}

export const THEME_STORAGE_KEY = "briefready:theme";
export const DEFAULT_THEME: ThemeId = "midnight-violet";
export const DEFAULT_MODE: ThemeMode = "light";

export const THEMES: readonly ThemeOption[] = [
  {
    id: "midnight-violet",
    label: "Midnight Violet",
    lightSwatch: "#6D28D9",
    darkSwatch: "#A78BFA",
  },
  {
    id: "executive-blue",
    label: "Executive Blue",
    lightSwatch: "#1D4ED8",
    darkSwatch: "#60A5FA",
  },
  {
    id: "emerald-professional",
    label: "Emerald Professional",
    lightSwatch: "#047857",
    darkSwatch: "#34D399",
  },
  {
    id: "warm-minimal",
    label: "Warm Minimal",
    lightSwatch: "#A8482B",
    darkSwatch: "#E8916F",
  },
];

const VALID_THEME_IDS = new Set<string>(THEMES.map((t) => t.id));

export function parseThemePreference(raw: string | null): ThemePreference {
  if (!raw) {
    return { theme: DEFAULT_THEME, mode: DEFAULT_MODE };
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { theme: DEFAULT_THEME, mode: DEFAULT_MODE };
    }
    const rec = parsed as Record<string, unknown>;
    const theme: ThemeId =
      typeof rec.theme === "string" && VALID_THEME_IDS.has(rec.theme)
        ? (rec.theme as ThemeId)
        : DEFAULT_THEME;
    const mode: ThemeMode =
      rec.mode === "dark" || rec.mode === "light" ? rec.mode : DEFAULT_MODE;
    return { theme, mode };
  } catch {
    return { theme: DEFAULT_THEME, mode: DEFAULT_MODE };
  }
}

export function loadThemePreference(): ThemePreference {
  try {
    return parseThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return { theme: DEFAULT_THEME, mode: DEFAULT_MODE };
  }
}

export function saveThemePreference(pref: ThemePreference): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(pref));
  } catch {
    // Storage unavailable or blocked; fall back gracefully.
  }
}

export function applyThemeToDom(pref: ThemePreference): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = pref.theme;
  document.documentElement.dataset.mode = pref.mode;
}

/**
 * Inline script executed in <head> before first paint to prevent theme/mode flash.
 * Always falls back to Midnight Violet + light if storage is empty, malformed, or blocked.
 */
export const THEME_INIT_SCRIPT = `(function(){var t="${DEFAULT_THEME}",m="${DEFAULT_MODE}";try{var r=window.localStorage.getItem("${THEME_STORAGE_KEY}");if(r){var p=JSON.parse(r);var v={"midnight-violet":1,"executive-blue":1,"emerald-professional":1,"warm-minimal":1};if(p&&typeof p==="object"){if(typeof p.theme==="string"&&v[p.theme])t=p.theme;if(p.mode==="dark"||p.mode==="light")m=p.mode;}}}catch(e){}var d=document.documentElement;d.dataset.theme=t;d.dataset.mode=m;})();`;
