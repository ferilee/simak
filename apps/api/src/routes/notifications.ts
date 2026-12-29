import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { requireAuth } from "../middleware/auth";
import {
  deletePushSubscription,
  notificationStatus,
  notificationsEnabled,
  runNotificationCycle,
  listNotificationInbox,
  sendTestNotification,
  updateNotificationInboxItem,
  upsertPushSubscription,
} from "../lib/notifications";

// Endpoint notifikasi Web Push untuk guru dan murid. Subscription selalu
// diikat ke akun sesi yang sedang masuk; klien tidak dapat menentukan
// pemilik subscription sendiri.
export const notificationRoutes = new Hono();

const base64Url = /^[A-Za-z0-9_-]+={0,2}$/;

// Endpoint subscription adalah URL yang akan di-POST server. Batasi ke
// push service browser yang dikenal agar endpoint tidak dapat dipakai
// sebagai jalan SSRF ke layanan internal.
function isKnownPushEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return false;
    return url.hostname === "fcm.googleapis.com"
      || url.hostname === "updates.push.services.mozilla.com"
      || url.hostname === "web.push.apple.com"
      || url.hostname.endsWith(".push.apple.com")
      || url.hostname.endsWith(".notify.windows.com");
  } catch {
    return false;
  }
}

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(2048).refine(isKnownPushEndpoint, {
    message: "Endpoint notifikasi browser tidak dikenal.",
  }),
  keys: z.object({
    p256dh: z.string().min(20).max(255).regex(base64Url),
    auth: z.string().min(10).max(255).regex(base64Url),
  }),
  platform: z.string().trim().max(64).optional().nullable(),
});

const deleteSubscriptionSchema = z.object({
  endpoint: z.string().url().max(2048),
});

const lastTestByUser = new Map<number, number>();

notificationRoutes.use("*", requireAuth);

notificationRoutes.get("/status", (c) => {
  return c.json({ ok: true, data: notificationStatus() });
});

notificationRoutes.post("/subscriptions", zValidator("json", subscriptionSchema), async (c) => {
  if (!notificationsEnabled()) {
    return c.json({ ok: false, message: "Notifikasi belum diaktifkan pengelola SIMAK." }, 503);
  }
  const user = c.get("user")!;
  const input = c.req.valid("json");
  await upsertPushSubscription(user.userId, input, c.req.header("user-agent") ?? null);

  // Perangkat yang baru aktif boleh langsung menerima kejadian yang masih
  // menunggu, misalnya penugasan yang dibuka sebelum notifikasi diaktifkan.
  setTimeout(() => {
    void runNotificationCycle().catch(() => undefined);
  }, 0);

  return c.json({ ok: true, data: { subscribed: true } });
});

notificationRoutes.delete("/subscriptions", zValidator("json", deleteSubscriptionSchema), async (c) => {
  const user = c.get("user")!;
  const input = c.req.valid("json");
  await deletePushSubscription(user.userId, input.endpoint);
  return c.json({ ok: true, data: { subscribed: false } });
});

notificationRoutes.get("/inbox", async (c) => {
  const user = c.get("user")!;
  return c.json({ ok: true, data: await listNotificationInbox(user.userId) });
});

notificationRoutes.post("/inbox/:id/:action", async (c) => {
  const user = c.get("user")!;
  const id = Number(c.req.param("id"));
  const action = c.req.param("action");
  if (!Number.isInteger(id) || id <= 0 || !["read", "dismiss", "restore"].includes(action)) {
    return c.json({ ok: false, message: "Pemberitahuan tidak ditemukan." }, 404);
  }
  const updated = await updateNotificationInboxItem(
    user.userId,
    id,
    action as "read" | "dismiss" | "restore",
  );
  if (!updated) return c.json({ ok: false, message: "Pemberitahuan tidak ditemukan." }, 404);
  return c.json({ ok: true, data: { id, action } });
});

notificationRoutes.post("/test", async (c) => {
  if (!notificationsEnabled()) {
    return c.json({ ok: false, message: "Notifikasi belum diaktifkan pengelola SIMAK." }, 503);
  }
  const user = c.get("user")!;
  const now = Date.now();
  const last = lastTestByUser.get(user.userId) ?? 0;
  if (now - last < 60_000) {
    return c.json({ ok: false, message: "Notifikasi uji baru saja dicoba. Tunggu sebentar ya." }, 429);
  }
  lastTestByUser.set(user.userId, now);

  const result = await sendTestNotification(user.userId);
  // Catat hanya ringkasan agregat. Endpoint dan kunci subscription adalah
  // rahasia perangkat dan tidak boleh masuk log.
  console.info("[notifikasi] hasil uji", {
    userId: user.userId,
    sent: result.sent,
    failed: result.failed,
    removed: result.removed,
    skipped: result.skipped,
  });
  if (result.sent === 0 && result.failed === 0 && result.removed === 0) {
    return c.json({ ok: false, message: "Belum ada perangkat yang terdaftar untuk akun ini.", data: result }, 409);
  }
  if (result.sent === 0) {
    return c.json({
      ok: false,
      message: "Notifikasi uji gagal diterima layanan push. Periksa pendaftaran perangkat ini, lalu coba lagi.",
      data: result,
    }, 502);
  }
  return c.json({ ok: true, data: result });
});
