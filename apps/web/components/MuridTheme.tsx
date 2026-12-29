"use client";

import { useEffect, useState } from "react";

export type MuridTheme = "dark" | "light";
const STORAGE_KEY = "simak-murid-theme";
const EVENT_NAME = "simak-murid-theme-change";

function storedTheme(): MuridTheme {
  try {
    return localStorage.getItem(STORAGE_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function applyTheme(theme: MuridTheme, notify = false) {
  document.documentElement.dataset.simakMuridTheme = theme;
  if (notify) window.dispatchEvent(new CustomEvent<MuridTheme>(EVENT_NAME, { detail: theme }));
}

function chooseTheme(theme: MuridTheme) {
  applyTheme(theme, true);
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Pilihan tetap berlaku selama halaman ini terbuka.
  }
}

function useMuridTheme() {
  const [theme, setTheme] = useState<MuridTheme>("dark");
  useEffect(() => {
    const current = storedTheme();
    setTheme(current);
    applyTheme(current);
    const onChange = (event: Event) => setTheme((event as CustomEvent<MuridTheme>).detail);
    window.addEventListener(EVENT_NAME, onChange);
    return () => window.removeEventListener(EVENT_NAME, onChange);
  }, []);
  return [theme, chooseTheme] as const;
}

export function MuridThemeGuard() {
  useEffect(() => {
    applyTheme(storedTheme());
  }, []);
  return null;
}

export function MuridThemeHeaderButton() {
  const [theme, choose] = useMuridTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      className="murid-theme-header-button"
      aria-label={theme === "dark" ? "Ganti ke tema terang" : "Ganti ke tema gelap"}
      title={theme === "dark" ? "Tema terang" : "Tema gelap"}
      onClick={() => choose(next)}
    >
      <span aria-hidden="true">{theme === "dark" ? "☀️" : "🌙"}</span>
    </button>
  );
}

export function MuridThemeToggle() {
  const [theme, choose] = useMuridTheme();
  return (
    <div className="mockup-settings-row mockup-theme-row">
      <span className="mockup-settings-icon" aria-hidden="true">◐</span>
      <span className="mockup-settings-copy">
        <strong>Tema tampilan</strong>
        <small>Sekarang: {theme === "dark" ? "Gelap seperti mockup" : "Terang"} — tersimpan di perangkat ini</small>
      </span>
      <span className="mockup-theme-options" role="group" aria-label="Tema tampilan">
        <button type="button" aria-pressed={theme === "dark"} className={theme === "dark" ? "is-active" : ""} onClick={() => choose("dark")}>
          🌙 Gelap
        </button>
        <button type="button" aria-pressed={theme === "light"} className={theme === "light" ? "is-active" : ""} onClick={() => choose("light")}>
          ☀️ Terang
        </button>
      </span>
    </div>
  );
}
