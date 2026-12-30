// Static source test for mobile shell phase 2 (calon v1.1.1).
// Run with bun from apps/web: bun lib/mobile-shell-fase2.test.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const read = (path) => readFileSync(join(here, path), "utf8");
const css = read("../app/globals.css");
const murid = read("../app/murid/page.tsx");
const shell = read("../components/MobileShell.tsx");
const guruNav = read("../components/GuruMobileNav.tsx");
const guruPage = read("../app/guru/page.tsx");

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

console.log("Shell mobile fase 2 — tes statis sumber:");
check("bottom sheet bersama", shell.includes("export function MobileBottomSheet"));
check("sheet bisa digeser tutup", shell.includes("dragY > 90") && shell.includes("mobile-bottom-sheet-handle"));
check("sheet Escape dan kunci gulir", shell.includes('event.key === "Escape"') && shell.includes('document.body.style.overflow = "hidden"'));
check("detail materi memakai sheet mockup", murid.includes("<ModuleSheetContent module={selectedModule}") && murid.includes("Mulai LKPD") && murid.includes("Baca materi dulu") && murid.includes("TUJUAN") && murid.includes("ALOKASI") && murid.includes("PROGRES"));
check("detail tugas memakai sheet mockup", murid.includes("<AssignmentSheetContent assignment={selectedAssignment}") && murid.includes("Kerjakan sekarang") && murid.includes("Nanti saja") && murid.includes("TENGGAT") && murid.includes("KONTEKS"));
check("ketuk kartu hanya mencegat mobile", (murid.match(/window\.matchMedia\("\(max-width: 760px\)"\)/g) ?? []).length >= 4);
check("materi terkini scroll snap", murid.includes("content-list mobile-snap-row") && css.includes("scroll-snap-type: x mandatory"));
check("chip guru dan tab hasil scroll snap", css.includes(".mobile-shell .topic-chip-row") && css.includes(".mobile-shell .hasil-tabs") && css.includes("scroll-snap-type: x proximity"));
check("sheet buat baru guru memakai sheet bersama", guruNav.includes("<MobileBottomSheet") && guruNav.includes("Buat baru") && ["Materi baru", "LKPD baru", "Penugasan baru", "Kelas baru"].every((label) => guruNav.includes(label)));
check("sheet detail beranda guru", guruPage.includes("berandaDetail") && guruPage.includes("Buka editor materi") && guruPage.includes("Buka editor LKPD") && guruPage.includes("Tugaskan ke kelas") && guruPage.includes("Nanti saja"));
check("rel beranda guru scroll snap", guruPage.includes("mobile-snap-row guru-rail") && css.includes(".guru-rail > .guru-rail-card"));
check("sheet menghormati safe-area", css.includes("env(safe-area-inset-bottom)") && css.includes(".mobile-bottom-sheet"));
check("reduced motion mematikan sheet", /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.mobile-bottom-sheet \{\s*animation: none;/.test(css));
check("pull-to-refresh tidak ditambahkan", !css.includes("pull-to-refresh") && !shell.includes("pullToRefresh"));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
