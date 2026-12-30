"use client";

import { useState } from "react";
import { MobileBottomSheet } from "./MobileShell";
import { journalFabBadgeLabel } from "../lib/jurnal";

export type GuruMobileTab = "beranda" | "materi" | "tugas" | "hasil" | "profil";
export type GuruCreateKind = "materi" | "lkpd" | "penugasan" | "kelas";

// Shell mobile ruang guru seperti mockup halaman guru (pola halaman
// murid): bottom navigation lima tab Beranda/Materi/Tugas/Hasil/
// Profil dengan badge perlu perhatian di Hasil, plus FAB "+" yang
// membuka bottom sheet buat baru (Materi/LKPD/Penugasan/Kelas).
// Hanya tampil pada viewport ≤760px (gerbang di globals.css); di
// desktop wizard/sidebar lama tetap rumah navigasinya. Semua aksi
// diteruskan ke halaman guru — komponen ini tidak punya data sendiri.
const TABS: { key: GuruMobileTab; label: string; icon: React.ReactNode }[] = [
  {
    key: "beranda",
    label: "Beranda",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /><path d="M9 22v-8h6v8" /></svg>
    ),
  },
  {
    key: "materi",
    label: "Materi",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" /></svg>
    ),
  },
  {
    key: "tugas",
    label: "Tugas",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4a3 3 0 0 1 6 0" /><path d="m9 14 2 2 4-4" /></svg>
    ),
  },
  {
    key: "hasil",
    label: "Hasil",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20V10" /><path d="M10 20V4" /><path d="M16 20v-7" /><path d="M22 20H2" /></svg>
    ),
  },
  {
    key: "profil",
    label: "Profil",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6" /></svg>
    ),
  },
];

const CREATE_ACTIONS: { kind: GuruCreateKind; title: string; description: string; icon: string }[] = [
  { kind: "materi", title: "Materi baru", description: "Buat modul dan susun isinya", icon: "📘" },
  { kind: "lkpd", title: "LKPD baru", description: "Buat lembar kerja dan soalnya", icon: "📝" },
  { kind: "penugasan", title: "Penugasan baru", description: "Hubungkan materi ke kelas tujuan", icon: "🚀" },
  { kind: "kelas", title: "Kelas baru", description: "Buat kelas dan kode gabungnya", icon: "👥" },
];

export function GuruMobileNav({
  activeTab,
  hasilBadge,
  onTab,
  onCreate,
}: {
  activeTab: GuruMobileTab;
  hasilBadge: number;
  onTab: (tab: GuruMobileTab) => void;
  onCreate: (kind: GuruCreateKind) => void;
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const badgeLabel = journalFabBadgeLabel(hasilBadge);

  return (
    <>
      <button
        type="button"
        className="guru-mobile-fab guru-create-fab"
        aria-label="Buat baru"
        aria-haspopup="dialog"
        aria-expanded={createOpen}
        onClick={() => setCreateOpen(true)}
      >
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      </button>
      <nav className="guru-bottom-nav" aria-label="Navigasi ruang guru">
        <div className="guru-bottom-nav-inner">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={`guru-bottom-nav-item${activeTab === tab.key ? " is-active" : ""}`}
              aria-current={activeTab === tab.key ? "page" : undefined}
              aria-label={tab.key === "hasil" && badgeLabel ? `Hasil, ${badgeLabel === "99+" ? "lebih dari 99" : badgeLabel} perlu perhatian` : tab.label}
              onClick={() => onTab(tab.key)}
            >
              <span className="guru-bottom-nav-icon" aria-hidden="true">{tab.icon}</span>
              <span>{tab.label}</span>
              {tab.key === "hasil" && badgeLabel ? (
                <span className="guru-bottom-nav-badge" aria-hidden="true">{badgeLabel}</span>
              ) : null}
            </button>
          ))}
        </div>
      </nav>
      <MobileBottomSheet open={createOpen} title="Buat baru" onClose={() => setCreateOpen(false)}>
        <div className="guru-create-sheet">
          {CREATE_ACTIONS.map((action) => (
            <button
              key={action.kind}
              type="button"
              className="guru-create-action"
              onClick={() => {
                setCreateOpen(false);
                onCreate(action.kind);
              }}
            >
              <span className="guru-create-action-icon" aria-hidden="true">{action.icon}</span>
              <span>
                <strong>{action.title}</strong>
                <small>{action.description}</small>
              </span>
              <b aria-hidden="true">›</b>
            </button>
          ))}
        </div>
      </MobileBottomSheet>
    </>
  );
}
