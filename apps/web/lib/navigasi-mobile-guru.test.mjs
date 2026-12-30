// Tests for the guru mobile shell seperti mockup halaman guru
// (pola halaman murid): bottom navigation Beranda/Materi/Tugas/
// Hasil ber-badge/Profil, FAB "+" buat baru, Beranda + Profil dari
// data asli, segmented Materi|LKPD. Desktop wizard/sidebar lama.
// Run with bun from apps/web:
//   bun lib/navigasi-mobile-guru.test.mjs
import { readFileSync } from "node:fs";
import { journalFabBadgeLabel } from "./jurnal.ts";

let passed = 0;
let failed = 0;
function check(label, condition, detail = "") {
  if (condition) { passed++; console.log(`  PASS ${label}`); }
  else { failed++; console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ""}`); }
}
const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const guru = read("../app/guru/page.tsx");
const murid = read("../app/murid/page.tsx");
const nav = read("../components/GuruMobileNav.tsx");
const css = read("../app/globals.css");

// Badge helper murni (dipakai badge Hasil + Jurnal di Profil).
check("badge hidden before the count loads (null)", journalFabBadgeLabel(null) === null);
check("badge hidden for zero/negative/NaN", journalFabBadgeLabel(0) === null && journalFabBadgeLabel(-4) === null && journalFabBadgeLabel(Number.NaN) === null);
check("badge shows small counts verbatim", journalFabBadgeLabel(1) === "1" && journalFabBadgeLabel(99) === "99");
check("badge condenses counts above 99", journalFabBadgeLabel(100) === "99+");

// Bottom navigation lima tab + badge Hasil.
check("bottom nav lima tab mockup guru",
  ["Beranda", "Materi", "Tugas", "Hasil", "Profil"].every((label) => nav.includes(`label: "${label}"`))
  && nav.includes('aria-label="Navigasi ruang guru"'));
check("badge Hasil dari antrean nilai + integritas",
  guru.includes("const guruHasilBadge = ungradedBadgeCount + integrityAlerts.length")
  && guru.includes("hasilBadge={guruHasilBadge}")
  && nav.includes("guru-bottom-nav-badge"));
check("tab aktif berindikator dan aria-current",
  nav.includes("is-active") && nav.includes('aria-current={activeTab === tab.key ? "page" : undefined}')
  && css.includes(".guru-bottom-nav-item.is-active::before"));

// FAB + sheet buat baru ke formulir asli.
check("FAB plus membuka sheet buat baru",
  nav.includes('aria-label="Buat baru"') && nav.includes("M12 5v14M5 12h14")
  && nav.includes("<MobileBottomSheet"));
check("sheet buat baru empat aksi",
  ["Materi baru", "LKPD baru", "Penugasan baru", "Kelas baru"].every((label) => nav.includes(label)));
check("aksi buat membuka formulir asli",
  guru.includes("setShowCreateModule(true)") && guru.includes("setCreateWorksheetOpen(true)")
  && guru.includes("assignmentFormRef.current.open = true") && guru.includes("setCreateClassOpen(true)"));

// Pemetaan tab ke langkah/tampilan lama, fitur lama utuh.
check("materi segmented menggabungkan langkah materi LKPD",
  guru.includes("guru-materi-segment") && guru.includes('setGuruStep(segment === "materi" ? 0 : 1)'));
check("tugas dan hasil memetakan langkah lama",
  guru.includes('setGuruMobileTab("tugas")') && guru.includes("setGuruStep(3)")
  && guru.includes('setGuruMobileTab("hasil")') && guru.includes("setGuruStep(4)"));
check("profil memuat kelas perpustakaan kurikulum jurnal notifikasi pengaturan keluar",
  guru.includes("openGuruProfilKelas") && guru.includes("openLibraryView")
  && guru.includes("openCurriculumView") && guru.includes("openJournalView")
  && guru.includes("openGuruNotifications") && guru.includes("openGuruPengaturan")
  && guru.includes("void logout()"));
check("pengaturan tanpa pilihan tema",
  guru.includes("Tema gelap/terang diganti lewat tombol matahari/bulan di header")
  && !guru.includes("MuridThemeToggle"));
check("beranda dari data asli tanpa data contoh",
  guru.includes("guruAttentionTotal") && guru.includes("guruRecentRail")
  && guru.includes("terbukaRows") && !guru.includes("data contoh"));
check("desktop sidebar lima langkah dan tiga area sekunder utuh",
  guru.includes('mobileTitle: "Materi"') && guru.includes('mobileTitle: "Hasil"')
  && (guru.match(/wizard-library-link/g) ?? []).length === 3);
check("badge jurnal profil dari endpoint ringkasan, fail-soft",
  guru.includes('apiRequest<{ ok: true; data: GuruJournalOverviewData }>("/guru/jurnal")')
  && guru.includes("if (!cancelled) setJurnalUnreviewedTotal(null);"));

// Gerbang CSS mobile saja.
check("nav dan panel guru tersembunyi di desktop",
  css.includes(".guru-bottom-nav,\n.guru-mobile-panel,")
  && css.includes("Shell mobile guru seperti mockup"));
check("sidebar dan footer wizard disembunyikan di mobile guru",
  css.includes(".guru-mobile-shell .wizard-sidebar,")
  && css.includes(".guru-mobile-shell .wizard-footer"));
check("header guru mobile hanya tombol tema",
  css.includes('.dashboard-header-guru.mobile-sticky-header .dashboard-actions > :not(.simak-theme-button)'));
check("keyboard menyembunyikan nav dan FAB guru",
  css.includes('html[data-mobile-keyboard="open"] .guru-bottom-nav')
  && css.includes('html[data-mobile-keyboard="open"] .guru-create-fab'));
check("safe-area nav guru", css.includes("env(safe-area-inset-bottom)") && css.includes(".guru-bottom-nav {"));
check("murid shell never references the guru mobile nav",
  !murid.includes("GuruMobileNav") && !murid.includes("guru-bottom-nav"));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
