"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { fetchNotificationInbox } from "../lib/notifications";
import { rememberMobileScroll, useKeyboardOpen } from "./MobileShell";

export type MuridTab = "dashboard" | "materi" | "penugasan" | "nilai" | "jurnal" | "notifikasi" | "profil";

type MuridBottomNavProps = {
  active: MuridTab;
  hasNewGrades?: boolean;
  assignmentCount?: number;
};

const items: { key: MuridTab; label: string; href: string; icon: ReactNode }[] = [
  { key: "dashboard", label: "Beranda", href: "/murid", icon: <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1Z" /> },
  { key: "materi", label: "Materi", href: "/murid?tab=materi", icon: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" /></> },
  { key: "penugasan", label: "Tugas", href: "/murid?tab=penugasan", icon: <><rect x="5" y="4" width="14" height="18" rx="2" /><path d="M9 4a3 3 0 0 1 6 0" /><path d="m9 14 2 2 4-4" /></> },
  { key: "notifikasi", label: "Notifikasi", href: "/murid/notifikasi", icon: <><path d="M10.3 21a2 2 0 0 0 3.4 0" /><path d="M3.3 15.3a1.8 1.8 0 0 0 1.3 3h15a1.8 1.8 0 0 0 1.3-3C19.5 14 19 12.7 19 11V9a7 7 0 1 0-14 0v2c0 1.7-.5 3-1.7 4.3Z" /></> },
  { key: "profil", label: "Profil", href: "/murid/profil", icon: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></> },
];

export function MuridBottomNav({ active, hasNewGrades = false, assignmentCount = 0 }: MuridBottomNavProps) {
  const keyboardOpen = useKeyboardOpen();
  const [unreadCount, setUnreadCount] = useState(0);
  const assignmentBadge = assignmentCount > 99 ? "99+" : String(assignmentCount);
  const unreadBadge = unreadCount > 99 ? "99+" : String(unreadCount);
  const activeKey = active === "nilai" || active === "jurnal" ? "profil" : active;

  useEffect(() => {
    let cancelled = false;
    void fetchNotificationInbox()
      .then((inbox) => { if (!cancelled) setUnreadCount(inbox.unread_count); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [active]);

  return (
    <nav
      className={`murid-bottom-nav mobile-bottom-nav${keyboardOpen ? " is-keyboard-open" : ""}`}
      aria-label="Navigasi ruang murid"
      aria-hidden={keyboardOpen || undefined}
    >
      <div className="murid-bottom-nav-inner">
        {items.map((item) => (
          <Link
            key={item.key}
            href={item.href}
            className={`murid-bottom-nav-item${activeKey === item.key ? " is-active" : ""}`}
            aria-current={activeKey === item.key ? "page" : undefined}
            aria-label={
              item.key === "penugasan" && assignmentCount > 0
                ? `Tugas, ${assignmentCount} belum selesai`
                : item.key === "notifikasi" && unreadCount > 0
                  ? `Notifikasi, ${unreadCount} belum dibaca`
                  : undefined
            }
            tabIndex={keyboardOpen ? -1 : undefined}
            onClick={(event) => {
              rememberMobileScroll(`murid:${active}`);
              if (activeKey === item.key && active === item.key) {
                event.preventDefault();
                window.scrollTo({ top: 0, behavior: "smooth" });
              }
            }}
          >
            <span className="murid-bottom-nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{item.icon}</svg>
            </span>
            <span>{item.label}</span>
            {item.key === "penugasan" && assignmentCount > 0 ? (
              <span className="mobile-bottom-nav-badge" aria-hidden="true">{assignmentBadge}</span>
            ) : null}
            {item.key === "notifikasi" && unreadCount > 0 ? (
              <span className="mobile-bottom-nav-badge" aria-hidden="true">{unreadBadge}</span>
            ) : null}
            {item.key === "profil" && hasNewGrades ? <span className="murid-bottom-nav-dot" aria-label="Ada nilai baru" /> : null}
          </Link>
        ))}
      </div>
    </nav>
  );
}
