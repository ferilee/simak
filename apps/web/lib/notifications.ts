import { apiRequest } from "./api";

export type NotificationServerStatus = {
  enabled: boolean;
  public_key: string | null;
};

type NotificationStatusResponse = {
  ok: true;
  data: NotificationServerStatus;
};

export function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function isStandaloneWebApp(): boolean {
  if (typeof window === "undefined") return false;
  const navigatorWithStandalone = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches
    || navigatorWithStandalone.standalone === true;
}

export function pushSupported(): boolean {
  return typeof window !== "undefined"
    && "serviceWorker" in navigator
    && "PushManager" in window
    && "Notification" in window;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function fetchNotificationServerStatus(): Promise<NotificationServerStatus> {
  const response = await apiRequest<NotificationStatusResponse>("/notifications/status");
  return response.data;
}

export async function currentPushSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

async function saveSubscription(subscription: PushSubscription): Promise<void> {
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new Error("Browser tidak memberikan data pendaftaran notifikasi yang lengkap.");
  }
  await apiRequest("/notifications/subscriptions", {
    method: "POST",
    body: JSON.stringify({
      endpoint: json.endpoint,
      keys: {
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
      },
      platform: navigator.platform || null,
    }),
  });
}

/**
 * Ikat ulang subscription yang sudah ada ke akun yang sedang masuk. Ini
 * menjaga perangkat bersama tetap benar ketika akun berganti.
 */
export async function syncCurrentPushSubscription(): Promise<boolean> {
  const subscription = await currentPushSubscription();
  if (!subscription || Notification.permission !== "granted") return false;
  await saveSubscription(subscription);
  return true;
}

export async function enablePushNotifications(publicKey: string): Promise<void> {
  if (!pushSupported()) {
    throw new Error("Browser ini belum mendukung notifikasi SIMAK.");
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Izin notifikasi belum diberikan.");
  }
  const registration = await navigator.serviceWorker.ready;
  const applicationServerKey = urlBase64ToUint8Array(publicKey);
  let subscription = await registration.pushManager.getSubscription();
  const existingKey = subscription?.options.applicationServerKey;
  if (subscription && existingKey) {
    const existingBytes = new Uint8Array(existingKey);
    const sameKey = existingBytes.length === applicationServerKey.length
      && existingBytes.every((value, index) => value === applicationServerKey[index]);
    if (!sameKey) {
      await subscription.unsubscribe().catch(() => false);
      subscription = null;
    }
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    });
  }
  await saveSubscription(subscription);
}

export async function disablePushNotifications(): Promise<void> {
  const subscription = await currentPushSubscription();
  if (!subscription) return;
  try {
    await apiRequest("/notifications/subscriptions", {
      method: "DELETE",
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    });
  } finally {
    await subscription.unsubscribe().catch(() => false);
  }
}

/**
 * Dipanggil sebelum Keluar. Kegagalan jaringan tidak boleh menjebak
 * pengguna di sesi lama, tetapi subscription lokal tetap dicabut agar
 * pemakai perangkat berikutnya tidak menerima notifikasi akun sebelumnya.
 */
export async function disablePushNotificationsForLogout(): Promise<void> {
  try {
    await disablePushNotifications();
  } catch {
    try {
      const subscription = await currentPushSubscription();
      await subscription?.unsubscribe().catch(() => false);
    } catch {
      // Keluar tetap dilanjutkan.
    }
  }
}

export interface TestPushResult {
  sent: number;
  failed: number;
  removed: number;
  skipped: number;
}

export async function sendTestPushNotification(): Promise<TestPushResult> {
  const response = await apiRequest<{ ok: true; data: TestPushResult }>("/notifications/test", { method: "POST" });
  return response.data;
}

export interface NotificationInboxItem {
  id: number;
  event_type: "assignment_opened" | "deadline_24h" | "deadline_3h" | "teacher_deadline_24h" | "teacher_deadline_3h" | "test";
  title: string;
  body: string;
  url: string;
  scheduled_for: string;
  sent_at: string | null;
  read_at: string | null;
}

export interface NotificationInbox {
  items: NotificationInboxItem[];
  unread_count: number;
}

export async function fetchNotificationInbox(): Promise<NotificationInbox> {
  const response = await apiRequest<{ ok: true; data: NotificationInbox }>("/notifications/inbox");
  return response.data;
}

export async function updateNotificationInboxItem(
  id: number,
  action: "read" | "dismiss" | "restore",
): Promise<void> {
  await apiRequest(`/notifications/inbox/${id}/${action}`, { method: "POST" });
}
