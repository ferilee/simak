"use client";

import { useEffect, useState, type ReactNode } from "react";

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

// Header sticky menyusut sesudah halaman digulir sedikit, lalu kembali
// membesar di posisi atas. Penanda global dipakai CSS mobile saja.
export function MobileHeaderShrinkGuard() {
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      document.documentElement.dataset.mobileHeaderShrunk = window.scrollY > 24 ? "true" : "false";
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
      delete document.documentElement.dataset.mobileHeaderShrunk;
    };
  }, []);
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

// Bottom sheet fase 2: pegangan geser ke bawah untuk menutup, ketuk
// latar, tombol tutup, dan Escape. Gulir latar dikunci selama sheet
// terbuka; fokus awal pindah ke tombol tutup agar pembaca layar dan
// keyboard langsung berada di dalam dialog.
export function MobileBottomSheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const [dragY, setDragY] = useState(0);
  const [dragStartY, setDragStartY] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setDragY(0);
    setDragStartY(null);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    const focusTimer = window.setTimeout(() => {
      document.querySelector<HTMLButtonElement>(".mobile-bottom-sheet-close")?.focus();
    }, 0);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="mobile-bottom-sheet-overlay" onClick={onClose}>
      <section
        className="mobile-bottom-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ transform: `translateY(${dragY}px)` }}
        onClick={(event) => event.stopPropagation()}
      >
        <div
          className="mobile-bottom-sheet-handle"
          aria-hidden="true"
          onPointerDown={(event) => {
            setDragStartY(event.clientY);
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (dragStartY === null) return;
            setDragY(Math.max(0, event.clientY - dragStartY));
          }}
          onPointerUp={() => {
            if (dragY > 90) onClose();
            setDragStartY(null);
            setDragY(0);
          }}
          onPointerCancel={() => {
            setDragStartY(null);
            setDragY(0);
          }}
        >
          <span />
        </div>
        <div className="mobile-bottom-sheet-header">
          <h2>{title}</h2>
          <button type="button" className="modal-close mobile-bottom-sheet-close" onClick={onClose} aria-label="Tutup">
            ×
          </button>
        </div>
        <div className="mobile-bottom-sheet-body">{children}</div>
      </section>
    </div>
  );
}
