"use client";

import Link from "next/link";
import { FormEvent, Suspense, useEffect, useState, type CSSProperties } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { apiRequest } from "../../lib/api";
import { decideBaruMarkers, readNilaiSayaBaseline } from "../../lib/nilai-saya";
import { quoteOfTheDay, salamForHour } from "../../lib/sapaan";
import { XP_EARN_WAYS, XP_INFO_NOTE, XP_INFO_TITLE, levelProgress, xpProgressLabel, type XpSummary } from "../../lib/xp";
import { avatarImagePath, priceLabel, stateLabel, type AvatarCatalogItem, type AvatarsResponse } from "../../lib/avatar";
import { allStepsDone, planAssignmentSteps, planReminderLevel, worksheetStatusFromProgress } from "../../lib/pengingat";
import { circleAriaLabel, initialPagerIndex, planCircle } from "../../lib/navigasi-tugas";
import { ARCHIVE_GROUP_NAME, MATERIAL_FILTERS, guidedGroupName, planGuidedMaterials, shouldShowHero, type GuidedModule, type GuidedMaterialsPlan, type MaterialFilter } from "../../lib/materi-terpandu";
import { glyphForGroup, paletteForGroup, readingMinutes } from "../../lib/kartu-materi";
import { assessmentStatusLabel, type HubData } from "../../lib/hub-murid";
import { kelasChip, progresChip, type MuridSectionChip } from "../../lib/beranda-murid";
import { muridTabFromSearch, type MuridHomeTab } from "../../lib/tab-murid";
import { submissionStatusLabel } from "../lib/labels";
import { Toast } from "../../components/Toast";
import { MuridHeader } from "../../components/MuridHeader";
import { Modal } from "../../components/Modal";
import { InstructionText } from "../../components/InstructionText";
import { MuridBottomNav, type MuridTab } from "../../components/MuridBottomNav";
import { DashboardSkeleton, MobileBottomSheet, MobileScrollMemory } from "../../components/MobileShell";

type ClassSummary = {
  id: number;
  name: string;
  subject: string;
  academic_year: string;
};

type ModuleSummary = {
  id: number;
  title: string;
  subject: string;
  // Kelompok materi mentah (modules.topic_group) — dasar pengelompokan
  // daftar materi terpandu (v1.0.65); null = belum berkelompok.
  topic_group: string | null;
  description: string | null;
  cover_key: string | null;
  status: "terbit";
  updated_at: string;
  // Penanda kunci berurutan dari server (aturan modul lib/rantai-
  // penugasan): terkunci hanya bila semua penugasan bermodul ini yang
  // menjadi sasaran murid terkunci; locked_by_title = penghambatnya.
  locked: boolean;
  locked_by_title: string | null;
  // Penanda tuntas per modul dari server (catatan baca_materi_tuntas
  // murid ini untuk modul ini) — dasar hero, progres kelompok, dan
  // arsip "Sudah tuntas" pada daftar materi terpandu.
  material_completed: boolean;
  // Statistik isi modul untuk baris meta kartu pastel ("7 blok ·
  // ±10 menit"): jumlah blok + jumlah kata (helper baca-wajar yang
  // sama dengan halaman materi); 0 = tidak ada angka yang ditampilkan.
  block_count: number;
  word_count: number;
};

// Bentuk masukan perencana daftar materi terpandu (lib/materi-
// terpandu): field payload di atas diterjemahkan sekali di sini,
// field gambar kartu (deskripsi + sampul) ikut terbawa apa adanya.
type MaterialCardData = {
  id: number;
  title: string;
  subject: string;
  description: string | null;
  cover_key: string | null;
  topicGroup: string | null;
  materialCompleted: boolean;
  locked: boolean;
  lockedByTitle: string | null;
  // Meta kartu pastel: jumlah blok + jumlah kata dari server, dan
  // updated_at baris modul (dasar urutan "Materi Terkini").
  block_count: number;
  word_count: number;
  updated_at: string;
};
type AssignmentSummary = {
  id: number;
  module_id: number | null;
  worksheet_id: number | null;
  title: string;
  instructions: string | null;
  ruas_quiz_url: string | null;
  work_mode?: "individu" | "kelompok";
  group?: {
    id: number;
    name: string;
    class_name: string;
    members: { id: number; name: string; username: string; avatar_slug: string | null; avatar_emoji: string | null }[];
  } | null;
  opens_at: string;
  due_at: string;
  progress: "belum_dibuka" | "belum" | "draf" | "terkumpul" | "dinilai" | "terlambat";
  // Bukti checklist kartu dari server: tuntas membaca modul penugasan
  // ini (catatan baca_materi_tuntas) dan exit ticket penugasan ini
  // sudah dikirim murid.
  material_completed: boolean;
  exit_ticket_submitted: boolean;
  // Rencana urutan + kunci berurutan dari server (lib/rantai-penugasan
  // di API): posisi pada urutan global daftar murid ini, label ATP
  // modul, kunci rantai, keadaan selesai, dan keadaan kunci beserta
  // judul penghambatnya. Klien hanya menggambar ulang field ini.
  position: number | null;
  atp_label: string | null;
  chain_key: string | null;
  completed: boolean;
  locked: boolean;
  locked_by_title: string | null;
};

// Strip aktivitas pekan berjalan dari GET /murid/today (dihitung
// server di lib/pekan-aktivitas API): tujuh hari Senin–Minggu WIB
// dengan penanda aktif per hari. BUKAN streak — tidak ada hitungan
// beruntun; hari kosong netral.
type WeekActivityDay = { date: string; weekday: string; active: boolean; isToday: boolean };
type WeekActivity = { days: WeekActivityDay[]; activeCount: number };

type TodayResponse = {
  ok: true;
  data: { classes: ClassSummary[]; modules: ModuleSummary[]; assignments: AssignmentSummary[]; has_viewed_material: boolean; needs_welcome: boolean; xp: XpSummary | null; week_activity: WeekActivity | null; avatar_slug: string | null };
};

type MeResponse = {
  ok: true;
  user: { display_name?: string; name?: string; username: string; role: "guru" | "murid" };
};

// Bentuk minimum endpoint Nilai Saya yang dibutuhkan titik penanda beranda:
// hanya id penugasan + waktu terbit tiap nilai.
type NilaiDotResponse = {
  ok: true;
  data: { grades: { assignment_id: number; graded_at: string }[] };
};

// Ringkasan hub beranda (Hub Murid Tahap 2): progres per rantai
// dari GET /murid/asesmen (status/skor asesmen tertempel di tiap
// rantai). XP tidak ikut di sini — kartu XP sidebar membaca
// ringkasan dari /murid/today seperti biasa.
type HubResponse = {
  ok: true;
  data: HubData;
};

export default function MuridPage() {
  const router = useRouter();
  const [user, setUser] = useState<MeResponse["user"] | null>(null);
  const [data, setData] = useState<TodayResponse["data"]>({ classes: [], modules: [], assignments: [], has_viewed_material: false, needs_welcome: false, xp: null, week_activity: null, avatar_slug: null });
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [xpInfoOpen, setXpInfoOpen] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [avatars, setAvatars] = useState<AvatarsResponse["data"] | null>(null);
  const [avatarError, setAvatarError] = useState("");
  const [avatarMessage, setAvatarMessage] = useState("");
  const [avatarBusy, setAvatarBusy] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [kelasListOpen, setKelasListOpen] = useState(false);
  const [hasNewGrades, setHasNewGrades] = useState(false);
  const [welcomeStep, setWelcomeStep] = useState(0);
  const [activeTab, setActiveTab] = useState<MuridTab>("dashboard");
  // Hub Tahap 2: null = belum termuat/gagal muat (rantai progres
  // tampil kosong); available:false dari server = jembatan RUAS
  // belum aktif. Keduanya tidak pernah menghalangi beranda.
  const [hub, setHub] = useState<HubData | null>(null);
  const studentStep = activeTab === "dashboard" ? 0 : activeTab === "materi" ? 1 : 2;
  const tabHeading = activeTab === "dashboard"
    ? { title: "Dashboard", description: "Lihat kelas dan progres belajar Anda" }
    : activeTab === "materi"
      ? { title: "Materi", description: "Baca materi yang diterbitkan" }
      : { title: "Penugasan", description: "Kerjakan aktivitas yang tersedia" };
  const displayName = user?.display_name ?? user?.name ?? "Murid";
  const completedModules = data.modules.filter((module) => module.material_completed).length;
  const completedAssignments = data.assignments.filter((assignment) => assignment.completed || assignment.progress === "dinilai").length;

  // Menutup sambutan (tombol "Mulai belajar", X, klik luar, Escape —
  // semuanya lewat onClose Modal) mencatat penanda ke server agar
  // tidak tampil lagi. Gagal catat tidak menghalangi penutupan; modal
  // paling-paling tampil sekali lagi pada kunjungan berikutnya.
  function dismissWelcome() {
    setWelcomeOpen(false);
    setData((current) => ({ ...current, needs_welcome: false }));
    void apiRequest("/murid/welcome/seen", { method: "POST" }).catch(() => undefined);
  }

  // Pemilih avatar: katalog + kepemilikan + saldo selalu segar dari
  // server saat modal dibuka (GET /murid/avatars). Sesudah tukar/pakai/
  // lepas berhasil, state lokal diperbarui di tempat — termasuk saldo
  // pada kartu XP beranda — tanpa memuat ulang halaman.
  async function openAvatarPicker() {
    setAvatarOpen(true);
    setAvatarMessage("");
    setAvatarError("");
    try {
      const response = await apiRequest<AvatarsResponse>("/murid/avatars");
      setAvatars(response.data);
    } catch {
      setAvatars(null);
      setAvatarError("Katalog avatar belum dapat dimuat. Coba lagi nanti.");
    }
  }

  async function redeemAvatar(item: AvatarCatalogItem) {
    setAvatarBusy(item.slug);
    setAvatarMessage("");
    try {
      const response = await apiRequest<{ ok: true; data: { slug: string; balance: number; owned: boolean } }>(
        `/murid/avatars/${item.slug}/redeem`,
        { method: "POST" },
      );
      setAvatars((current) => (current ? {
        ...current,
        balance: response.data.balance,
        catalog: current.catalog.map((entry) => (entry.slug === item.slug ? { ...entry, owned: true } : entry)),
      } : current));
      setData((current) => ({
        ...current,
        xp: current.xp ? { ...current.xp, balance: response.data.balance } : current.xp,
      }));
      setAvatarMessage(`${item.name} sekarang milikmu. Pasang lewat tombol Pakai.`);
    } catch (error) {
      setAvatarMessage(error instanceof Error ? error.message : "Avatar belum dapat ditukar.");
    } finally {
      setAvatarBusy(null);
    }
  }

  async function equipAvatar(item: AvatarCatalogItem) {
    setAvatarBusy(item.slug);
    setAvatarMessage("");
    try {
      await apiRequest(`/murid/avatars/${item.slug}/equip`, { method: "POST" });
      setAvatars((current) => (current ? {
        ...current,
        equipped_slug: item.slug,
        catalog: current.catalog.map((entry) => ({ ...entry, equipped: entry.slug === item.slug })),
      } : current));
      setData((current) => ({ ...current, avatar_slug: item.slug }));
      setAvatarMessage(`${item.name} terpasang.`);
    } catch (error) {
      setAvatarMessage(error instanceof Error ? error.message : "Avatar belum dapat dipasang.");
    } finally {
      setAvatarBusy(null);
    }
  }

  async function unequipAvatar() {
    setAvatarBusy("unequip");
    setAvatarMessage("");
    try {
      await apiRequest("/murid/avatars/unequip", { method: "POST" });
      setAvatars((current) => (current ? {
        ...current,
        equipped_slug: null,
        catalog: current.catalog.map((entry) => ({ ...entry, equipped: false })),
      } : current));
      setData((current) => ({ ...current, avatar_slug: null }));
      setAvatarMessage("Avatar dilepas.");
    } catch (error) {
      setAvatarMessage(error instanceof Error ? error.message : "Avatar belum dapat dilepas.");
    } finally {
      setAvatarBusy(null);
    }
  }
  // Pager penugasan: daftar tampil PERSIS dalam urutan global dari
  // server (rantai ATP + kunci berurutan) — klien tidak menyaring
  // tenggat dan tidak mengurutkan ulang, karena penugasan penghambat
  // yang sudah lewat tenggat pun harus tetap terjangkau lingkarannya
  // agar murid bisa menyelesaikannya dan membuka tugas berikutnya.
  // Pemisahan aktif/riwayat lama digantikan pager ini: tugas selesai
  // tetap dapat dibuka dari lingkarannya untuk dibaca ulang.
  const [pagerIndex, setPagerIndex] = useState<number | null>(null);
  const pagerAssignments = data.assignments;
  const defaultPagerIndex = initialPagerIndex(pagerAssignments);
  const currentPagerIndex = pagerAssignments.length === 0
    ? -1
    : Math.max(0, Math.min(pagerIndex ?? defaultPagerIndex, pagerAssignments.length - 1));
  const currentAssignment = currentPagerIndex >= 0 ? pagerAssignments[currentPagerIndex] : undefined;

  // Daftar materi TERPANDU (v1.0.65): rencana gambar dihitung murni
  // oleh lib/materi-terpandu dari daftar modul server — hero "Materi
  // berikutnya untukmu", pengelompokan per kelompok materi + progres,
  // arsip "Sudah tuntas", saringan, dan pencarian semuanya sisi klien
  // di atas data yang sudah dimuat. Urutan daftar dari server TIDAK
  // diubah dan keadaan per modul (tuntas/terkunci) TIDAK dihitung
  // ulang di sini — server satu-satunya sumber kebenaran.
  const [materialFilter, setMaterialFilter] = useState<MaterialFilter>("semua");
  const [materialQuery, setMaterialQuery] = useState("");
  const [archiveOpenOverride, setArchiveOpenOverride] = useState<boolean | null>(null);
  const materialInputs: MaterialCardData[] = data.modules.map((module) => ({
    id: module.id,
    title: module.title,
    subject: module.subject,
    description: module.description,
    cover_key: module.cover_key,
    topicGroup: module.topic_group,
    materialCompleted: module.material_completed,
    locked: module.locked,
    lockedByTitle: module.locked_by_title,
    block_count: module.block_count,
    word_count: module.word_count,
    updated_at: module.updated_at,
  }));
  const guidedPlan = planGuidedMaterials(materialInputs, materialFilter, materialQuery);
  const archiveOpen = archiveOpenOverride ?? guidedPlan.archiveOpenByDefault;

  // Tampilan ringkas tab Materi (kartu pastel): bawaan hanya "Materi
  // Terkini" — tiga modul paling baru — dan daftar lengkap (saringan,
  // pencarian, hero, kelompok, arsip) baru tampil sesudah murid
  // mengetuk "Lihat semua". Tiga terkini diambil dari rencana terpandu
  // TANPA saringan/kata cari (keadaan bawaan), digabung dari bagian
  // kelompok + arsip + hero, didedupe per id, lalu diurut updated_at
  // menurun: modul yang paling baru diterbitkan/diperbarui di atas.
  const [materialsExpanded, setMaterialsExpanded] = useState(false);
  const [selectedModule, setSelectedModule] = useState<GuidedModule<MaterialCardData> | null>(null);
  const [selectedAssignment, setSelectedAssignment] = useState<AssignmentSummary | null>(null);
  const recentModules = (() => {
    const recentPlan = planGuidedMaterials(materialInputs, "semua", "");
    const byId = new Map<number, GuidedModule<MaterialCardData>>();
    if (recentPlan.hero) byId.set(recentPlan.hero.id, recentPlan.hero);
    for (const section of recentPlan.groups) {
      for (const module of section.modules) byId.set(module.id, module);
    }
    for (const module of recentPlan.archive) byId.set(module.id, module);
    return [...byId.values()]
      .sort((a, b) => (a.updated_at < b.updated_at ? 1 : a.updated_at > b.updated_at ? -1 : 0))
      .slice(0, 3);
  })();

  // Chip status kepala kartu bagian beranda (calon v1.0.74,
  // lib/beranda-murid): diturunkan dari data yang sudah dimuat tiap
  // bagian itu sendiri — tanpa panggilan data baru.
  const allGuidedModules = (() => {
    const plan = planGuidedMaterials(materialInputs, "semua", "");
    const byId = new Map<number, GuidedModule<MaterialCardData>>();
    if (plan.hero) byId.set(plan.hero.id, plan.hero);
    for (const section of plan.groups) for (const module of section.modules) byId.set(module.id, module);
    for (const module of plan.archive) byId.set(module.id, module);
    return [...byId.values()];
  })();
  const nearestAssignments = data.assignments
    .filter((assignment) => !assignment.completed && !assignment.locked && ["belum", "draf", "terlambat"].includes(assignment.progress))
    .sort((a, b) => a.due_at.localeCompare(b.due_at));
  const nextAssignment = nearestAssignments[0] ?? null;
  const nextModule = allGuidedModules.find((module) => !module.locked && !module.materialCompleted) ?? null;
  const berandaProgress = data.assignments.length > 0
    ? Math.round((completedAssignments / data.assignments.length) * 100)
    : data.modules.length > 0
      ? Math.round((completedModules / data.modules.length) * 100)
      : 0;
  const kelasSectionChip = kelasChip(data.classes.length);
  const progresSectionChip = progresChip(data.xp?.total ?? null);
  // Progres level kasat di kartu Progres belajar (Fitur Kilau Murid):
  // pecahan + kalimat sisa dari total server lewat helper murni
  // lib/xp — kartu ini yang terlihat di HP, tempat kartu XP sidebar
  // desktop tidak tampil.
  const homeLevel = data.xp ? levelProgress(data.xp.total) : null;

  // Mengganti saringan/kata cari membatalkan timpaan buka-tutup arsip:
  // keterbukaan arsip kembali mengikuti bawaan rencana (saringan
  // "tuntas" atau pencarian yang berbuah di arsip membukanya).
  function changeMaterialFilter(next: MaterialFilter) {
    setMaterialFilter(next);
    setArchiveOpenOverride(null);
  }

  function changeMaterialQuery(next: string) {
    setMaterialQuery(next);
    setArchiveOpenOverride(null);
  }

  async function load() {
    try {
      const me = await apiRequest<MeResponse>("/auth/me");
      setUser(me.user);
      if (me.user.role !== "murid") {
        setMessage("Akun ini berperan sebagai guru. Keluar dahulu lalu masuk dengan akun murid.");
        return;
      }
      const today = await apiRequest<TodayResponse>("/murid/today");
      setData(today.data);
      // Ringkasan hub (progres per rantai) dimuat menyusul dan
      // gagal-lembut: kegagalannya hanya mengosongkan rantai progres.
      void apiRequest<HubResponse>("/murid/asesmen")
        .then((response) => setHub(response.data))
        .catch(() => setHub(null));
      // Sambutan pertama: server yang memutuskan (penanda welcomed_at),
      // jadi modal ini tampil tepat sekali untuk akun ini di perangkat
      // mana pun.
      if (today.data.needs_welcome) setWelcomeOpen(true);
      setJoinOpen(today.data.classes.length === 0);
      // Titik penanda "ada nilai baru" untuk tautan Nilai Saya: satu
      // pengambilan ringan, baseline kunjungan terakhir hanya DIBACA di
      // sini (tidak pernah dimajukan — itu hak halaman Nilai Saya, supaya
      // titik tidak padam sebelum murid benar-benar membukanya). Gagal
      // ambil → tautan tetap tampil tanpa titik, tanpa pesan apa pun.
      void apiRequest<NilaiDotResponse>("/murid/nilai")
        .then((response) => {
          const decision = decideBaruMarkers(response.data.grades, readNilaiSayaBaseline(), new Date());
          setHasNewGrades(decision.baruIds.size > 0);
        })
        .catch(() => undefined);
    } catch (error) {
      if (error instanceof Error && error.message === "Belum masuk.") {
        router.replace("/login");
        return;
      }
      setMessage(error instanceof Error ? error.message : "Data belum dapat dimuat.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("gabung") === "kelas") setJoinOpen(true);
    void load();
    if (window.matchMedia("(max-width: 760px)").matches) setMaterialsExpanded(true);
  }, []);

  async function joinClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setJoining(true);
    setMessage("");
    try {
      await apiRequest("/classes/join", {
        method: "POST",
        body: JSON.stringify({ joinCode }),
      });
      setJoinCode("");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Kelas belum dapat diikuti.");
    } finally {
      setJoining(false);
    }
  }

  if (loading) return <DashboardSkeleton label="Memuat ruang murid..." />;

  return (
    <main className="dashboard-shell mobile-shell murid-dark-mobile">
      <MuridHeader
        displayName={displayName}
        mobileTitle={activeTab === "dashboard" ? `Halo, ${displayName}` : activeTab === "materi" ? "Materi" : "Tugas"}
        mobileSubtitle={activeTab === "dashboard"
          ? data.classes.length > 0 ? `${data.classes[0].name} · ${data.classes[0].subject}` : "Ruang belajar SIMAK"
          : activeTab === "materi" ? "Baca materi, lalu kerjakan LKPD-nya" : "Tugas minggu ini dan tenggat terdekat"}
      />

      {message ? <Toast message={message} onDismiss={() => setMessage("")} /> : null}

      <Modal
        open={welcomeOpen}
        title={welcomeStep === 0 ? `${salamForHour(new Date().getHours())}, ${displayName}!` : welcomeStep === 1 ? "Tiga langkah belajar di SIMAK" : "Progres belajar Anda"}
        subtitle={welcomeStep === 0 ? "Selamat datang di SIMAK — ruang belajarmu" : `Bagian ${welcomeStep + 1} dari 3`}
        onClose={dismissWelcome}
        footer={(
          <>
            <div className="welcome-progress" aria-label={`Bagian ${welcomeStep + 1} dari 3`}>
              {[0, 1, 2].map((step) => <span key={step} className={step === welcomeStep ? "is-active" : step < welcomeStep ? "is-complete" : ""} />)}
            </div>
            <div className="welcome-actions">
              {welcomeStep > 0 ? <button type="button" className="button button-secondary" onClick={() => setWelcomeStep((step) => step - 1)}>Kembali</button> : null}
              {welcomeStep < 2 ? (
                <button type="button" className="button button-primary" onClick={() => setWelcomeStep((step) => step + 1)}>Lanjutkan</button>
              ) : (
                <button type="button" className="button button-primary" onClick={dismissWelcome}>Mulai belajar</button>
              )}
            </div>
          </>
        )}
      >
        <div className="welcome-wizard-content">
          {welcomeStep === 0 ? (
            <>
              <p>Senang kamu ada di sini. Di SIMAK kamu membaca materi dari gurumu, mengerjakan LKPD bersama kelompokmu, dan melihat nilaimu bertumbuh — semua dalam satu tempat.</p>
              <blockquote className="welcome-quote">{quoteOfTheDay(new Date())}</blockquote>
            </>
          ) : null}
          {welcomeStep === 1 ? (
            <ol className="welcome-steps">
              <li><strong>Baca materi</strong> sampai tuntas — daftar isi di bagian atas materi membantumu melompat antar bagian.</li>
              <li><strong>Kerjakan LKPD lewat menu Penugasan</strong> — jawabanmu tercatat bersama kelompokmu.</li>
              <li><strong>Isi exit ticket</strong> sesudahnya — ceritakan kesan dan kesulitanmu supaya gurumu tahu cara membantumu.</li>
            </ol>
          ) : null}
          {welcomeStep === 2 ? (
            <div className="welcome-progress-summary">
              <p>Berikut kondisi ruang belajarmu saat ini. Kamu bisa melanjutkan kapan saja dari menu di bawah.</p>
              <div className="welcome-progress-grid">
                <div><strong>{data.classes.length}</strong><span>Kelas aktif</span></div>
                <div><strong>{completedModules}/{data.modules.length}</strong><span>Materi tuntas</span></div>
                <div><strong>{completedAssignments}/{data.assignments.length}</strong><span>Penugasan selesai</span></div>
              </div>
              {data.classes.length === 0 && data.modules.length === 0 && data.assignments.length === 0 ? <p className="content-muted">Belum ada progres. Mari mulai dengan bergabung ke kelas dari Dashboard.</p> : null}
            </div>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={avatarOpen}
        title="Avatar saya"
        subtitle="Tukar poin XP untuk membuka avatar baru, lalu pasang yang kamu suka."
        onClose={() => setAvatarOpen(false)}
      >
        {avatarError ? <p className="avatar-error">{avatarError}</p> : null}
        {!avatars && !avatarError ? <p>Memuat katalog avatar...</p> : null}
        {avatars ? (
          <>
            <p className="avatar-balance">Saldo tukar kamu: <strong>{avatars.balance} XP</strong></p>
            <div className="avatar-grid">
              {avatars.catalog.map((item) => {
                const kurang = item.price - avatars.balance;
                return (
                  <article key={item.slug} className={`avatar-card${item.equipped ? " is-equipped" : ""}`}>
                    <img className="avatar-card-img" src={item.image_url} alt={item.name} width={72} height={72} />
                    <strong>{item.name}</strong>
                    <span className="avatar-card-state">{stateLabel(item)}</span>
                    {item.equipped ? (
                      <button type="button" className="button button-secondary" disabled>Terpasang</button>
                    ) : item.owned ? (
                      <button type="button" className="button" disabled={avatarBusy !== null} onClick={() => void equipAvatar(item)}>
                        Pakai
                      </button>
                    ) : kurang > 0 ? (
                      <button type="button" className="button button-secondary" disabled>Kurang {kurang} XP</button>
                    ) : (
                      <button type="button" className="button" disabled={avatarBusy !== null} onClick={() => void redeemAvatar(item)}>
                        {item.price === 0 ? "Ambil Gratis" : `Tukar ${priceLabel(item.price)}`}
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
            {avatars.equipped_slug ? (
              <button type="button" className="button button-secondary avatar-unequip" disabled={avatarBusy !== null} onClick={() => void unequipAvatar()}>
                Lepas Avatar
              </button>
            ) : null}
            {avatarMessage ? <p className="avatar-note" role="status">{avatarMessage}</p> : null}
          </>
        ) : null}
      </Modal>

      <div className="container murid-app-shell wizard-theme-murid">
        <aside className="wizard-sidebar murid-profile-sidebar" aria-label="Profil ruang murid">
          <div className="wizard-profile">
            <span className="wizard-avatar">{displayName.slice(0, 1).toUpperCase()}</span>
            <div>
              <strong>{displayName}</strong>
              <span>Ruang murid</span>
            </div>
          </div>
          {data.xp ? (
            <section className="xp-card" aria-label="Poin XP saya">
              <button
                type="button"
                className="xp-info-button"
                aria-label="Info cara mendapat XP"
                aria-expanded={xpInfoOpen}
                onClick={() => setXpInfoOpen((open) => !open)}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
                  <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
                  <path d="M12 11v5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  <circle cx="12" cy="8" r="1.4" fill="currentColor" />
                </svg>
              </button>
              {xpInfoOpen ? (
                <>
                  <div className="xp-info-backdrop" onClick={() => setXpInfoOpen(false)} aria-hidden="true" />
                  <div className="xp-info-popover" role="dialog" aria-label={XP_INFO_TITLE}>
                    <div className="xp-info-popover-head">
                      <strong>{XP_INFO_TITLE}</strong>
                      <button type="button" className="xp-info-close" aria-label="Tutup info XP" onClick={() => setXpInfoOpen(false)}>×</button>
                    </div>
                    <ul className="xp-info-list">
                      {XP_EARN_WAYS.map((way) => (
                        <li key={way.event}>
                          <span>{way.label}</span>
                          <strong>+{way.points} XP</strong>
                        </li>
                      ))}
                    </ul>
                    <p className="xp-info-note">{XP_INFO_NOTE}</p>
                  </div>
                </>
              ) : null}
              <div className="xp-card-top">
                {data.avatar_slug ? (
                  <img
                    className="xp-card-avatar"
                    src={avatarImagePath(data.avatar_slug)}
                    alt="Avatar saya"
                    width={52}
                    height={52}
                  />
                ) : null}
                <div className="xp-card-headings">
                  <div className="xp-card-head">
                    <span aria-hidden="true">⭐</span>
                    <strong>{data.xp.total} XP</strong>
                  </div>
                  <span className="xp-card-level">{data.xp.levelName}</span>
                </div>
              </div>
              <div
                className="xp-progress-track"
                role="progressbar"
                aria-valuenow={data.xp.progressPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`Kemajuan menuju level berikutnya: ${data.xp.progressPct}%`}
              >
                <div className="xp-progress-fill" style={{ width: `${data.xp.progressPct}%` }} />
              </div>
              <span className="xp-card-note">{xpProgressLabel(data.xp)}</span>
              <span className="xp-card-balance">Saldo tukar: {data.xp.balance} XP</span>
              <button type="button" className="button button-secondary xp-card-button" onClick={() => void openAvatarPicker()}>
                Ganti Avatar
              </button>
            </section>
          ) : null}
          <nav className="murid-desktop-nav" aria-label="Menu ruang murid">
            <Link className={activeTab === "dashboard" ? "is-active" : ""} aria-current={activeTab === "dashboard" ? "page" : undefined} href="/murid">Dashboard</Link>
            <Link className={activeTab === "materi" ? "is-active" : ""} aria-current={activeTab === "materi" ? "page" : undefined} href="/murid?tab=materi">Materi</Link>
            <Link className={activeTab === "penugasan" ? "is-active" : ""} aria-current={activeTab === "penugasan" ? "page" : undefined} href="/murid?tab=penugasan">Penugasan</Link>
            <Link className={activeTab === "nilai" ? "is-active" : ""} aria-current={activeTab === "nilai" ? "page" : undefined} href="/murid/nilai">Nilai saya</Link>
            <Link className={activeTab === "jurnal" ? "is-active" : ""} aria-current={activeTab === "jurnal" ? "page" : undefined} href="/murid/jurnal">Jurnal belajar</Link>
          </nav>
          <Link href="/murid/nilai" className="content-card content-link" style={{ marginTop: 16 }}>
            <strong style={{ display: "flex", alignItems: "center", gap: 8 }}>
              Nilai Saya
              {hasNewGrades ? <span aria-label="Ada nilai baru" title="Ada nilai baru" style={{ width: 10, height: 10, borderRadius: "50%", background: "#d92d20", display: "inline-block", flexShrink: 0 }} /> : null}
            </strong>
            <span className="content-muted">Lihat semua nilai LKPD yang sudah terbit.</span>
            <span className="content-action">Buka nilai →</span>
          </Link>
          <p className="wizard-side-note">Selesaikan langkah belajar sesuai kebutuhan Anda. Anda dapat berpindah langkah kapan saja.</p>
        </aside>

        <section className="wizard-main murid-tab-main" aria-label="Isi ruang murid">
          <div className="wizard-main-heading">
            <div>
              <p className="eyebrow">Ruang murid</p>
              <h2>{tabHeading.title}</h2>
              <p>{tabHeading.description}.</p>
            </div>
            <span className="wizard-role-chip">Murid</span>
          </div>

          {studentStep === 0 ? (
            <div className="wizard-step-content">
              <div className="mockup-beranda">
                <section className="mockup-continue-card">
                  <span className="mockup-continue-label">Lanjutkan belajar</span>
                  {nextAssignment ? (
                    <>
                      <strong>{nextAssignment.title}</strong>
                      <span>{nextAssignment.atp_label ?? "Tugas berikutnya"} · Batas {formatDate(nextAssignment.due_at)}</span>
                      <div className="mockup-progress-track" role="progressbar" aria-valuenow={berandaProgress} aria-valuemin={0} aria-valuemax={100} aria-label={`Progres belajar ${berandaProgress}%`}>
                        <span style={{ width: `${berandaProgress}%` }} />
                      </div>
                      <small>{berandaProgress}% tugas selesai</small>
                      <Link href={`/murid/assignments/${nextAssignment.id}`} className="mockup-continue-button">Mulai LKPD</Link>
                    </>
                  ) : nextModule ? (
                    <>
                      <strong>{nextModule.title}</strong>
                      <span>{nextModule.atpLabel ?? nextModule.subject} · {nextModule.description ?? "Materi berikutnya untukmu"}</span>
                      <div className="mockup-progress-track" role="progressbar" aria-valuenow={berandaProgress} aria-valuemin={0} aria-valuemax={100} aria-label={`Progres materi ${berandaProgress}%`}>
                        <span style={{ width: `${berandaProgress}%` }} />
                      </div>
                      <small>{berandaProgress}% materi tuntas</small>
                      <Link href={`/murid/modules/${nextModule.id}`} className="mockup-continue-button">Baca materi</Link>
                    </>
                  ) : (
                    <>
                      <strong>Belum ada yang berjalan</strong>
                      <span>Materi dan tugas dari gurumu akan tampil di sini.</span>
                    </>
                  )}
                </section>

                <section id="gabung-kelas" className="murid-join-mobile" aria-label="Kelas saya">
                  <div>
                    <strong>Kelas saya</strong>
                    <span>{data.classes.length ? data.classes.map((kelas) => `${kelas.name} · ${kelas.subject}`).join(" · ") : "Belum ada kelas"}</span>
                  </div>
                  {!joinOpen ? <button type="button" onClick={() => setJoinOpen(true)}>+ Gabung kelas</button> : null}
                  {joinOpen ? (
                    <form onSubmit={joinClass} className="murid-join-mobile-form">
                      <label htmlFor="join-code-mobile">Kode gabung dari guru</label>
                      <div>
                        <input id="join-code-mobile" value={joinCode} onChange={(event) => setJoinCode(event.target.value.toUpperCase())} placeholder="Masukkan kode kelas" maxLength={12} required />
                        <button type="submit" disabled={joining}>{joining ? "..." : "Gabung"}</button>
                      </div>
                      <button type="button" className="murid-join-mobile-close" onClick={() => setJoinOpen(false)}>Tutup</button>
                    </form>
                  ) : null}
                </section>

                <div className="mockup-section-head">
                  <h3>Materi untukmu</h3>
                  <span>Geser menyamping</span>
                </div>
                {allGuidedModules.length > 0 ? (
                  <div className="content-list mobile-snap-row mockup-material-rail">
                    {allGuidedModules.slice(0, 8).map((module) => (
                      <GuidedModuleCard key={module.id} module={module} inArchive={module.materialCompleted} onSelect={setSelectedModule} />
                    ))}
                  </div>
                ) : <p className="empty-state">Belum ada materi terbit untuk kelas Anda.</p>}

                <div className="mockup-section-head">
                  <h3>Tugas terdekat</h3>
                  <Link href="/murid?tab=penugasan">Lihat semua ›</Link>
                </div>
                {nearestAssignments.length > 0 ? (
                  <div className="content-list">
                    {nearestAssignments.slice(0, 2).map((assignment) => (
                      <AssignmentCard key={assignment.id} assignment={assignment} onSelect={setSelectedAssignment} />
                    ))}
                  </div>
                ) : <p className="empty-state">Tidak ada tugas yang sedang menunggu. Kerja bagus!</p>}
                <p className="mockup-updated-note">Terakhir diperbarui dari data SIMAK akunmu.</p>
              </div>

              <section className="murid-home-card murid-home-card--kelas">
                <div className="kelas-ringkas-bar">
                  <span className="murid-home-card-icon murid-home-card-icon--kelas" aria-hidden="true">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
                  </span>
                  {data.classes.length > 0 ? (
                    <button
                      type="button"
                      className="kelas-ringkas-toggle"
                      aria-expanded={kelasListOpen}
                      aria-controls="kelas-ringkas-list"
                      onClick={() => setKelasListOpen(!kelasListOpen)}
                    >
                      <h3>Kelas saya</h3>
                      <span className="kelas-ringkas-summary">
                        {data.classes.length === 1
                          ? `${data.classes[0].name} · ${data.classes[0].subject}`
                          : `${data.classes.length} kelas aktif`}
                      </span>
                      <span className="kelas-ringkas-chevron" aria-hidden="true">{kelasListOpen ? "▾" : "▸"}</span>
                    </button>
                  ) : (
                    <div className="kelas-ringkas-toggle kelas-ringkas-toggle--static">
                      <h3>Kelas saya</h3>
                      <span className="kelas-ringkas-summary">Belum ada kelas</span>
                    </div>
                  )}
                  <div className="murid-home-card-side kelas-ringkas-side">
                    <MuridSectionChipPill chip={kelasSectionChip} />
                    {!joinOpen ? (
                      <button type="button" className="button button-secondary join-class-trigger kelas-ringkas-join" onClick={() => setJoinOpen(true)}>
                        + Gabung kelas
                      </button>
                    ) : null}
                  </div>
                </div>
                {joinOpen ? (
                  <form onSubmit={joinClass} className="join-panel wizard-join-panel">
                    <label htmlFor="join-code">Gabung kelas</label>
                    <div className="join-row">
                      <input
                        id="join-code"
                        value={joinCode}
                        onChange={(event) => setJoinCode(event.target.value.toUpperCase())}
                        placeholder="Masukkan kode kelas"
                        maxLength={12}
                        required
                        className="dashboard-input"
                      />
                      <button type="submit" disabled={joining} className="button">
                        {joining ? "..." : "Gabung"}
                      </button>
                    </div>
                    <button type="button" className="button button-secondary join-class-close" onClick={() => setJoinOpen(false)}>
                      Tutup
                    </button>
                  </form>
                ) : null}
                {data.classes.length === 0 ? (
                  <p className="empty-state">Belum ada kelas. Masukkan kode kelas dari guru untuk bergabung.</p>
                ) : kelasListOpen ? (
                  <ul className="kelas-ringkas-list" id="kelas-ringkas-list">
                    {data.classes.map((kelas) => (
                      <li key={kelas.id} className="kelas-ringkas-item">
                        <strong>{kelas.name}</strong>
                        <span>{kelas.subject} · {kelas.academic_year}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>

              <section className="murid-home-card murid-home-card--progres">
                <div className="murid-home-card-head">
                  <span className="murid-home-card-icon murid-home-card-icon--progres" aria-hidden="true">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17" /><polyline points="16 7 22 7 22 13" /></svg>
                  </span>
                  <div className="murid-home-card-titles">
                    <h3>Progres belajar</h3>
                    <span>{hub ? `${hub.progress.length} rangkaian materi` : "Memuat progres..."}</span>
                  </div>
                  <div className="murid-home-card-side">
                    <MuridSectionChipPill chip={progresSectionChip} />
                  </div>
                </div>
                {data.xp && homeLevel ? (
                  <div className="murid-home-xp">
                    <div className="murid-home-xp-head">
                      <strong>⭐ {data.xp.total} XP</strong>
                      <span className="murid-home-xp-level">Level {data.xp.levelName}</span>
                    </div>
                    {homeLevel.isTopLevel ? (
                      <span className="murid-home-xp-note">🏆 {homeLevel.label}</span>
                    ) : (
                      <>
                        <div
                          className="xp-progress-track"
                          role="progressbar"
                          aria-valuenow={Math.round(homeLevel.fraction * 100)}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label={`Kemajuan menuju level ${homeLevel.nextLevelName}: ${Math.round(homeLevel.fraction * 100)}%`}
                        >
                          <div className="xp-progress-fill" style={{ width: `${homeLevel.fraction * 100}%` }} />
                        </div>
                        <span className="murid-home-xp-note">{homeLevel.label}</span>
                      </>
                    )}
                  </div>
                ) : null}
                {data.week_activity ? (
                  <div className="murid-week-strip">
                    <div className="murid-week-strip-head">
                      <span className="murid-week-strip-title">Aktivitas minggu ini</span>
                      <span className="content-muted">{data.week_activity.activeCount} dari 7 hari</span>
                    </div>
                    <div className="murid-week-strip-days">
                      {data.week_activity.days.map((day) => (
                        <span
                          key={day.date}
                          className={`murid-week-day${day.active ? " is-active" : ""}${day.isToday ? " is-today" : ""}`}
                          aria-label={`${day.weekday} ${day.date}${day.active ? ", ada aktivitas belajar" : ""}${day.isToday ? ", hari ini" : ""}`}
                        >
                          <span className="murid-week-day-dot" aria-hidden="true">{day.active ? "✓" : ""}</span>
                          <span className="murid-week-day-label">{day.weekday}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}
                {!hub || hub.progress.length === 0 ? (
                  <p className="empty-state">Belum ada rangkaian materi yang berjalan. Progres belajarmu tampil di sini mengikuti penugasan dari gurumu.</p>
                ) : (
                  <div className="content-list">
                    {hub.progress.map((chain) => (
                      <article key={chain.chain_key} className="content-card">
                        <span className="content-label">{chain.subject}</span>
                        <strong>{chain.topic_group}</strong>
                        <div
                          className="material-progress-track"
                          role="progressbar"
                          aria-valuenow={chain.materials_pct}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label={`Progres materi ${chain.topic_group}: ${chain.materials_completed} dari ${chain.materials_total} tuntas`}
                        >
                          <div className="material-progress-fill" style={{ width: `${chain.materials_pct}%` }} />
                        </div>
                        <ul className="progres-poin">
                          <li className="progres-poin-item">
                            <span className="progres-poin-label">Materi</span>
                            <span className="progres-poin-value">{chain.materials_completed} dari {chain.materials_total} tuntas</span>
                          </li>
                          <li className="progres-poin-item">
                            <span className="progres-poin-label">LKPD</span>
                            <span className="progres-poin-value">{chain.lkpd_submitted} dari {chain.lkpd_total} terkumpul</span>
                          </li>
                          <li className="progres-poin-item">
                            <span className="progres-poin-label">LKPD dinilai</span>
                            <span className="progres-poin-value">{chain.lkpd_graded}</span>
                          </li>
                          {chain.assessment ? (
                            <li className="progres-poin-item">
                              <span className="progres-poin-label">Asesmen RUAS</span>
                              <span className="progres-poin-value">
                                {chain.assessment.title ?? `Topik #${chain.assessment.topic_id}`}
                                {chain.assessment.status ? ` · ${assessmentStatusLabel(chain.assessment.status)}` : ""}
                                {chain.assessment.score !== null ? ` · Skor ${chain.assessment.score}` : ""}
                              </span>
                            </li>
                          ) : null}
                        </ul>
                      </article>
                    ))}
                  </div>
                )}
              </section>

            </div>
          ) : null}

          {studentStep === 2 ? (
            <section className="wizard-step-content">
              <div className="dashboard-section-heading">
                <h3>Tugas minggu ini</h3>
                <span>{pagerAssignments.length} tugas</span>
              </div>
              <div className="mockup-tugas-list content-list">
                {pagerAssignments.map((assignment) => assignment.locked ? (
                  <LockedAssignmentCard key={assignment.id} assignment={assignment} onSelect={setSelectedAssignment} />
                ) : (
                  <AssignmentCard key={assignment.id} assignment={assignment} onSelect={setSelectedAssignment} />
                ))}
              </div>
              {currentAssignment ? (
                <>
                  {currentAssignment.locked ? (
                    <LockedAssignmentCard assignment={currentAssignment} onSelect={setSelectedAssignment} />
                  ) : (
                    <AssignmentCard assignment={currentAssignment} onSelect={setSelectedAssignment} />
                  )}
                  {pagerAssignments.length > 1 ? (
                    <nav className="assignment-pager" aria-label="Navigasi tugas">
                      {pagerAssignments.map((assignment, index) => {
                        const circle = planCircle(assignment, index === currentPagerIndex);
                        const position = assignment.position ?? index + 1;
                        return (
                          <button
                            key={assignment.id}
                            type="button"
                            className={`assignment-pager-dot tone-${circle.tone}${circle.current ? " is-current" : ""}`}
                            onClick={() => setPagerIndex(index)}
                            aria-label={circleAriaLabel(position, assignment.title, assignment)}
                            aria-current={circle.current ? "true" : undefined}
                            title={assignment.title}
                          >
                            {circle.glyph === "check" ? "✓" : circle.glyph === "lock" ? "🔒" : position}
                          </button>
                        );
                      })}
                    </nav>
                  ) : null}
                </>
              ) : <p className="empty-state">Belum ada penugasan untuk kelas Anda.</p>}
            </section>
          ) : null}

          {studentStep === 1 ? (
            <section className="wizard-step-content">
              <div className="dashboard-section-heading">
                <h3>Materi terbit</h3>
                <span>{data.modules.length} materi</span>
              </div>
              {data.modules.length === 0 ? (
                <p className="empty-state">Belum ada materi terbit untuk kelas Anda.</p>
              ) : !materialsExpanded ? (
                <div className="mcard-recent">
                  <div className="mcard-recent-head">
                    <h4>Materi Terkini</h4>
                    {guidedPlan.totalCount > 3 ? (
                      <button type="button" className="mcard-view-all" onClick={() => setMaterialsExpanded(true)}>
                        Lihat semua ›
                      </button>
                    ) : null}
                  </div>
                  <div className="content-list mobile-snap-row">
                    {recentModules.map((module) => (
                      <GuidedModuleCard key={module.id} module={module} inArchive={module.materialCompleted} onSelect={setSelectedModule} />
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  <button type="button" className="mcard-show-less" onClick={() => setMaterialsExpanded(false)}>
                    ‹ Tampilkan lebih sedikit
                  </button>
                  <div className="material-controls">
                    <div className="material-filter-chips" role="group" aria-label="Saring materi menurut ketuntasan">
                      {MATERIAL_FILTERS.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          className={`material-filter-chip${materialFilter === item.key ? " is-active" : ""}`}
                          aria-pressed={materialFilter === item.key}
                          onClick={() => changeMaterialFilter(item.key)}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                    <input
                      type="search"
                      className="dashboard-input material-search"
                      value={materialQuery}
                      onChange={(event) => changeMaterialQuery(event.target.value)}
                      placeholder="Cari judul materi…"
                      aria-label="Cari judul materi"
                    />
                  </div>

                  {shouldShowHero(guidedPlan, materialFilter, materialQuery) ? (
                    <MaterialHero plan={guidedPlan} />
                  ) : null}

                  {guidedPlan.visibleTotal === 0 ? (
                    <p className="empty-state">
                      {materialQuery.trim()
                        ? `Tidak ada materi yang cocok dengan “${materialQuery.trim()}”. Coba kata kunci lain atau longgarkan saringannya.`
                        : "Tidak ada materi pada saringan ini. Coba saringan lain di atas."}
                    </p>
                  ) : (
                    <>
                      {guidedPlan.groups.map((section) => {
                        const progressPct = section.totalCount === 0 ? 0 : Math.round((section.completedCount / section.totalCount) * 100);
                        return (
                          <div key={section.key} className="material-group">
                            <div className="material-group-head">
                              <h4>{section.groupName}</h4>
                              <span>{section.completedCount} dari {section.totalCount} tuntas</span>
                            </div>
                            <div
                              className="material-progress-track"
                              role="progressbar"
                              aria-valuenow={progressPct}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-label={`Progres kelompok ${section.groupName}: ${section.completedCount} dari ${section.totalCount} tuntas`}
                            >
                              <div className="material-progress-fill" style={{ width: `${progressPct}%` }} />
                            </div>
                            <div className="content-list">
                              {section.modules.map((module) => (
                                <GuidedModuleCard key={module.id} module={module} onSelect={setSelectedModule} />
                              ))}
                            </div>
                          </div>
                        );
                      })}

                      {materialFilter !== "belum" && guidedPlan.archiveTotal > 0 && (guidedPlan.archive.length > 0 || !materialQuery.trim()) ? (
                        <div className="material-archive">
                          <button
                            type="button"
                            className="material-archive-toggle"
                            aria-expanded={archiveOpen}
                            onClick={() => setArchiveOpenOverride(!archiveOpen)}
                          >
                            <span>Sudah tuntas ({guidedPlan.archiveTotal})</span>
                            <span aria-hidden="true">{archiveOpen ? "▾" : "▸"}</span>
                          </button>
                          {archiveOpen ? (
                            <div className="content-list">
                              {guidedPlan.archive.map((module) => (
                                <GuidedModuleCard key={module.id} module={module} inArchive onSelect={setSelectedModule} />
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </>
                  )}
                </>
              )}
            </section>
          ) : null}

        </section>
      </div>
      <MobileBottomSheet
        open={selectedModule !== null}
        title={selectedModule?.title ?? "Detail materi"}
        onClose={() => setSelectedModule(null)}
      >
        {selectedModule ? <ModuleSheetContent module={selectedModule} assignment={data.assignments.find((assignment) => assignment.module_id === selectedModule.id && !assignment.locked) ?? null} /> : null}
      </MobileBottomSheet>
      <MobileBottomSheet
        open={selectedAssignment !== null}
        title={selectedAssignment?.title ?? "Detail penugasan"}
        onClose={() => setSelectedAssignment(null)}
      >
        {selectedAssignment ? <AssignmentSheetContent assignment={selectedAssignment} onClose={() => setSelectedAssignment(null)} /> : null}
      </MobileBottomSheet>
      <Suspense fallback={null}>
        <MuridTabUrlSync onSync={setActiveTab} />
      </Suspense>
      <MobileScrollMemory storageKey={`murid:${activeTab}`} />
      <MuridBottomNav active={activeTab}
        hasNewGrades={hasNewGrades}
        assignmentCount={data.assignments.filter((assignment) => !assignment.completed && !assignment.locked && ["belum", "draf", "terlambat"].includes(assignment.progress)).length}
      />
    </main>
  );
}

// Penyinkron tab beranda dari URL (perbaikan navigasi murid, calon
// v1.0.77): bilah bawah dan menu samping menautkan Materi/Penugasan
// sebagai /murid?tab=..., dan navigasi lunak Next ke pathname yang
// sama TIDAK memasang ulang halaman — membaca parameter hanya saat
// mount membuat ketukan tab tampak mati. Komponen kecil ini membaca
// parameter lewat useSearchParams dan menyinkronkan state tab
// SETIAP kali parameter berubah (ketukan navigasi, tombol
// back/forward peramban, kedatangan dari halaman lain), dengan
// pemetaan murni dari lib/tab-murid. Ia satu-satunya pemakai
// useSearchParams di halaman statis ini, jadi ia dirender di dalam
// batas Suspense agar build produksi tetap hijau.
function MuridTabUrlSync({ onSync }: { onSync: (tab: MuridHomeTab) => void }) {
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  useEffect(() => {
    onSync(muridTabFromSearch(search));
  }, [search, onSync]);
  return null;
}

// Pil chip status di kepala kartu bagian beranda (calon v1.0.74):
// menggambar chip dari lib/beranda-murid apa adanya — chip null
// (bagian belum termuat/belum terhubung) tidak merender apa pun.
function MuridSectionChipPill({ chip }: { chip: MuridSectionChip | null }) {
  if (!chip) return null;
  return <span className={`murid-home-chip murid-home-chip--${chip.tone}`}>{chip.label}</span>;
}

// Kartu hero daftar materi terpandu (v1.0.65): menunjuk SATU materi
// yang memang giliran murid ini — modul belum-tuntas + tidak-terkunci
// paling awal pada urutan server — agar murid tidak perlu memilih
// sendiri dari daftar yang panjang. Bila semua materi terbuka sudah
// tuntas, hero menjadi pesan ramah (tanpa tombol; materi terkunci
// berikutnya hanya disebut sebagai info karena membukanya memang
// akan ditolak server). Bila semuanya terkunci, hero menjelaskan
// penghambatnya. Pilihan modulnya dari lib/materi-terpandu; komponen
// ini hanya menggambar keadaannya.
function MaterialHero({ plan }: { plan: GuidedMaterialsPlan<MaterialCardData> }) {
  if (plan.heroState === "next" && plan.hero) {
    const hero = plan.hero;
    const groupName = guidedGroupName(hero.topicGroup);
    const meta = [hero.atpLabel, groupName !== ARCHIVE_GROUP_NAME ? groupName : null, hero.subject]
      .filter((part): part is string => part !== null && part !== "")
      .join(" · ");
    return (
      <article className="material-hero">
        <span className="material-hero-label">📖 Materi berikutnya untukmu</span>
        <strong className="material-hero-title">{hero.title}</strong>
        {meta ? <span className="material-hero-meta">{meta}</span> : null}
        {hero.description ? <span className="content-muted">{hero.description}</span> : null}
        <Link href={`/murid/modules/${hero.id}`} className="button material-hero-button">
          Lanjutkan
        </Link>
      </article>
    );
  }
  if (plan.heroState === "all-done") {
    return (
      <article className="material-hero material-hero--notice">
        <span className="material-hero-label">🎉 Semua materi terbuka sudah tuntas</span>
        <p className="assignment-locked-note">
          Kerja bagus — semua materi yang bisa kamu baca sudah kamu tuntaskan. Materi yang sudah
          tuntas tetap bisa dibaca ulang dari bagian Sudah tuntas di bawah.
        </p>
        {plan.nextLocked ? (
          <p className="assignment-locked-note">
            Materi berikutnya, <strong>{plan.nextLocked.title}</strong>, masih terkunci — selesaikan
            dulu: <strong>{plan.nextLocked.lockedByTitle ?? "penugasan sebelumnya"}</strong>.
          </p>
        ) : null}
      </article>
    );
  }
  if (plan.heroState === "all-locked") {
    return (
      <article className="material-hero material-hero--notice">
        <span className="material-hero-label">🔒 Semua materi masih terkunci</span>
        <p className="assignment-locked-note">
          Selesaikan dulu: <strong>{plan.nextLocked?.lockedByTitle ?? "penugasan sebelumnya"}</strong>,
          baru materi terbuka satu per satu mengikuti urutannya.
        </p>
      </article>
    );
  }
  return null;
}

// Satu kartu modul pada daftar materi murid — kini KARTU PASTEL
// (lib/kartu-materi): ubin glyph per kelompok materi di kiri, judul
// gelap netral (maks. dua baris), subjudul deskripsi (satu baris),
// baris meta "jumlah blok · ±menit baca" + status, dan lingkaran
// panah di kanan; warna kartu/ubin/aksen dari palet kelompoknya lewat
// properti CSS --mcard-*. Gambar sampul TIDAK lagi digambar di kartu
// daftar. Modul terkunci digambar sebagai kartu redup bertanda kunci
// BUKAN tautan (penegakan server v1.0.63 menolak bukanya juga) dengan
// catatan penghambat yang sama seperti sebelumnya; modul tuntas
// berpenanda "✓ Tuntas" dan varian arsipnya sedikit lebih redup,
// tetap tautan untuk dibaca ulang. Modul isi hero berlencana
// "Giliranmu" dan label ATP tetap tampil sebagai lencana kecil.
function GuidedModuleCard({ module, inArchive = false, onSelect }: { module: GuidedModule<MaterialCardData>; inArchive?: boolean; onSelect?: (module: GuidedModule<MaterialCardData>) => void }) {
  const palette = paletteForGroup(module.topicGroup);
  const minutes = readingMinutes(module.word_count);
  const metaText = [
    module.block_count > 0 ? `${module.block_count} blok` : null,
    minutes !== null ? `±${minutes} menit` : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");
  const style = {
    "--mcard-bg": palette.bg,
    "--mcard-tile": palette.tile,
    "--mcard-accent": palette.accent,
  } as CSSProperties;
  const className = `mcard${module.locked ? " mcard--locked" : ""}${inArchive ? " mcard--archive" : ""}`;
  const body = (
    <>
      <span className="mcard-tile" aria-hidden="true">
        {glyphForGroup(module.topicGroup)}
      </span>
      <span className="mcard-body">
        <strong className="mcard-title">{module.title}</strong>
        <span className="mcard-subtitle">{module.description ?? "Materi pembelajaran SIMAK."}</span>
        <span className="mcard-meta">
          {metaText ? <span className="mcard-meta-text">{metaText}</span> : null}
          {module.materialCompleted ? <span className="mcard-done">✓ Tuntas</span> : null}
          {module.atpLabel ? <span className="material-atp-badge">{module.atpLabel}</span> : null}
          {module.isHero ? <span className="material-turn-badge">Giliranmu</span> : null}
        </span>
        {module.locked ? (
          <span className="assignment-locked-note">
            🔒 Terkunci{module.lockedByTitle ? <> — selesaikan dulu: <strong>{module.lockedByTitle}</strong></> : ""}
          </span>
        ) : null}
      </span>
      <span className="mcard-arrow" aria-hidden="true">
        {module.locked ? (
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <rect x="5" y="10.5" width="14" height="9.5" rx="2" fill="currentColor" stroke="none" />
            <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
          </svg>
        ) : (
          "›"
        )}
      </span>
    </>
  );
  const openSheetOnMobile = (event: { preventDefault: () => void }) => {
    if (!onSelect || !window.matchMedia("(max-width: 760px)").matches) return false;
    event.preventDefault();
    onSelect(module);
    return true;
  };
  return module.locked ? (
    <article
      className={className}
      style={style}
      role={onSelect ? "button" : undefined}
      tabIndex={onSelect ? 0 : undefined}
      aria-label={onSelect ? `Lihat detail materi terkunci: ${module.title}` : undefined}
      onClick={(event) => { openSheetOnMobile(event); }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") openSheetOnMobile(event);
      }}
    >
      {body}
    </article>
  ) : (
    <Link
      href={`/murid/modules/${module.id}`}
      className={className}
      style={style}
      onClick={(event) => { openSheetOnMobile(event); }}
    >
      {body}
    </Link>
  );
}

// Varian kartu untuk penugasan TERKUNCI (kunci berurutan): hanya
// judul, label ATP, tenggat, dan penjelasan penghambatnya — sengaja
// BUKAN tautan dan tanpa tombol buka materi/LKPD, karena server pun
// menolak aksesnya sampai penghambat selesai. Murid berpindah ke
// tugas penghambat lewat lingkaran navigasi di bawah kartu.
function LockedAssignmentCard({ assignment, onSelect }: { assignment: AssignmentSummary; onSelect?: (assignment: AssignmentSummary) => void }) {
  return (
    <article
      className="content-card assignment-card--locked"
      aria-label={`Penugasan terkunci: ${assignment.title}`}
      role={onSelect ? "button" : undefined}
      tabIndex={onSelect ? 0 : undefined}
      onClick={() => {
        if (onSelect && window.matchMedia("(max-width: 760px)").matches) onSelect(assignment);
      }}
      onKeyDown={(event) => {
        if ((event.key === "Enter" || event.key === " ") && onSelect && window.matchMedia("(max-width: 760px)").matches) {
          event.preventDefault();
          onSelect(assignment);
        }
      }}
    >
      <span className="assignment-locked-badge">🔒 Terkunci</span>
      <strong>{assignment.title}</strong>
      {assignment.atp_label ? <span className="content-label">{assignment.atp_label}</span> : null}
      <span className="content-meta">Batas {formatDate(assignment.due_at)}</span>
      <p className="assignment-locked-note">
        {assignment.locked_by_title ? (
          <>Selesaikan dulu: <strong>{assignment.locked_by_title}</strong>, baru tugas ini terbuka.</>
        ) : (
          "Selesaikan dulu penugasan sebelumnya, baru tugas ini terbuka."
        )}
      </p>
    </article>
  );
}

function AssignmentCard({ assignment, onSelect }: { assignment: AssignmentSummary; onSelect?: (assignment: AssignmentSummary) => void }) {
  // Checklist langkah dari bukti server pada payload kartu: ketuntasan
  // materi + exit ticket datang sebagai field /murid/today, status LKPD
  // mengikuti progres kartu (attempt efektif — kelompok memakai attempt
  // bersamanya). Exit ticket selalu berlaku karena halaman detail
  // penugasan selalu menggambar langkah itu (lib/pengingat.ts).
  const steps = planAssignmentSteps({
    hasModule: assignment.module_id !== null,
    materialCompleted: assignment.material_completed,
    hasWorksheet: assignment.worksheet_id !== null,
    worksheetStatus: assignment.worksheet_id !== null ? worksheetStatusFromProgress(assignment.progress) : null,
    hasExitTicket: true,
    exitTicketSubmitted: assignment.exit_ticket_submitted,
  });
  const reminder = planReminderLevel({ dueAt: assignment.due_at, steps, now: new Date() });
  const stepsDone = allStepsDone(steps);
  const nextStepIndex = steps.findIndex((step) => !step.done);
  // Penugasan yang sudah dinilai tidak perlu checklist: nilainya sudah
  // terbit dan tidak ada langkah yang bisa dikejar lagi dari kartu ini.
  const showSteps = assignment.progress !== "dinilai";
  return (
    <Link
      href={`/murid/assignments/${assignment.id}`}
      className={`content-card content-link${reminder.level === "mendesak" ? " assignment-card--mendesak" : ""}`}
      onClick={(event) => {
        if (onSelect && window.matchMedia("(max-width: 760px)").matches) {
          event.preventDefault();
          onSelect(assignment);
        }
      }}
    >
      <strong>{assignment.title}</strong>
      {assignment.work_mode === "kelompok" ? (
        <span className="group-mode-badge" style={{ alignSelf: "flex-start" }}>👥 Kelompok{assignment.group ? ` · ${assignment.group.name}` : ""}</span>
      ) : null}
      {/* Petunjuk tampil PENUH di kartu ini (bukan ringkasan), jadi
          dirender dengan InstructionText yang sama persis seperti
          halaman detail (v1.0.87): poin bernomor menjadi daftar yang
          rata, bukan satu paragraf mengalir. Margin vertikal bawaan
          .instruction-text dinolkan lewat style agar ritme jarak kartu
          (grid gap 6px) tetap seragam; warna & tinggi baris tetap dari
          .content-muted seperti span lama. */}
      {assignment.instructions ? (
        <InstructionText text={assignment.instructions} className="content-muted" style={{ margin: 0 }} />
      ) : (
        <span className="content-muted">Buka detail penugasan untuk mulai.</span>
      )}
      {reminder.level !== "none" ? (
        <span className={`assign-reminder assign-reminder--${reminder.level}`} role="note">
          ⏰ {reminder.level === "mendesak" ? (reminder.overdue ? "Sudah lewat tenggat" : "Tenggat dekat") : "Segera tenggat"} — {reminder.missingLabels.join(" · ")}
        </span>
      ) : null}
      <span className="content-meta">Status: {submissionStatusLabel(assignment.progress)} · batas {formatDate(assignment.due_at)}</span>
      {showSteps ? (
        stepsDone ? (
          <span className="assign-steps-done">Semua langkah selesai ✓</span>
        ) : (
          <ul className="assign-steps">
            {steps.map((step, index) => (
              <li
                key={step.key}
                className={`assign-step${step.done ? " is-done" : ""}${index === nextStepIndex ? " is-next" : ""}`}
              >
                <span className="assign-step-mark" aria-hidden="true">{step.done ? "✓" : "○"}</span>
                <span className="assign-step-label">{step.label}</span>
                {step.hint ? <span className="assign-step-hint">{step.hint}</span> : null}
                {index === nextStepIndex ? <span className="assign-step-next">Berikutnya</span> : null}
              </li>
            ))}
          </ul>
        )
      ) : null}
      <span className="content-action">Buka penugasan →</span>
    </Link>
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

// Isi bottom sheet fase 2. Data yang ditampilkan hanya ringkasan
// yang sudah ada pada kartu; membuka materi/penugasan tetap lewat
// halaman tujuan yang sama seperti desktop.
function relativeDeadline(value: string) {
  const due = new Date(value);
  const now = new Date();
  const time = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(due).replace(":", ".");
  const dayMs = 24 * 60 * 60 * 1000;
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startDue = new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime();
  const days = Math.round((startDue - startToday) / dayMs);
  if (days < 0) return `Lewat ${Math.abs(days)} hari`;
  if (days === 0) return `Hari ini, ${time}`;
  if (days === 1) return `Besok, ${time}`;
  if (days === 7) return "1 minggu lagi";
  if (days > 7 && days % 7 === 0) return `${days / 7} minggu lagi`;
  return `${days} hari lagi`;
}

function ModuleSheetContent({ module, assignment }: { module: GuidedModule<MaterialCardData>; assignment: AssignmentSummary | null }) {
  const minutes = readingMinutes(module.word_count);
  const status = module.locked
    ? "Terkunci"
    : module.materialCompleted
      ? "Tuntas"
      : assignment && ["draf", "terlambat"].includes(assignment.progress)
        ? "Sedang dikerjakan"
        : "Belum mulai";
  const allocation = [
    module.block_count > 0 ? `${module.block_count} blok` : null,
    minutes !== null ? `±${minutes} menit baca` : null,
  ].filter(Boolean).join(" · ") || "Mengikuti alur materi";
  const progress = module.materialCompleted
    ? "Materi tuntas"
    : assignment
      ? submissionStatusLabel(assignment.progress)
      : "Belum mulai";
  return (
    <div className="mockup-sheet-content">
      <span className={`mockup-sheet-status mockup-sheet-status--${status === "Tuntas" ? "done" : status === "Terkunci" ? "locked" : status === "Sedang dikerjakan" ? "active" : "idle"}`}>{status}</span>
      <p className="mobile-sheet-description">{module.description ?? "Materi pembelajaran SIMAK."}</p>
      <section className="mockup-sheet-info mockup-sheet-info--wide">
        <span>TUJUAN</span>
        <strong>{module.description ?? `Memahami materi ${module.title} lalu mengerjakan LKPD-nya.`}</strong>
      </section>
      <div className="mockup-sheet-info-grid">
        <section className="mockup-sheet-info">
          <span>ALOKASI</span>
          <strong>{allocation}</strong>
        </section>
        <section className="mockup-sheet-info">
          <span>PROGRES</span>
          <strong>{progress}</strong>
        </section>
      </div>
      <p className="mockup-sheet-flow">Alur: baca materi → LKPD → kuis RUAS → exit ticket 3–2–1.</p>
      {module.locked ? (
        <p className="assignment-locked-note">
          🔒 Terkunci{module.lockedByTitle ? <> — selesaikan dulu: <strong>{module.lockedByTitle}</strong></> : ""}
        </p>
      ) : assignment ? (
        <>
          <Link href={`/murid/assignments/${assignment.id}`} className="button mobile-sheet-action mockup-sheet-primary">
            Mulai LKPD
          </Link>
          <Link href={`/murid/modules/${module.id}`} className="button button-secondary mobile-sheet-action mockup-sheet-secondary">
            Baca materi dulu
          </Link>
        </>
      ) : (
        <Link href={`/murid/modules/${module.id}`} className="button mobile-sheet-action mockup-sheet-primary">
          Baca materi
        </Link>
      )}
    </div>
  );
}

function AssignmentSheetContent({ assignment, onClose }: { assignment: AssignmentSummary; onClose: () => void }) {
  const steps = planAssignmentSteps({
    hasModule: assignment.module_id !== null,
    materialCompleted: assignment.material_completed,
    hasWorksheet: assignment.worksheet_id !== null,
    worksheetStatus: assignment.worksheet_id !== null ? worksheetStatusFromProgress(assignment.progress) : null,
    hasExitTicket: true,
    exitTicketSubmitted: assignment.exit_ticket_submitted,
  });
  const nextStep = steps.find((step) => !step.done);
  const status = assignment.locked
    ? "Terkunci"
    : assignment.progress === "belum" || assignment.progress === "belum_dibuka"
      ? "Belum mulai"
      : assignment.progress === "draf" || assignment.progress === "terlambat"
        ? "Sedang dikerjakan"
        : submissionStatusLabel(assignment.progress);
  const context = [
    assignment.atp_label,
    assignment.work_mode === "kelompok" ? `Kelompok${assignment.group ? ` ${assignment.group.name}` : ""}` : "Individu",
  ].filter(Boolean).join(" · ");
  const finished = assignment.completed || assignment.progress === "terkumpul" || assignment.progress === "dinilai";
  return (
    <div className="mockup-sheet-content">
      <span className={`mockup-sheet-status mockup-sheet-status--${finished ? "done" : assignment.locked ? "locked" : status === "Sedang dikerjakan" ? "active" : "idle"}`}>{status}</span>
      {assignment.instructions ? (
        <InstructionText text={assignment.instructions} className="mobile-sheet-description" />
      ) : (
        <p className="mobile-sheet-description">Buka detail tugas untuk mulai.</p>
      )}
      <div className="mockup-sheet-info-grid">
        <section className="mockup-sheet-info">
          <span>TENGGAT</span>
          <strong>{relativeDeadline(assignment.due_at)}</strong>
          <small>{formatDate(assignment.due_at)}</small>
        </section>
        <section className="mockup-sheet-info">
          <span>KONTEKS</span>
          <strong>{context}</strong>
          <small>{nextStep ? `Berikutnya: ${nextStep.label}` : "Semua langkah selesai"}</small>
        </section>
      </div>
      {assignment.locked ? (
        <p className="assignment-locked-note">
          🔒 Terkunci{assignment.locked_by_title ? <> — selesaikan dulu: <strong>{assignment.locked_by_title}</strong></> : ""}
        </p>
      ) : (
        <>
          <Link href={`/murid/assignments/${assignment.id}`} className="button mobile-sheet-action mockup-sheet-primary">
            {finished ? "Lihat tugas" : "Kerjakan sekarang"}
          </Link>
          <button type="button" className="button button-secondary mobile-sheet-action mockup-sheet-secondary" onClick={onClose}>
            Nanti saja
          </button>
        </>
      )}
    </div>
  );
}
