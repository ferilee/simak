// Tests for aktivasi notifikasi Web Push sisi web.
// Run with bun from apps/web: bun lib/notifikasi-push.test.mjs
import { readFileSync } from "node:fs";

globalThis.window = globalThis;
const { urlBase64ToUint8Array } = await import("./notifications.ts");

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

console.log("Kasus A: konversi VAPID public key");
check("base64url tanpa padding terurai", [...urlBase64ToUint8Array("AQID")].join(",") === "1,2,3");
check("karakter - dan _ ditangani", [...urlBase64ToUint8Array("-_8")].join(",") === "251,255");

console.log("Kasus B: modal aktivasi dua langkah");
const component = read("../components/NotificationSettings.tsx");
const modal = read("../components/Modal.tsx");
check("langkah izin browser tampil", component.includes("Izinkan Notifikasi Browser"));
check("langkah pendaftaran perangkat tampil", component.includes("Daftarkan Perangkat Ini"));
check("status sukses meniru pola dua langkah", component.includes("Notifikasi browser diizinkan!") && component.includes("Perangkat berhasil terdaftar!"));
check("petunjuk iPhone Layar Utama tampil", component.includes("Tambahkan ke Layar Utama"));
check("ada notifikasi uji dan nonaktifkan", component.includes("Kirim notifikasi uji") && component.includes("Nonaktifkan di perangkat ini"));

console.log("Kasus C: service worker dan perangkat bersama");
const sw = read("../public/sw.js");
const lib = read("./notifications.ts");
const guru = read("../app/guru/page.tsx");
const murid = read("../app/murid/page.tsx");
const muridHeader = read("../components/MuridHeader.tsx");
const profil = read("../app/murid/profil/page.tsx");
const notifikasiPage = read("../app/murid/notifikasi/page.tsx");
check("service worker menangani push dan klik", sw.includes('addEventListener("push"') && sw.includes('addEventListener("notificationclick"'));
check("klik hanya membuka URL internal", sw.includes("safeNotificationUrl") && sw.includes("url.origin !== self.location.origin"));
check("subscription lama diikat ulang ke akun aktif", lib.includes("syncCurrentPushSubscription"));
check("keluar mencabut subscription perangkat", guru.includes("disablePushNotificationsForLogout") && muridHeader.includes("disablePushNotificationsForLogout") && profil.includes("disablePushNotificationsForLogout"));
check("notifikasi ada di ruang guru dan halaman murid", guru.includes("<NotificationSettings />") && muridHeader.includes("<NotificationSettings />") && notifikasiPage.includes('<NotificationSettings variant="page" />'));
check("hasil uji menyatakan diterima layanan push", component.includes("diterima layanan push") && lib.includes("Promise<TestPushResult>"));
check("fallback fetch selalu mengembalikan Response", sw.includes('CACHE_VERSION = "simak-pwa-v3"') && sw.includes("new Response(") && sw.includes("status: 503"));
check("arsip pemberitahuan tampil di modal", component.includes("Pemberitahuan terakhir") && component.includes("fetchNotificationInbox"));
check("swipe kiri dan Urungkan tersedia", component.includes("dragX < -80") && component.includes("Urungkan") && component.includes('"restore"'));
check("modal diportal ke body agar tidak tertutup kartu halaman", modal.includes("createPortal") && modal.includes("document.body"));
check("badge belum dibaca tampil", component.includes("notifikasi-trigger-badge") && component.includes("unreadCount"));
check("tidak memakai regex lookbehind", !`${component}\n${lib}\n${sw}`.includes("(?<"));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
