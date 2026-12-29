"use client";

import { useEffect, useState } from "react";

// Shell mobile fase 1 (calon v1.1.1): fondasi rasa aplikasi native
// tanpa mengubah desktop. Keyboard virtual tidak boleh ditutupi
// bilah navigasi bawah, pemuatan utama memakai skeleton berbentuk
// kartu, dan posisi gulir tab dipertahankan saat berpindah menu.

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable
    || target.tagName === "INPUT"
    || target.tagName === "TEXTAREA"
    || target.tagName === "SELECT";
}

export function useKeyboardOpen() {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      if (isEditableTarget(event.target)) setKeyboardOpen(true);
    };
    const onFocusOut = () => {
      window.setTimeout(() => setKeyboardOpen(isEditableTarget(document.activeElement)), 0);
    };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);

  return keyboardOpen;
}

// Penanda global untuk bilah guru yang dirender sebagai sidebar:
// CSS mobile menyembunyikan sidebar/FAB saat keyboard terbuka.
export function MobileKeyboardGuard() {
  const keyboardOpen = useKeyboardOpen();

  useEffect(() => {
    document.documentElement.dataset.mobileKeyboard = keyboardOpen ? "open" : "closed";
    return () => {
      delete document.documentElement.dataset.mobileKeyboard;
    };
  }, [keyboardOpen]);

  return null;
}

export function DashboardSkeleton({ label }: { label: string }) {
  return (
    <main className="dashboard-shell container mobile-skeleton-shell" aria-busy="true" aria-label={label}>
      <div className="mobile-skeleton-header" aria-hidden="true">
        <span className="mobile-skeleton-block mobile-skeleton-brand" />
        <span className="mobile-skeleton-block mobile-skeleton-action" />
      </div>
      <div className="mobile-skeleton-grid" aria-hidden="true">
        <span className="mobile-skeleton-block mobile-skeleton-card mobile-skeleton-card--wide" />
        <span className="mobile-skeleton-block mobile-skeleton-card" />
        <span className="mobile-skeleton-block mobile-skeleton-card" />
        <span className="mobile-skeleton-block mobile-skeleton-card mobile-skeleton-card--wide" />
      </div>
      <span className="mobile-skeleton-status" role="status">{label}</span>
    </main>
  );
}

// Simpan posisi gulir per kunci tab di sessionStorage. Pemulihan
// hanya pada viewport mobile; desktop mempertahankan perilaku lama.
export function rememberMobileScroll(key: string) {
  try {
    sessionStorage.setItem(`simak-mobile-scroll:${key}`, String(window.scrollY));
  } catch {
    // Penyimpanan sesi tidak tersedia: navigasi tetap berjalan.
  }
}

export function MobileScrollMemory({ storageKey }: { storageKey: string }) {
  useEffect(() => {
    if (!window.matchMedia("(max-width: 760px)").matches) return;
    try {
      const saved = Number(sessionStorage.getItem(`simak-mobile-scroll:${storageKey}`));
      if (Number.isFinite(saved) && saved > 0) {
        window.requestAnimationFrame(() => window.scrollTo({ top: saved, behavior: "auto" }));
      }
    } catch {
      // Abaikan: posisi gulir bukan data penting.
    }
  }, [storageKey]);

  return null;
}
