// Tests for Rekap per TP (API): logika murni lib/rekap-tp.ts +
// pengkabelan endpoint GET /reports/tp di routes/reports.ts.
// Run with bun from apps/api:  bun src/lib/rekap-tp.test.mjs
//
// There is no test database in this repo's convention, so: the pure
// rules are tested behaviorally against fixed fixtures, and the route
// wiring (reuse of loadSessionReportData, ownership checks, formats)
// is locked statically against the sources.
import { readFileSync } from "node:fs";
import {
  buildTpMatrix,
  fallbackTpLabel,
  formatTpCsvValue,
  formatTpScore,
  parseAtpFromTitle,
  sortTpAssignments,
  tpCellFill,
  tpColumnLabels,
  tpFileSlug,
} from "./rekap-tp.ts";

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

// --- Penguraian nomor ATP -------------------------------------------------------
check("judul baku LKPD terbaca", JSON.stringify(parseAtpFromTitle("LKPD ATP 2.4 — Nilai Sekarang Pinjaman dan Anuitas")) === JSON.stringify({ major: 2, minor: 4 }));
check("judul pola chip terbaca", JSON.stringify(parseAtpFromTitle("X1-MAT-Fungsi Kuadrat · ATP 3.1 — Mengenali Bentuk Umum")) === JSON.stringify({ major: 3, minor: 1 }));
check("ATP di tengah judul terbaca", JSON.stringify(parseAtpFromTitle("Latihan ATP 2.10 lanjutan")) === JSON.stringify({ major: 2, minor: 10 }));
check("huruf kecil 'atp' terbaca", JSON.stringify(parseAtpFromTitle("tugas atp 1.2")) === JSON.stringify({ major: 1, minor: 2 }));
check("judul tanpa ATP → null", parseAtpFromTitle("Latihan campuran akhir semester") === null);
check("angka mirip tanpa kata ATP tidak ditebak", parseAtpFromTitle("Materi 2.1 bagian kedua") === null);
check("judul kosong → null", parseAtpFromTitle("") === null);

// --- Pengurutan + label kolom ----------------------------------------------------
const t = (day) => new Date(`2026-11-${day}T00:00:00.000Z`);
const mentah = [
  { id: 9, title: "LKPD ATP 2.5 — Anuitas", opensAt: t("10") },
  { id: 3, title: "LKPD ATP 2.1 — Bunga Tunggal", opensAt: t("01") },
  { id: 7, title: "Tugas tambahan tanpa nomor", opensAt: t("02") },
  { id: 5, title: "LKPD ATP 2.3 — Nilai Masa Depan", opensAt: t("05") },
  { id: 8, title: "LKPD ATP 2.3 — Nilai Masa Depan (kelas lain)", opensAt: t("03") },
  { id: 4, title: "LKPD ATP 2.10 — Penutup", opensAt: t("12") },
  { id: 6, title: "LKPD ATP 2.2 — Bunga Majemuk", opensAt: t("04") },
];
const terurut = sortTpAssignments(mentah);
check("urutan: ATP menaik (minor numerik, 2.10 sesudah 2.5), tanpa nomor paling akhir",
  JSON.stringify(terurut.map((row) => row.id)) === JSON.stringify([3, 6, 8, 5, 9, 4, 7]),
  JSON.stringify(terurut.map((row) => row.id)));
check("array masukan tidak berubah", mentah[0].id === 9 && mentah.length === 7);
check("label: nomor ganda diberi akhiran (2) menurut urutan kolom",
  JSON.stringify(tpColumnLabels(terurut)) === JSON.stringify(["ATP 2.1", "ATP 2.2", "ATP 2.3", "ATP 2.3 (2)", "ATP 2.5", "ATP 2.10", "Tugas tambahan tanpa nom"]),
  JSON.stringify(tpColumnLabels(terurut)));
check("label cadangan: judul terpangkas 24 karakter", fallbackTpLabel("Penugasan proyek kelompok besar akhir semester") === "Penugasan proyek kelompo".slice(0, 24).trimEnd() && fallbackTpLabel("Penugasan proyek kelompok besar akhir semester").length <= 24,
  fallbackTpLabel("Penugasan proyek kelompok besar akhir semester"));
check("label cadangan: judul pendek utuh", fallbackTpLabel("  Latihan bebas  ") === "Latihan bebas");
const seriId = sortTpAssignments([
  { id: 20, title: "LKPD ATP 1.1 — A", opensAt: t("01") },
  { id: 11, title: "LKPD ATP 1.1 — B", opensAt: t("01") },
]);
check("seri nomor + waktu sama dipecah id menaik", JSON.stringify(seriId.map((row) => row.id)) === JSON.stringify([11, 20]));

// --- Matriks: pivot, rerata, warna ------------------------------------------------
const students = [
  { student_id: 1, name: "Ani" },
  { student_id: 2, name: "Budi" },
  { student_id: 3, name: "Citra" },
];
const assignments = [{ id: 101 }, { id: 102 }, { id: 103 }];
const cells = new Map([
  [101, new Map([[1, { score: 80, lkpdStatus: "dinilai" }], [2, { score: 50, lkpdStatus: "dinilai" }]])],
  [102, new Map([[1, { score: 70, lkpdStatus: "dinilai" }], [3, { score: null, lkpdStatus: "terkumpul" }]])],
  [103, new Map([[2, { score: 90, lkpdStatus: "dinilai" }]])],
]);
const matrix = buildTpMatrix({ students, assignments, cells });
const [ani, budi, citra] = matrix.students;
check("pivot: skor murid per kolom sesuai peta", JSON.stringify(ani.scores) === "[80,70,null]" && JSON.stringify(budi.scores) === "[50,null,90]" && JSON.stringify(citra.scores) === "[null,null,null]");
check("rerata hanya dari nilai yang ada (sel kosong tidak menggerus)", ani.average === 75 && budi.average === 70);
check("murid tanpa nilai sama sekali → average null", citra.average === null);
check("class_averages per kolom dari nilai yang ada saja", JSON.stringify(matrix.class_averages) === "[65,70,90]", JSON.stringify(matrix.class_averages));
check("overall_average dari seluruh sel bernilai", matrix.overall_average === 72.5, String(matrix.overall_average));
check("warna: nilai < 60 merah, >= 60 polos", ani.fills[0] === null && budi.fills[0] === "merah");
check("warna: belum ada baris (bukan sasaran) → merah seperti status belum", ani.fills[2] === "merah" && citra.fills[0] === "merah");
check("warna: terkumpul belum dinilai → kuning", citra.fills[1] === "kuning");
check("warna rerata: < 60 merah, kosong merah, cukup polos", budi.averageFill === null && citra.averageFill === "merah");
check("tpCellFill langsung: draf tanpa nilai kuning, dinilai tanpa angka kuning",
  tpCellFill({ score: null, lkpdStatus: "draf" }) === "kuning" && tpCellFill({ score: null, lkpdStatus: "dinilai" }) === "kuning" && tpCellFill({ score: 60, lkpdStatus: "dinilai" }) === null);

// --- Format angka + slug -----------------------------------------------------------
check("format skor: bulat tanpa desimal, pecahan 1 desimal titik", formatTpScore(73) === "73" && formatTpScore(72.5) === "72.5" && formatTpScore(51.55) === "51.6");
check("format skor null → '-'", formatTpScore(null) === "-");
check("format CSV null → kosong", formatTpCsvValue(null) === "" && formatTpCsvValue(57.5) === "57.5");
check("slug nama berkas", tpFileSlug("Matematika Keuangan") === "matematika-keuangan" && tpFileSlug("Fungsi Komposisi & Invers") === "fungsi-komposisi-invers" && tpFileSlug("  ") === "tp");

// --- Pengkabelan route --------------------------------------------------------------
const reports = read("../routes/reports.ts");
const libSource = read("./rekap-tp.ts");
check("endpoint GET /reports/tp terdaftar", reports.includes('reportRoutes.get("/tp"'));
const tpRoute = reports.slice(reports.indexOf('reportRoutes.get("/tp"'), reports.indexOf('reportRoutes.post("/ruas-import"'));
check("route TP memakai ulang loadSessionReportData (warisan nilai kelompok tidak ditulis ulang)", tpRoute.includes("loadSessionReportData(user.userId, assignment.id)"));
check("route TP menyaring status terbit/ditutup + kelas + topicGroup modul",
  tpRoute.includes('inArray(assignments.status, ["terbit", "ditutup"])') && tpRoute.includes("eq(assignmentClasses.classId, classId)") && tpRoute.includes("eq(modules.topicGroup, topicGroup)"));
check("route TP memeriksa kepemilikan + arsip kelas dan 404 bergaya tetangga",
  tpRoute.includes("eq(classes.teacherId, user.userId)") && tpRoute.includes("eq(classes.isArchived, false)") && tpRoute.includes('"Kelas tidak ditemukan."'));
check("route TP memvalidasi classId + topicGroup", tpRoute.includes("classId wajib berupa ID positif.") && tpRoute.includes("topicGroup wajib diisi."));
check("route TP roster kelas diurutkan nama menaik", tpRoute.includes("asc(users.name)") && tpRoute.includes("classMembers"));
check("PDF TP memakai createTabularPdf + perencana lebar + warna kepala sesi",
  reports.includes("planRekapColumnWidths") && reports.includes("createTpPdf") && reports.includes("headerColor: REKAP_HEADER_PDF_COLOR"));
check("nama berkas unduhan TP memakai slug topicGroup", reports.includes("simak-rekap-tp-") && reports.includes("tpFileSlug(bundle.data.topic_group)"));
check("tanpa lookbehind di lib + route TP", !libSource.includes("(?<") && !reports.includes("(?<"));

console.log(`\nAPI rekap-tp: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
