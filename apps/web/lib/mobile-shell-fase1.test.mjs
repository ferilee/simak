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
check("header murid sticky mobile", murid.includes("dashboard-header-murid mobile-sticky-header"));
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
check("header menyusut terpasang guru dan murid", guru.includes("<MobileHeaderShrinkGuard />") && murid.includes("<MobileHeaderShrinkGuard />"));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);

