export const THEMES = [
  { id: "", label: "Table" },
  { id: "vellum", label: "Vellum" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

export const THEME_STORAGE_KEY = "theme";

export function resolveTheme(stored: string | null): ThemeId {
  if (stored === "vellum") return "vellum";
  return "";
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
