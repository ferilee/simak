"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiRequest } from "../lib/api";
import { disablePushNotificationsForLogout } from "../lib/notifications";
import { MobileHeaderShrinkGuard } from "./MobileShell";
import { NotificationSettings } from "./NotificationSettings";
import { MuridThemeGuard, MuridThemeHeaderButton } from "./MuridTheme";

type MeResponse = {
  ok: true;
  user: { display_name?: string; name?: string; username: string; role: "guru" | "murid" };
};

// Kepala ruang murid bersama untuk Dashboard/Materi/Penugasan, Nilai
// Saya, dan Jurnal Belajar. Satu komponen ini menjaga brand, sapaan,
// notifikasi, tombol Keluar, header sticky, dan header menyusut tetap
// sama di semua halaman murid.
export function MuridHeader({ displayName: suppliedDisplayName, mobileTitle, mobileSubtitle }: { displayName?: string; mobileTitle?: string; mobileSubtitle?: string }) {
  const router = useRouter();
  const [fetchedDisplayName, setFetchedDisplayName] = useState<string | null>(null);
  const displayName = suppliedDisplayName ?? fetchedDisplayName ?? "Murid";

  useEffect(() => {
    if (suppliedDisplayName) return;
    let cancelled = false;
    void apiRequest<MeResponse>("/auth/me")
      .then((response) => {
        if (!cancelled) setFetchedDisplayName(response.user.display_name ?? response.user.name ?? "Murid");
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [suppliedDisplayName]);

  async function logout() {
    await disablePushNotificationsForLogout();
    await apiRequest("/auth/logout", { method: "POST" }).catch(() => undefined);
    router.replace("/login");
  }

  return (
    <>
      <header className="dashboard-header dashboard-header-murid mobile-sticky-header container">
        <div>
          <Link className="brand" href="/" aria-label="SIMAK beranda">
            <span className="brand-mark" aria-hidden="true">S</span>
            SIMAK
          </Link>
          <p className="eyebrow" style={{ marginTop: 28 }}>Ruang murid</p>
          <h1 className="dashboard-title"><span className="murid-header-title-desktop">Halo, {displayName}</span><span className="murid-header-title-mobile">{mobileTitle ?? `Halo, ${displayName}`}</span></h1>
          <p className="dashboard-subtitle"><span className="murid-header-subtitle-desktop">Ikuti langkah belajar Anda dari satu ruang yang terarah.</span><span className="murid-header-subtitle-mobile">{mobileSubtitle ?? "Ikuti langkah belajar Anda dari satu ruang yang terarah."}</span></p>
        </div>
        <MuridThemeHeaderButton />
        <div className="dashboard-actions">
          <NotificationSettings />
          <button type="button" onClick={() => void logout()} className="button button-secondary dashboard-logout-murid" aria-label="Keluar" title="Keluar">
            <svg className="dashboard-logout-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 17l5-5-5-5" />
              <path d="M15 12H3" />
              <path d="M21 19V5a2 2 0 0 0-2-2h-6" />
            </svg>
            <span className="dashboard-logout-label">Keluar</span>
          </button>
        </div>
      </header>
      <MobileHeaderShrinkGuard />
      <MuridThemeGuard />
    </>
  );
}
