// Tests for Panel Penugasan Terbuka (web): model tampilan baris panel +
// item "Perlu perhatian" dari payload penugasan, keadaan lipat, dan
// pengawatan halaman guru Langkah 5.
// Run with bun from apps/web:  bun lib/penugasan-terbuka.test.mjs
//
// The view helper (lib/penugasan-terbuka.ts) is tested behaviorally over
// fixed WIB fixtures; the guru page wiring (panel above the hasil tabs,
// Pantau/attention jumps, fold persistence) is locked statically
// against the page source and globals.css.
import { readFileSync } from "node:fs";
import {
  attentionViewItems,
  formatTanggalWib,
  isOpenAssignment,
  openPanelRows,
  pantauTab,
  progressLabel,
  progressPercent,
  readPanelFolded,
  timeChip,
  writePanelFolded,
} from "./penugasan-terbuka.ts";

let passed = 0;
let failed = 0;

function check(label, condition, detail = "") {
  if (condition) {
    passed++;
    console.log(`  PASS ${label}`);
  } else {
    failed++;
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

// "Sekarang" patokan: Sabtu 29 Nov 2026 pukul 12.00 WIB.
const NOW = new Date("2026-11-29T12:00:00+07:00");

function penugasan(overrides = {}) {
  return {
    id: 1,
    title: "LKPD Uji",
    status: "terbit",
    work_mode: "individu",
    target_type: "kelas",
    group_size: null,
    opens_at: "2026-11-20T08:00:00+07:00",
    due_at: "2026-12-05T23:59:00+07:00",
    classes: [{ id: 3, name: "XI TKJ A" }],
    students: [],
    grading: { submitted_count: 0, graded_count: 0, partial_count: 0, grading_status: "belum_ada_pengumpulan", target_count: 28, oldest_ungraded_at: null },
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
console.log("Case 1: chip waktu (hari kalender WIB)");
{
  check("tenggat 2 hari lalu → Lewat tenggat 2 hari (danger)",
    JSON.stringify(timeChip(penugasan({ due_at: "2026-11-27T23:59:00+07:00" }), NOW)) === JSON.stringify({ label: "Lewat tenggat 2 hari", tone: "danger" }));
  check("tenggat hari ini → Berakhir hari ini (warning)",
    JSON.stringify(timeChip(penugasan({ due_at: "2026-11-29T00:30:00+07:00" }), NOW)) === JSON.stringify({ label: "Berakhir hari ini", tone: "warning" }));
  check("tenggat 3 hari lagi → Berakhir dalam 3 hari (neutral)",
    JSON.stringify(timeChip(penugasan({ due_at: "2026-12-02T23:59:00+07:00" }), NOW)) === JSON.stringify({ label: "Berakhir dalam 3 hari", tone: "neutral" }));
  check("terbit + sudah dibuka → terbuka; draf/ditutup/belum buka → tidak",
    isOpenAssignment(penugasan(), NOW) === true
      && isOpenAssignment(penugasan({ status: "draf" }), NOW) === false
      && isOpenAssignment(penugasan({ status: "ditutup" }), NOW) === false
      && isOpenAssignment(penugasan({ opens_at: "2026-11-29T15:00:00+07:00" }), NOW) === false);
}

// ---------------------------------------------------------------------------
console.log("Case 2: baris panel — urutan, kemajuan, tab Pantau");
{
  const rows = openPanelRows([
    penugasan({ id: 10, due_at: "2026-12-10T23:59:00+07:00" }),
    penugasan({ id: 11, due_at: "2026-11-28T23:59:00+07:00" }),
    penugasan({ id: 12, due_at: "2026-11-25T23:59:00+07:00" }),
    penugasan({ id: 13, status: "ditutup", due_at: "2026-11-24T23:59:00+07:00" }),
  ], NOW);
  check("hanya terbuka, urutan lewat terlama → tenggat terdekat",
    rows.map((row) => row.assignment.id).join(",") === "12,11,10", rows.map((row) => row.assignment.id).join(","));

  const kelompok = openPanelRows([penugasan({
    id: 20,
    work_mode: "kelompok",
    group_size: 4,
    grading: { submitted_count: 3, graded_count: 1, partial_count: 0, grading_status: "sebagian", target_count: 5, oldest_ungraded_at: "2026-11-28T09:00:00+07:00" },
  })], NOW)[0];
  check("mode kelompok: label kelompok + ukuran",
    kelompok.groupLabel === "👥 Kelompok · 4 orang", kelompok.groupLabel ?? "");
  check("mode kelompok: kemajuan membaca kelompok + sisa antrean",
    kelompok.progressLabel === "3 dari 5 kelompok sudah mengumpulkan · 2 menunggu dinilai", kelompok.progressLabel);
  check("mode kelompok: persen 60", kelompok.progressPercent === 60, String(kelompok.progressPercent));
  check("masih ada antrean → Pantau ke tab nilai", kelompok.pantauTab === "nilai");

  const individu = openPanelRows([penugasan({
    id: 21,
    grading: { submitted_count: 28, graded_count: 28, partial_count: 0, grading_status: "selesai", target_count: 28, oldest_ungraded_at: null },
  })], NOW)[0];
  check("mode individu: kemajuan membaca murid tanpa sisa antrean",
    individu.progressLabel === "28 dari 28 murid sudah mengumpulkan", individu.progressLabel);
  check("sasaran kelas tergabung namanya", individu.targetLabel === "XI TKJ A", individu.targetLabel);
  check("semua dinilai → Pantau ke tab rekap", individu.pantauTab === "rekap");
  check("pantauTab langsung: antrean → nilai, bersih → rekap",
    pantauTab(penugasan({ grading: { submitted_count: 2, graded_count: 1, partial_count: 0, grading_status: "sebagian", target_count: 9, oldest_ungraded_at: null } })) === "nilai"
      && pantauTab(penugasan()) === "rekap");

  const tanpaPenyebut = penugasan({ grading: { submitted_count: 4, graded_count: 4, partial_count: 0, grading_status: "selesai" } });
  check("penyebut tak diketahui → label pengumpulan masuk + persen 0",
    progressLabel(tanpaPenyebut) === "4 pengumpulan masuk" && progressPercent(tanpaPenyebut) === 0,
    progressLabel(tanpaPenyebut));
  check("persen dibatasi 100 walau terkumpul melebihi sasaran",
    progressPercent(penugasan({ grading: { submitted_count: 30, graded_count: 0, partial_count: 0, grading_status: "belum_dinilai", target_count: 28, oldest_ungraded_at: null } })) === 100);
}

// ---------------------------------------------------------------------------
console.log("Case 3: item Perlu perhatian siap tampil");
{
  const items = attentionViewItems([
    penugasan({ id: 20, title: "LKPD Anuitas", due_at: "2026-11-27T23:59:00+07:00", grading: { submitted_count: 3, graded_count: 3, partial_count: 0, grading_status: "selesai", target_count: 5, oldest_ungraded_at: null } }),
    penugasan({ id: 21, title: "LKPD Bunga Majemuk", grading: { submitted_count: 5, graded_count: 3, partial_count: 0, grading_status: "sebagian", target_count: 28, oldest_ungraded_at: "2026-11-26T10:00:00+07:00" } }),
    penugasan({ id: 22, title: "LKPD Barisan", opens_at: "2026-11-26T08:00:00+07:00" }),
    penugasan({ id: 23, title: "LKPD Tenang", grading: { submitted_count: 4, graded_count: 4, partial_count: 0, grading_status: "selesai", target_count: 28, oldest_ungraded_at: null } }),
  ], NOW);
  check("tiga item terurut aturan 1 → 2 → 3",
    items.map((item) => item.rule).join(",") === "lewat_tenggat,antrean_menilai,sepi", items.map((item) => item.rule).join(","));
  check("aturan 1: teks + tujuan langkah 4",
    items[0].text === "LKPD Anuitas — batas berakhir 2 hari lalu, masih terbuka." && items[0].target === "langkah4", items[0].text);
  check("aturan 2: teks membawa jumlah + tanggal WIB, tujuan tab nilai",
    items[1].text.startsWith("2 lembar pada LKPD Bunga Majemuk menunggu dinilai sejak ") && items[1].text.includes("2026") && items[1].target === "nilai",
    items[1].text);
  check("aturan 3: teks + tujuan langkah 4",
    items[2].text === "LKPD Barisan — belum ada pengumpulan sejak dibuka 3 hari lalu." && items[2].target === "langkah4", items[2].text);
  check("formatTanggalWib memakai zona WIB (26 Nov 2026)",
    formatTanggalWib("2026-11-26T10:00:00+07:00").includes("26") && formatTanggalWib("2026-11-26T10:00:00+07:00").includes("2026"),
    formatTanggalWib("2026-11-26T10:00:00+07:00"));
  check("tanpa penugasan → tanpa item", attentionViewItems([], NOW).length === 0);
}

// ---------------------------------------------------------------------------
console.log("Case 4: keadaan lipat panel (penyimpanan tak tersedia aman)");
{
  check("readPanelFolded tanpa window → false (tidak melempar)", readPanelFolded() === false);
  let threw = false;
  try {
    writePanelFolded(true);
    writePanelFolded(false);
  } catch {
    threw = true;
  }
  check("writePanelFolded tanpa window → tidak melempar", threw === false);
}

// ---------------------------------------------------------------------------
console.log("Case 5: pengawatan halaman guru + CSS (statis)");
{
  const page = read("../app/guru/page.tsx");
  check("halaman memakai helper lib penugasan-terbuka",
    page.includes('from "../../lib/penugasan-terbuka"') && page.includes("openPanelRows(") && page.includes("attentionViewItems("));
  check("panel dirender untuk langkah 5 di atas nav hasil-tabs",
    page.indexOf("penugasan-terbuka-panel") > -1 && page.indexOf("penugasan-terbuka-panel") < page.indexOf('className="hasil-tabs"'));
  check("panel berpagar langkah 5 (data-active guruStep === 4)",
    page.includes("data-active={langkahTampil && guruStep === 4}"));
  check("baris tenang Perlu perhatian tersedia",
    page.includes("Tidak ada yang perlu perhatian saat ini. ✓"));
  check("Pantau: lompat langkah 5 + tab dari baris",
    page.includes("setGuruStep(4)") && page.includes("setHasilTab(row.pantauTab)"));
  check("perhatian: aturan nilai → tab Nilai; lainnya → Langkah 4",
    page.includes('item.target === "nilai"') && page.includes('setHasilTab("nilai")') && page.includes("setGuruStep(3)"));
  check("Lihat semua: saringan status terbit + Langkah 4",
    page.includes('setAssignmentStatusFilter("terbit")'));
  check("keadaan lipat dibaca/disimpan lewat helper penyimpanan",
    page.includes("readPanelFolded()") && page.includes("writePanelFolded("));
  check("tipe AssignmentSummary membawa agregat panel (opsional)",
    page.includes("target_count?: number") && page.includes("oldest_ungraded_at?: string | null"));
  const css = read("../app/globals.css");
  check("CSS berawalan penugasan-terbuka- tersedia",
    css.includes(".penugasan-terbuka-panel") && css.includes(".penugasan-terbuka-chip--danger") && css.includes(".penugasan-terbuka-bar-fill"));
  check("CSS penugasan-terbuka bebas :has(",
    !css.slice(css.indexOf(".penugasan-terbuka-panel"), css.indexOf(".penugasan-terbuka-panel") + 6000).includes(":has("));
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
