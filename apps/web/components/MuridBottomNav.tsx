"use client";

import Link from "next/link";
import { rememberMobileScroll, useKeyboardOpen } from "./MobileShell";

export type MuridTab = "dashboard" | "materi" | "penugasan" | "nilai" | "jurnal";

type MuridBottomNavProps = {
  active: MuridTab;
  hasNewGrades?: boolean;
  assignmentCount?: number;
};

const items: { key: MuridTab; label: string; href: string; icon: string }[] = [
  { key: "dashboard", label: "Dashboard", href: "/murid", icon: "⌂" },
  { key: "materi", label: "Materi", href: "/murid?tab=materi", icon: "▤" },
  { key: "penugasan", label: "Penugasan", href: "/murid?tab=penugasan", icon: "✓" },
  { key: "nilai", label: "Nilai saya", href: "/murid/nilai", icon: "★" },
  { key: "jurnal", label: "Jurnal belajar", href: "/murid/jurnal", icon: "✎" },
];

export function MuridBottomNav({ active, hasNewGrades = false, assignmentCount = 0 }: MuridBottomNavProps) {
  const keyboardOpen = useKeyboardOpen();
  const assignmentBadge = assignmentCount > 99 ? "99+" : String(assignmentCount);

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
            className={`murid-bottom-nav-item${active === item.key ? " is-active" : ""}`}
            aria-current={active === item.key ? "page" : undefined}
            aria-label={item.key === "penugasan" && assignmentCount > 0 ? `Penugasan, ${assignmentCount} belum selesai` : undefined}
            tabIndex={keyboardOpen ? -1 : undefined}
            onClick={() => rememberMobileScroll(`murid:${active}`)}
          >
            <span className="murid-bottom-nav-icon" aria-hidden="true">{item.icon}</span>
            <span>{item.label}</span>
            {item.key === "penugasan" && assignmentCount > 0 ? (
              <span className="mobile-bottom-nav-badge" aria-hidden="true">{assignmentBadge}</span>
            ) : null}
            {item.key === "nilai" && hasNewGrades ? <span className="murid-bottom-nav-dot" aria-label="Ada nilai baru" /> : null}
          </Link>
        ))}
      </div>
    </nav>
  );
}
