// Tests for Panel Penugasan Terbuka (API): aturan murni status waktu,
// definisi terbuka, urutan panel, dan aturan "Perlu perhatian".
// Run with bun from apps/api:  bun src/lib/penugasan-terbuka.test.mjs
//
// There is no test database in this repo's convention, so: the pure
// rules are tested behaviorally against fixed WIB fixtures, and the
// payload wiring (rollup aggregates + serialization, no migration) is
// locked statically against the sources.
import { readFileSync } from "node:fs";
import {
  assignmentTimeStatus,
  attentionItems,
  isOpenAssignment,
  openAssignments,
  wibDayNumber,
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
const rollupLib = read("./grading-rollup.ts");
const assignmentsRoute = read("../routes/assignments.ts");

// "Sekarang" patokan: Sabtu 29 Nov 2026 pukul 12.00 WIB.
const NOW = new Date("2026-11-29T12:00:00+07:00");

function penugasan(overrides = {}) {
  return {
    id: 1,
    status: "terbit",
    opens_at: "2026-11-20T08:00:00+07:00",
    due_at: "2026-12-05T23:59:00+07:00",
    submitted_count: 0,
    graded_count: 0,
    oldest_ungraded_at: null,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
console.log("Case 1: hari kalender WIB");
{
  // 17.30 UTC = 00.30 WIB keesokan harinya — nomor hari mengikuti WIB.
  check("17.30 UTC sudah hari berikutnya di WIB",
    wibDayNumber(Date.parse("2026-11-29T17:30:00Z")) === wibDayNumber(Date.parse("2026-11-30T00:30:00+07:00")));
  check("16.59 UTC masih hari yang sama di WIB",
    wibDayNumber(Date.parse("2026-11-29T16:59:00Z")) === wibDayNumber(Date.parse("2026-11-29T23:59:00+07:00")));
  check("selisih dua tanggal WIB = 2 hari",
    wibDayNumber(Date.parse("2026-12-01T00:00:00+07:00")) - wibDayNumber(Date.parse("2026-11-29T23:00:00+07:00")) === 2);
}

// ---------------------------------------------------------------------------
console.log("Case 2: status waktu penugasan");
{
  const belum = assignmentTimeStatus(penugasan({ opens_at: "2026-11-30T08:00:00+07:00" }), NOW);
  check("buka besok → belum_buka, 1 hari lagi", belum.kind === "belum_buka" && belum.days_until_open === 1, JSON.stringify(belum));

  const nantiHariIni = assignmentTimeStatus(penugasan({ opens_at: "2026-11-29T15:00:00+07:00" }), NOW);
  check("buka nanti hari ini → belum_buka, 0 hari", nantiHariIni.kind === "belum_buka" && nantiHariIni.days_until_open === 0, JSON.stringify(nantiHariIni));

  const jalan = assignmentTimeStatus(penugasan({ due_at: "2026-12-02T23:59:00+07:00" }), NOW);
  check("tenggat 3 hari lagi → berlangsung, sisa 3", jalan.kind === "berlangsung" && jalan.days_left === 3, JSON.stringify(jalan));

  const hariIni = assignmentTimeStatus(penugasan({ due_at: "2026-11-29T00:30:00+07:00" }), NOW);
  check("tenggat hari ini (walau jamnya lewat) → berakhir_hari_ini", hariIni.kind === "berakhir_hari_ini", JSON.stringify(hariIni));

  const lewat = assignmentTimeStatus(penugasan({ due_at: "2026-11-27T23:59:00+07:00" }), NOW);
  check("tenggat 2 hari lalu → lewat_tenggat, 2 hari", lewat.kind === "lewat_tenggat" && lewat.days_overdue === 2, JSON.stringify(lewat));

  const objek = assignmentTimeStatus(
    { opens_at: new Date("2026-11-20T08:00:00+07:00"), due_at: new Date("2026-11-28T23:59:00+07:00") },
    NOW,
  );
  check("masukan Date (bukan string) diterima → lewat 1 hari", objek.kind === "lewat_tenggat" && objek.days_overdue === 1, JSON.stringify(objek));
}

// ---------------------------------------------------------------------------
console.log("Case 3: definisi terbuka + urutan panel");
{
  check("terbit + sudah dibuka → terbuka", isOpenAssignment(penugasan(), NOW) === true);
  check("draf tidak terbuka", isOpenAssignment(penugasan({ status: "draf" }), NOW) === false);
  check("ditutup tidak terbuka", isOpenAssignment(penugasan({ status: "ditutup" }), NOW) === false);
  check("terbit tapi belum jadwal buka → tidak terbuka",
    isOpenAssignment(penugasan({ opens_at: "2026-11-29T15:00:00+07:00" }), NOW) === false);

  const daftar = openAssignments([
    penugasan({ id: 10, due_at: "2026-12-10T23:59:00+07:00" }),
    penugasan({ id: 11, due_at: "2026-11-28T23:59:00+07:00" }),
    penugasan({ id: 12, due_at: "2026-11-25T23:59:00+07:00" }),
    penugasan({ id: 13, due_at: "2026-12-01T23:59:00+07:00" }),
    penugasan({ id: 14, status: "ditutup", due_at: "2026-11-24T23:59:00+07:00" }),
    penugasan({ id: 15, opens_at: "2026-12-01T08:00:00+07:00", due_at: "2026-12-20T23:59:00+07:00" }),
  ], NOW);
  check("hanya yang terbuka yang lolos (4 dari 6)", daftar.length === 4, String(daftar.length));
  check("urutan: lewat paling lama → lewat baru → tenggat terdekat → terjauh",
    daftar.map((a) => a.id).join(",") === "12,11,13,10", daftar.map((a) => a.id).join(","));
}

// ---------------------------------------------------------------------------
console.log("Case 4: aturan Perlu perhatian");
{
  const items = attentionItems([
    // Aturan 1: lewat tenggat 2 hari.
    penugasan({ id: 20, due_at: "2026-11-27T23:59:00+07:00", submitted_count: 3, graded_count: 3 }),
    // Aturan 2: 2 lembar belum dinilai, tertua 3 hari lalu (> 48 jam).
    penugasan({ id: 21, submitted_count: 5, graded_count: 3, oldest_ungraded_at: "2026-11-26T10:00:00+07:00" }),
    // Aturan 3: dibuka 3 hari lalu, nol pengumpulan.
    penugasan({ id: 22, opens_at: "2026-11-26T08:00:00+07:00" }),
    // Bukan perhatian: antrean baru 47 jam.
    penugasan({ id: 23, submitted_count: 2, graded_count: 1, oldest_ungraded_at: "2026-11-27T13:00:00+07:00" }),
    // Bukan perhatian: tepat 48 jam (ambang harus terlampaui).
    penugasan({ id: 24, submitted_count: 2, graded_count: 1, oldest_ungraded_at: "2026-11-27T12:00:00+07:00" }),
    // Bukan perhatian: baru 2 hari dibuka walau sepi.
    penugasan({ id: 25, opens_at: "2026-11-27T08:00:00+07:00" }),
    // Bukan perhatian: sudah ditutup walau lewat tenggat.
    penugasan({ id: 26, status: "ditutup", due_at: "2026-11-20T23:59:00+07:00" }),
    // Dua aturan sekaligus: lewat tenggat + antrean menua.
    penugasan({ id: 27, due_at: "2026-11-26T23:59:00+07:00", submitted_count: 4, graded_count: 1, oldest_ungraded_at: "2026-11-25T09:00:00+07:00" }),
  ], NOW);

  const ringkas = items.map((item) => `${item.assignment_id}:${item.rule}`);
  check("urutan urgensi: aturan 1 (paling lama lewat dulu), aturan 2, aturan 3",
    ringkas.join(",") === "27:lewat_tenggat,20:lewat_tenggat,27:antrean_menilai,21:antrean_menilai,22:sepi",
    ringkas.join(","));

  const antrean21 = items.find((item) => item.assignment_id === 21);
  check("aturan 2 membawa jumlah belum dinilai + tanggal tertua ISO",
    antrean21 !== undefined && antrean21.ungraded_count === 2 && antrean21.oldest_ungraded_at === new Date("2026-11-26T10:00:00+07:00").toISOString(),
    JSON.stringify(antrean21));

  const sepi22 = items.find((item) => item.assignment_id === 22);
  check("aturan 3 membawa lama dibuka (3 hari)", sepi22 !== undefined && sepi22.days_open === 3, JSON.stringify(sepi22));

  check("daftar kosong → tanpa item", attentionItems([], NOW).length === 0);
  check("penugasan tenang → tanpa item",
    attentionItems([penugasan({ id: 30, submitted_count: 4, graded_count: 4 })], NOW).length === 0);
}

// ---------------------------------------------------------------------------
console.log("Case 5: kabel statis payload + tanpa migrasi");
{
  check("pemuat rollup menghitung target_count dari daftar unit gabungan",
    rollupLib.includes("target_count: combined.length"));
  check("pemuat rollup menghitung oldest_ungraded_at lewat penurun murni",
    rollupLib.includes("oldest_ungraded_at: deriveOldestUngradedAt(combined)"));
  check("serialisasi mengirim target_count + oldest_ungraded_at (dan bawaan kosongnya)",
    assignmentsRoute.includes("target_count: gradingView.target_count")
      && assignmentsRoute.includes("oldest_ungraded_at: gradingView.oldest_ungraded_at")
      && assignmentsRoute.includes("target_count: 0, oldest_ungraded_at: null"));
  const journal = JSON.parse(read("../../../../packages/db/migrations/meta/_journal.json"));
  check("jurnal migrasi tetap 27 entri, terakhir 0026_arsip_notifikasi_swipe (tanpa migrasi baru)",
    journal.entries.length === 27 && journal.entries[journal.entries.length - 1].tag === "0026_arsip_notifikasi_swipe");
}

console.log(`\nHasil: ${passed} lulus, ${failed} gagal, ${passed + failed} total`);
process.exit(failed > 0 ? 1 : 0);
