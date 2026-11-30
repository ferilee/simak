// Tests for Rekap per TP di web (lib/rekap-tp.ts + wiring-nya di
// app/guru/page.tsx).
// Run with bun from apps/web:  bun lib/rekap-tp.test.mjs
//
// Yang dikunci di sini:
//  - Opsi TP = topic_group modul guru yang terisi, unik, terurut
//    alfabetis; null/kosong/spasi tidak pernah menjadi opsi.
//  - Jalur unduhan mengarah ke GET /reports/tp dengan classId,
//    topicGroup terkode-URI, dan format.
//  - Wiring halaman: seksi "Rekap per TP" di tab Rentang sesudah
//    seksi rentang tanggal, dua pemilih (kelas aktif + opsi TP),
//    dua tombol unduh nonaktif sampai keduanya dipilih, unduhan
//    meniru pola blob downloadRangeReport + setMessage saat galat.
import { readFileSync } from "node:fs";
import { distinctTopicGroups, tpReportPath } from "./rekap-tp.ts";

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

const modul = (topic_group) => ({ topic_group });

check("opsi TP: unik + terurut alfabetis",
  JSON.stringify(distinctTopicGroups([modul("Matematika Keuangan"), modul("Eksponen"), modul("Matematika Keuangan"), modul("Barisan dan Deret")])) === JSON.stringify(["Barisan dan Deret", "Eksponen", "Matematika Keuangan"]));
check("opsi TP: null/kosong/spasi tersisih",
  JSON.stringify(distinctTopicGroups([modul(null), modul(""), modul("   "), modul("KKA")])) === JSON.stringify(["KKA"]));
check("opsi TP: nama dipangkas spasi tepinya",
  JSON.stringify(distinctTopicGroups([modul("  Eksponen ")])) === JSON.stringify(["Eksponen"]));
check("opsi TP: daftar modul kosong → daftar kosong", JSON.stringify(distinctTopicGroups([])) === "[]");
check("jalur unduhan pdf", tpReportPath(7, "Matematika Keuangan", "pdf") === "/reports/tp?classId=7&topicGroup=Matematika%20Keuangan&format=pdf");
check("jalur unduhan csv + karakter khusus terkode", tpReportPath(3, "Fungsi Komposisi & Invers", "csv") === "/reports/tp?classId=3&topicGroup=Fungsi%20Komposisi%20%26%20Invers&format=csv");

// --- Wiring halaman guru ---------------------------------------------------------
const page = readFileSync(new URL("../app/guru/page.tsx", import.meta.url), "utf8");
check("halaman mengimpor helper rekap-tp", page.includes('from "../../lib/rekap-tp"') && page.includes("distinctTopicGroups") && page.includes("tpReportPath"));
const rentangIdx = page.indexOf("Rekap berdasarkan rentang tanggal");
const tpIdx = page.indexOf("Rekap per TP");
check("seksi Rekap per TP ada sesudah seksi rentang tanggal", rentangIdx >= 0 && tpIdx > rentangIdx);
const tpSection = page.slice(tpIdx, tpIdx + 4000);
check("seksi TP satu tab dengan rentang (hasilTab rentang)", page.slice(Math.max(0, tpIdx - 400), tpIdx).includes('hasilTab === "rentang"'));
check("pemilih kelas memakai kelas aktif guru", tpSection.includes("activeClasses.map"));
check("pemilih TP memakai opsi dari modul guru", tpSection.includes("tpGroupOptions.map"));
check("petunjuk tampil bila belum ada TP", tpSection.includes("belum mempunyai kelompok materi"));
check("dua tombol unduh pdf + csv", tpSection.includes('downloadTpReport("pdf")') && tpSection.includes('downloadTpReport("csv")'));
check("tombol nonaktif sampai kelas + TP dipilih", tpSection.includes("disabled={!tpReady}"));
const downloadFn = page.slice(page.indexOf("async function downloadTpReport"), page.indexOf("async function importRuasScores"));
check("unduhan TP meniru pola blob + credentials include", downloadFn.includes("credentials: \"include\"") && downloadFn.includes("response.blob()") && downloadFn.includes("URL.createObjectURL(blob)"));
check("unduhan TP memakai jalur helper", downloadFn.includes("tpReportPath(tpClassId, tpGroup, format)"));
check("galat unduhan TP lewat setMessage", downloadFn.includes("setMessage(error instanceof Error ? error.message"));

console.log(`\nWeb rekap-tp: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
