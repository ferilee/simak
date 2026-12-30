"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { MuridBottomNav } from "../../../components/MuridBottomNav";
import { MuridHeader } from "../../../components/MuridHeader";
import { apiRequest } from "../../../lib/api";
import { avatarImagePath } from "../../../lib/avatar";
import { disablePushNotificationsForLogout } from "../../../lib/notifications";

type MeResponse = { ok: true; user: { display_name?: string; name?: string; username: string; role: "guru" | "murid" } };
type TodayResponse = {
  ok: true;
  data: {
    classes: { id: number; name: string; subject: string; academic_year: string }[];
    modules: { id: number; material_completed: boolean }[];
    assignments: { id: number; completed: boolean; locked: boolean; progress: string }[];
    avatar_slug: string | null;
    xp: { total: number; levelName: string } | null;
  };
};

export default function ProfilMuridPage() {
  const router = useRouter();
  const [name, setName] = useState("Murid");
  const [username, setUsername] = useState("");
  const [data, setData] = useState<TodayResponse["data"] | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const me = await apiRequest<MeResponse>("/auth/me");
        if (cancelled) return;
        setName(me.user.display_name ?? me.user.name ?? "Murid");
        setUsername(me.user.username);
        const today = await apiRequest<TodayResponse>("/murid/today");
        if (!cancelled) setData(today.data);
      } catch (error) {
        if (error instanceof Error && error.message === "Belum masuk.") router.replace("/login");
        else if (!cancelled) setMessage(error instanceof Error ? error.message : "Profil belum dapat dimuat.");
      }
    })();
    return () => { cancelled = true; };
  }, [router]);

  async function logout() {
    await disablePushNotificationsForLogout();
    await apiRequest("/auth/logout", { method: "POST" }).catch(() => undefined);
    router.replace("/login");
  }

  const modulesDone = data?.modules.filter((module) => module.material_completed).length ?? 0;
  const modulesTotal = data?.modules.length ?? 0;
  const assignmentsRunning = data?.assignments.filter((assignment) => !assignment.completed && !assignment.locked && ["belum", "draf", "terlambat"].includes(assignment.progress)).length ?? 0;
  const assignmentsDone = data?.assignments.filter((assignment) => assignment.completed || assignment.progress === "dinilai" || assignment.progress === "terkumpul").length ?? 0;
  const context = data?.classes.length
    ? data.classes.map((kelas) => `${kelas.name} · ${kelas.subject}`).join(" · ")
    : username;

  return (
    <main className="dashboard-shell mobile-shell murid-page-container murid-dark-mobile">
      <MuridHeader displayName={name} mobileTitle="Profil" mobileSubtitle="Akun dan progres belajarmu" />
      <div className="container mockup-page-content mockup-profile">
        {message ? <p className="dashboard-alert" role="alert">{message}</p> : null}
        <section className="mockup-profile-card">
          {data?.avatar_slug ? (
            <img src={avatarImagePath(data.avatar_slug)} alt="Avatar saya" width={72} height={72} />
          ) : (
            <span className="mockup-profile-avatar" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
          )}
          <div>
            <strong>{name}</strong>
            <span>{context}</span>
            {data?.xp ? <small>⭐ {data.xp.total} XP · Level {data.xp.levelName}</small> : null}
          </div>
        </section>

        <section className="mockup-profile-stats" aria-label="Statistik belajar">
          <article><strong>{modulesTotal ? `${modulesDone}/${modulesTotal}` : "0"}</strong><span>Materi tuntas</span></article>
          <article><strong>{assignmentsRunning}</strong><span>Tugas berjalan</span></article>
          <article><strong>{assignmentsDone}</strong><span>LKPD selesai</span></article>
        </section>

        <section className="mockup-settings" aria-label="Pengaturan">
          <h2>Pengaturan</h2>
          <nav className="mockup-profile-menu mockup-settings-card" aria-label="Menu pengaturan">
            <Link href="/murid?gabung=kelas"><span>＋</span><strong>Gabung kelas</strong><small>Masukkan kode gabung dari guru</small><b>›</b></Link>
            <Link href="/murid/nilai"><span>★</span><strong>Nilai saya</strong><small>Lihat nilai LKPD yang sudah terbit</small><b>›</b></Link>
            <Link href="/murid/jurnal"><span>✎</span><strong>Jurnal belajar</strong><small>Tulis dan baca refleksi belajarmu</small><b>›</b></Link>
            <Link href="/murid/notifikasi"><span>🔔</span><strong>Notifikasi</strong><small>Aktivasi perangkat dan pemberitahuan</small><b>›</b></Link>
            <button type="button" onClick={() => void logout()}><span>↪</span><strong>Keluar</strong><small>Keluar dari akun SIMAK ini</small><b>›</b></button>
          </nav>
        </section>
      </div>
      <MuridBottomNav active="profil" assignmentCount={assignmentsRunning} />
    </main>
  );
}
