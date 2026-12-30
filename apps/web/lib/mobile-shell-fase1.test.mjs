// Static source test for mobile shell phase 1 (calon v1.1.1).
// Run with bun from apps/web: bun lib/mobile-shell-fase1.test.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const read = (path) => readFileSync(join(here, path), "utf8");
const css = read("../app/globals.css");
const guru = read("../app/guru/page.tsx");
const murid = read("../app/murid/page.tsx");
const worksheet = read("../app/murid/worksheets/[id]/page.tsx");
const bottomNav = read("../components/MuridBottomNav.tsx");
const shell = read("../components/MobileShell.tsx");
const muridHeader = read("../components/MuridHeader.tsx");
const nilai = read("../app/murid/nilai/page.tsx");
const jurnal = read("../app/murid/jurnal/page.tsx");
const notifikasiPage = read("../app/murid/notifikasi/page.tsx");
const profilPage = read("../app/murid/profil/page.tsx");
const notificationSettings = read("../components/NotificationSettings.tsx");
const muridTheme = read("../components/MuridTheme.tsx");
const guruPage = read("../app/guru/page.tsx");
const guruNav = read("../components/GuruMobileNav.tsx");

let passed = 0;
let failed = 0;
function check(label, condition) {
  if (condition) {
    passed++;
    console.log(`  PASS ${label}`);
  } else {
    failed++;
    console.log(`  FAIL ${label}`);
  }
}

console.log("Shell mobile fase 1 — tes statis sumber:");
check("header guru sticky mobile", guru.includes("dashboard-header dashboard-header-guru mobile-sticky-header"));
check("header guru satu baris", /\.dashboard-header\.mobile-sticky-header \{\s*display: flex;/.test(css) && css.includes("flex-wrap: nowrap"));
check("header murid sticky mobile", muridHeader.includes("dashboard-header-murid mobile-sticky-header") && murid.includes("<MuridHeader") && murid.includes("mobileTitle="));
check("skeleton guru", guru.includes('<DashboardSkeleton label="Memuat ruang guru..." />'));
check("skeleton murid", murid.includes('<DashboardSkeleton label="Memuat ruang murid..." />'));
check("badge penugasan murid", murid.includes("assignmentCount={data.assignments.filter") && bottomNav.includes("mobile-bottom-nav-badge"));
check("badge hasil guru", guru.includes("guru-step-badge") && guru.includes("ungradedBadgeCount + integrityAlerts.length"));
check("keyboard menyembunyikan nav murid", bottomNav.includes("is-keyboard-open") && shell.includes("useKeyboardOpen"));
check("keyboard menyembunyikan nav guru", guru.includes("<MobileKeyboardGuard />") && css.includes('html[data-mobile-keyboard="open"] .wizard-theme-guru .wizard-sidebar'));
check("posisi gulir tab disimpan", shell.includes("rememberMobileScroll") && shell.includes("MobileScrollMemory"));
check("LKPD fokus tanpa bottom nav utama", (worksheet.match(/<MuridBottomNav/g) ?? []).length === 3);
check("safe-area header dan nav", css.includes("env(safe-area-inset-top)") && css.includes("env(safe-area-inset-bottom)"));
check("input mobile 16px", /\.mobile-shell input,[\s\S]*?font-size: 16px;/.test(css));
check("target sentuh nav minimal 56px", /\.murid-bottom-nav-item,\s*\.wizard-theme-guru \.wizard-step \{\s*min-height: 56px;/.test(css));
check("pull-to-refresh tidak ditambahkan", !css.includes("pull-to-refresh") && !shell.includes("pullToRefresh"));


check("header menyusut sesudah gulir 24px", shell.includes("MobileHeaderShrinkGuard") && shell.includes("window.scrollY > 24") && css.includes('html[data-mobile-header-shrunk="true"] .mobile-sticky-header'));
check("header menyusut terpasang guru dan murid", guru.includes("<MobileHeaderShrinkGuard />") && muridHeader.includes("<MobileHeaderShrinkGuard />"));
check("kartu pembungkus halaman diratakan di HP", css.includes(".mobile-shell .wizard-layout .wizard-main") && css.includes(".mobile-shell .murid-app-shell .wizard-main") && css.includes("background: transparent;\n    box-shadow: none;"));
check("kartu bagian murid diratakan di HP", /\.mobile-shell \.murid-home-card \{[\s\S]*?border: 0;[\s\S]*?padding: 0;[\s\S]*?background: transparent;/.test(css));
check("panel langkah guru diratakan di HP", css.includes(".mobile-shell .wizard-step-panel") && css.includes("padding: 0 !important;"));
check("hanya kartu item yang membulat besar", css.includes(".mobile-shell .content-card") && css.includes("border-radius: 22px;"));

check("latar header mobile full width", /\.dashboard-header\.mobile-sticky-header \{[\s\S]*?width: 100%;[\s\S]*?margin-inline: 0;/.test(css));
check("header sama di Nilai saya dan Jurnal belajar", nilai.includes('mobileTitle="Nilai saya"') && jurnal.includes('mobileTitle="Jurnal belajar"') && nilai.includes("dashboard-shell mobile-shell") && jurnal.includes("dashboard-shell mobile-shell"));
check("bottom navigation lima tab mockup", ["Beranda", "Materi", "Tugas", "Notifikasi", "Profil"].every((label) => bottomNav.includes(`label: "${label}"`)) && bottomNav.includes('href: "/murid/notifikasi"') && bottomNav.includes('href: "/murid/profil"'));
check("badge notifikasi bottom navigation", bottomNav.includes("fetchNotificationInbox") && bottomNav.includes("belum dibaca"));
check("beranda mobile seperti mockup", murid.includes("mockup-beranda") && murid.includes("Lanjutkan belajar") && murid.includes("Tugas terdekat") && css.includes(".mockup-continue-card"));
check("tugas mobile daftar seperti mockup", murid.includes("mockup-tugas-list") && murid.includes("Tugas minggu ini"));
check("notifikasi halaman penuh", notifikasiPage.includes('<NotificationSettings variant="page" />') && notificationSettings.includes('variant === "page"'));
check("profil memuat Nilai Jurnal dan Keluar", profilPage.includes('href="/murid/nilai"') && profilPage.includes('href="/murid/jurnal"') && profilPage.includes("disablePushNotificationsForLogout"));
check("tema gelap mockup HP murid", murid.includes("murid-dark-mobile") && nilai.includes("murid-dark-mobile") && jurnal.includes("murid-dark-mobile") && css.includes("--simak-night-900: #07113d"));
check("LKPD fokus satu soal seperti mockup", worksheet.includes("lkpd-focus-header") && worksheet.includes("✓ Tersimpan otomatis") && worksheet.includes("lkpd-question-card") && worksheet.includes("lkpd-option-letter") && worksheet.includes("Sebelumnya") && worksheet.includes("Berikutnya"));
check("pilihan tema gelap terang tersimpan", muridHeader.includes("<MuridThemeHeaderButton />") && muridTheme.includes("simak-theme") && muridTheme.includes("simak-murid-theme") && muridTheme.includes("🌙") && muridTheme.includes("☀️") && css.includes('data-simak-murid-theme="light"'));
check("kontras tema gelap diperkuat", css.includes("--color-muted: #c3d3e8") && css.includes("color: #84caff"));
check("pengaturan profil dan tema header seperti mockup", profilPage.includes("<h2>Pengaturan</h2>") && profilPage.includes("mockup-settings-card") && muridHeader.includes("<MuridThemeHeaderButton />") && muridTheme.includes("Ganti ke tema terang"));
check("grid pengaturan tidak bertumpuk dan tema hanya di header", css.includes('grid-template-areas:') && css.includes('"icon title chevron"') && !profilPage.includes("MuridThemeToggle") && !muridTheme.includes("Tema tampilan"));
check("teks mode gelap putih abu amber", css.includes("color: #ffc400 !important") && css.includes(".assign-step-next") && css.includes("color: #ffe082 !important"));
check("banner dan tinjauan LKPD gelap terbaca", css.includes(".lkpd-material-banner") && css.includes(".lkpd-review-row") && css.includes(".lkpd-review-prompt"));
check("skala teks LKPD selaras", css.includes("font-size: 20px !important") && css.includes("text-align: left !important"));
check("stepper penugasan gelap terbaca", css.includes(".assignment-step.is-active") && css.includes(".assignment-step-copy strong"));
check("notifikasi gelap amber kontras", css.includes(".notifikasi-inbox-time") && css.includes(".notifikasi-actions .button"));
check("tema malam indigo global semua halaman", css.includes("Tema gelap malam indigo global") && css.includes('html:not([data-simak-theme="light"]) body') && css.includes("--simak-night-amber: #ffc400"));
check("header tanpa latar sama terang gelap", css.includes("Header tanpa latar") && css.includes(".login-header-actions") && css.includes("background: transparent !important"));
check("formulir login tanpa latar kartu", css.includes("Formulir login langsung di latar halaman") && css.includes(".auth-card.login-card"));
check("bottom navigation guru lima tab mockup", ["Beranda", "Materi", "Tugas", "Hasil", "Profil"].every((label) => guruNav.includes(`label: "${label}"`)) && guruNav.includes("guru-bottom-nav-badge") && guruPage.includes("<GuruMobileNav"));
check("beranda guru dari data asli", guruPage.includes("guru-beranda-panel") && guruPage.includes("Perlu perhatian") && guruPage.includes("guruRecentRail") && guruPage.includes("Penugasan terbuka") && !guruPage.includes("data contoh"));
check("materi guru segmented materi LKPD", guruPage.includes("guru-materi-segment") && guruPage.includes("goGuruMateriSegment") && css.includes(".guru-materi-segment button.is-active"));
check("profil guru menu lengkap tanpa tema pengaturan", guruPage.includes("guru-profil-panel") && guruPage.includes("Kelas saya") && guruPage.includes("Perpustakaan Bersama") && guruPage.includes("CP &amp; ATP") && guruPage.includes("Jurnal Belajar") && guruPage.includes("Tema gelap/terang diganti lewat tombol matahari/bulan di header"));
check("header guru mobile hanya tombol tema", css.includes('.dashboard-header-guru.mobile-sticky-header .dashboard-actions > :not(.simak-theme-button)') && guruPage.includes("guruMobileHeading"));
check("header sticky tidak menumpuk isi", css.includes("Header sticky mobile tetap menyatu") && css.includes("header.mobile-sticky-header"));
check("murid tanpa kelas tetap bisa gabung kelas", murid.includes("+ Gabung kelas") && murid.includes("Masukkan kode kelas") && !murid.includes("data.classes.length > 0 && !joinOpen"));
check("atribut tema awal tidak memicu hydration mismatch", readFileSync("app/layout.tsx", "utf8").includes('suppressHydrationWarning'));
check("gabung kelas terlihat di beranda dan profil murid", murid.includes("murid-join-mobile") && readFileSync("app/murid/profil/page.tsx", "utf8").includes("Gabung kelas"));
check("inline putih guru tidak menelan teks gelap", css.includes('[style*="background: white"]') && css.includes(".teacher-attempt-list > button"));
check("aksi header murid disembunyikan di HP", css.includes(".dashboard-header-murid.mobile-sticky-header .dashboard-actions") && css.includes("display: none;"));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);

