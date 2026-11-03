export const THEMES = [
  { id: "", label: "Ember Veil" },
  { id: "scriptorium", label: "Scriptorium" },
  { id: "moonwell", label: "Moonwell" },
  { id: "wartable", label: "War Table" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

export const THEME_STORAGE_KEY = "theme";

/** Earlier names, kept so a saved choice still opens the room it meant. */
const LEGACY_THEMES: Record<string, ThemeId> = {
  candlehall: "scriptorium",
  seaglass: "moonwell",
  "erdtree-haze": "",
  "erdtree-bloom": "wartable",
  "night-sigil": "moonwell",
};

export function resolveTheme(stored: string | null): ThemeId {
  if (!stored) return "";
  if (THEMES.some((theme) => theme.id === stored)) return stored as ThemeId;
  return LEGACY_THEMES[stored] ?? "";
}

export function readStoredTheme(): ThemeId {
  if (typeof window === "undefined") return "";
  const stored = localStorage.getItem(THEME_STORAGE_KEY);
  const resolved = resolveTheme(stored);
  if (stored && stored !== resolved) {
    if (resolved) localStorage.setItem(THEME_STORAGE_KEY, resolved);
    else localStorage.removeItem(THEME_STORAGE_KEY);
  }
  return resolved;
}

export function applyTheme(id: ThemeId): void {
  if (id) document.documentElement.setAttribute("data-theme", id);
  else document.documentElement.removeAttribute("data-theme");
}
