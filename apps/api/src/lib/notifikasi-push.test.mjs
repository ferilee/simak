// Tests for notifikasi Web Push SIMAK.
// Run with bun from apps/api: bun src/lib/notifikasi-push.test.mjs
import { readFileSync } from "node:fs";
import {
  assignmentOpenedEventKey,
  assignmentOpenedPayload,
  deadlineEventKey,
  deadlinePayload,
  deadlineWindow,
  pushDeliveryOptions,
  teacherDeadlinePayload,
} from "./notifikasi-push-plan.ts";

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
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

const assignment = {
  id: 42,
  title: "LKPD Trigonometri ATP 1.1",
  opensAt: new Date("2026-12-29T00:00:00.000Z"),
  dueAt: new Date("2026-12-31T10:00:00.000Z"),
};

console.log("Kasus A: jendela pengingat tenggat");
check("lebih dari 24 jam belum diingatkan", deadlineWindow(new Date("2026-12-30T09:59:00Z"), assignment.dueAt) === null);
check("tepat 24 jam masuk jendela 24h", deadlineWindow(new Date("2026-12-30T10:00:00Z"), assignment.dueAt) === "24h");
check("tepat 3 jam masuk jendela 3h", deadlineWindow(new Date("2026-12-31T07:00:00Z"), assignment.dueAt) === "3h");
check("proses yang baru hidup di jendela 3h tidak menerima 24h juga", deadlineWindow(new Date("2026-12-31T09:00:00Z"), assignment.dueAt) === "3h");
check("sesudah tenggat tidak diingatkan", deadlineWindow(assignment.dueAt, assignment.dueAt) === null);

console.log("Kasus B: kunci dedupe dan payload aman");
check(
  "kunci penugasan dibuka memuat siklus jadwal",
  assignmentOpenedEventKey(assignment) === `assignment:42:opened:${assignment.opensAt.getTime()}:${assignment.dueAt.getTime()}`,
);
check("kunci tenggat murid dan guru berbeda", deadlineEventKey(42, "3h") !== deadlineEventKey(42, "3h", true));
const opened = assignmentOpenedPayload(assignment);
check("payload dibuka menuju ruang murid", opened.url === "/murid" && opened.body.includes("sudah dibuka"));
check("payload tenggat menyebut belum terkumpul", deadlinePayload(assignment, "3h").body.includes("belum terkumpul"));
const teacher = teacherDeadlinePayload(assignment, "24h", 7);
check("payload guru hanya jumlah agregat", teacher.url === "/guru" && teacher.body.includes("7 murid belum mengumpulkan"));
check("pengingat 3h berurgensi tinggi", pushDeliveryOptions("deadline_3h").urgency === "high");

console.log("Kasus C: penjaga sumber backend");
const core = read("./notifications.ts");
const routes = read("../routes/notifications.ts");
const assignmentRoutes = read("../routes/assignments.ts");
const app = read("../app.ts");
const index = read("../index.ts");
const env = read("./env.ts");
check("subscription di-upsert berdasarkan hash endpoint", core.includes("hashPushEndpoint") && core.includes("onDuplicateKeyUpdate"));
check("subscription 404/410 dibersihkan", core.includes("statusCode === 404 || statusCode === 410"));
check("event diklaim atomik dengan masa sewa", core.includes("EVENT_LEASE_MS") && core.includes("affectedRows(claim) !== 1"));
check("sasaran kelas dan siswa langsung sama-sama ditangani", core.includes("assignment.targetType === \"siswa\"") && core.includes("assignmentClasses"));
check("attempt kelompok terkumpul menandai anggota selesai", core.includes("assignmentGroupMembers") && core.includes('"terkumpul", "dinilai"'));
check("endpoint notifikasi di balik sesi", routes.includes('notificationRoutes.use("*", requireAuth)'));
check("private key tidak dikirim endpoint status", !routes.includes("VAPID_PRIVATE_KEY"));
check("uji gagal semua dibalas 502", routes.includes("result.sent === 0") && routes.includes("gagal diterima layanan push") && routes.includes("}, 502)"));
check("uji tanpa perangkat dibalas 409", routes.includes("Belum ada perangkat yang terdaftar") && routes.includes("}, 409)"));
check("log hasil uji hanya agregat", routes.includes("[notifikasi] hasil uji") && !routes.includes("endpoint: result"));
check("router notifikasi terpasang", app.includes('v1.route("/notifications", notificationRoutes)'));
check("penjadwal dimulai bersama API", index.includes("startNotificationScheduler()"));
check("transisi terbit memicu notifikasi asinkron", assignmentRoutes.includes('current.status !== "terbit" && updated!.status === "terbit"'));
const vapidScript = read("../scripts/generate-vapid.ts");
check("impor web-push kompatibel Bun tanpa default export",
  core.includes('import * as webpush from "web-push"')
  && vapidScript.includes('import * as webpush from "web-push"')
  && !core.includes('import webpush from "web-push"')
  && !vapidScript.includes('import webpush from "web-push"'));
check("VAPID opsional di environment", env.includes("VAPID_PUBLIC_KEY") && env.includes("VAPID_PRIVATE_KEY") && env.includes("VAPID_SUBJECT"));

console.log("Kasus D: migrasi notifikasi");
const journal = JSON.parse(read("../../../../packages/db/migrations/meta/_journal.json"));
const migration = read("../../../../packages/db/migrations/0025_notifikasi_web_push.sql");
check("jurnal 27 entri berakhir 0026_arsip_notifikasi_swipe", journal.entries.length === 27 && journal.entries[26].tag === "0026_arsip_notifikasi_swipe");
check("migrasi membuat tabel subscription dan event", migration.includes("CREATE TABLE `push_subscriptions`") && migration.includes("CREATE TABLE `push_notification_events`"));
check("endpoint hash unik", migration.includes("push_subscriptions_endpoint_hash_unique"));
check("event unik per penerima dan kunci", migration.includes("push_notification_events_user_key_unique"));
const inboxMigration = read("../../../../packages/db/migrations/0026_arsip_notifikasi_swipe.sql");
check("migrasi arsip menambah dibaca dan disembunyikan", inboxMigration.includes("read_at") && inboxMigration.includes("dismissed_at") && inboxMigration.includes("'test'"));
check("arsip hanya milik akun sesi", core.includes("listNotificationInbox") && routes.includes('notificationRoutes.get("/inbox"') && core.includes("eq(pushNotificationEvents.userId, userId)"));
check("arsip mendukung baca sembunyi urungkan", routes.includes('["read", "dismiss", "restore"]') && core.includes("dismissedAt: null"));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
