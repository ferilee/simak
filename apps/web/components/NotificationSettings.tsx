"use client";

import { useEffect, useState } from "react";
import { Modal } from "./Modal";
import {
  currentPushSubscription,
  disablePushNotifications,
  enablePushNotifications,
  fetchNotificationInbox,
  fetchNotificationServerStatus,
  isIosDevice,
  isStandaloneWebApp,
  pushSupported,
  sendTestPushNotification,
  syncCurrentPushSubscription,
  updateNotificationInboxItem,
  type NotificationInboxItem,
  type NotificationServerStatus,
} from "../lib/notifications";

type BusyAction = "enable" | "disable" | "test" | null;

export function NotificationSettings({ variant = "modal" }: { variant?: "modal" | "page" }) {
  const [open, setOpen] = useState(false);
  const [serverStatus, setServerStatus] = useState<NotificationServerStatus | null>(null);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("unsupported");
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [message, setMessage] = useState("");
  const [iosNeedsInstall, setIosNeedsInstall] = useState(false);
  const [inboxItems, setInboxItems] = useState<NotificationInboxItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [dismissedItem, setDismissedItem] = useState<NotificationInboxItem | null>(null);

  async function refresh(syncExisting = false) {
    const supported = pushSupported();
    setPermission(supported ? Notification.permission : "unsupported");
    setIosNeedsInstall(isIosDevice() && !isStandaloneWebApp());
    if (!supported) {
      setSubscribed(false);
      return;
    }
    if (syncExisting) {
      await syncCurrentPushSubscription().catch(() => false);
    }
    const subscription = await currentPushSubscription().catch(() => null);
    setSubscribed(Boolean(subscription) && Notification.permission === "granted");
  }

  // Pintu lain (menu Profil guru mobile) membuka modal yang sama
  // lewat peristiwa jendela ini; hanya varian modal yang mendengar.
  useEffect(() => {
    if (variant !== "modal") return;
    const onOpenRequest = () => {
      setOpen(true);
      void refresh(false);
      void loadInbox();
    };
    window.addEventListener("simak-open-notifications", onOpenRequest);
    return () => window.removeEventListener("simak-open-notifications", onOpenRequest);
    // refresh/loadInbox stabil secara perilaku; cukup pasang sekali.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variant]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const status = await fetchNotificationServerStatus();
        if (!cancelled) setServerStatus(status);
      } catch {
        if (!cancelled) setServerStatus({ enabled: false, public_key: null });
      }
      if (!cancelled) {
        await refresh(true);
        await loadInbox();
      }
    })();
    return () => {
      cancelled = true;
    };
    // refresh hanya membaca keadaan browser dan mengikat subscription lama
    // ke akun yang sedang masuk; cukup sekali saat kepala halaman tampil.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadInbox() {
    try {
      const inbox = await fetchNotificationInbox();
      setInboxItems(inbox.items);
      setUnreadCount(inbox.unread_count);
    } catch {
      // Arsip gagal dimuat tidak boleh mengganggu aktivasi notifikasi.
    }
  }

  async function openInboxItem(item: NotificationInboxItem) {
    setInboxItems((items) => items.map((entry) => entry.id === item.id ? { ...entry, read_at: new Date().toISOString() } : entry));
    setUnreadCount((count) => Math.max(0, count - (item.read_at ? 0 : 1)));
    await updateNotificationInboxItem(item.id, "read").catch(() => undefined);
    window.location.assign(item.url.startsWith("/") ? item.url : "/");
  }

  async function dismissInboxItem(item: NotificationInboxItem) {
    setInboxItems((items) => items.filter((entry) => entry.id !== item.id));
    setUnreadCount((count) => Math.max(0, count - (item.read_at ? 0 : 1)));
    setDismissedItem(item);
    try {
      await updateNotificationInboxItem(item.id, "dismiss");
    } catch {
      setInboxItems((items) => [item, ...items]);
      setDismissedItem(null);
      setMessage("Pemberitahuan belum dapat disembunyikan. Coba lagi.");
    }
  }

  async function restoreDismissedItem() {
    if (!dismissedItem) return;
    const item = dismissedItem;
    setDismissedItem(null);
    setInboxItems((items) => [item, ...items.filter((entry) => entry.id !== item.id)]);
    try {
      await updateNotificationInboxItem(item.id, "restore");
      await loadInbox();
    } catch {
      setMessage("Pemberitahuan belum dapat dikembalikan. Coba lagi.");
    }
  }

  async function enable() {
    setMessage("");
    if (!serverStatus?.enabled || !serverStatus.public_key) {
      setMessage("Notifikasi belum diaktifkan pengelola SIMAK.");
      return;
    }
    if (iosNeedsInstall) {
      setMessage("Di iPhone/iPad, tambahkan SIMAK ke Layar Utama lalu buka ikonnya sebelum mengaktifkan notifikasi.");
      return;
    }
    setBusy("enable");
    try {
      await enablePushNotifications(serverStatus.public_key);
      await refresh(false);
      setMessage("Notifikasi browser diizinkan dan perangkat ini berhasil terdaftar.");
    } catch (error) {
      await refresh(false);
      setMessage(error instanceof Error ? error.message : "Notifikasi belum dapat diaktifkan.");
    } finally {
      setBusy(null);
    }
  }

  async function disable() {
    setBusy("disable");
    setMessage("");
    try {
      await disablePushNotifications();
      await refresh(false);
      setMessage("Notifikasi untuk perangkat ini sudah dinonaktifkan.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Notifikasi belum dapat dinonaktifkan.");
    } finally {
      setBusy(null);
    }
  }

  async function test() {
    setBusy("test");
    setMessage("");
    try {
      const result = await sendTestPushNotification();
      await loadInbox();
      setMessage(result.failed > 0 || result.removed > 0
        ? "Notifikasi uji diterima layanan push untuk sebagian perangkat. Periksa pemberitahuan di perangkat ini."
        : "Notifikasi uji diterima layanan push. Periksa pemberitahuan di perangkat ini.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Notifikasi uji belum dapat dikirim.");
    } finally {
      setBusy(null);
    }
  }

  const permissionGranted = permission === "granted";
  const permissionDenied = permission === "denied";
  const unsupported = permission === "unsupported" && !iosNeedsInstall;

  const content = (
    <>
      <div className="notifikasi-steps">
        <section className="notifikasi-step">
          <span className={`notifikasi-step-number ${permissionGranted ? "is-done" : ""}`}>{permissionGranted ? "✓" : "1"}</span>
          <div>
            <h3>Izinkan Notifikasi Browser</h3>
            <p>Aktifkan izin notifikasi di browser Anda agar dapat menerima pemberitahuan penting.</p>
            {permissionGranted ? <p className="notifikasi-success">✓ Notifikasi browser diizinkan!</p> : null}
            {permissionDenied ? (
              <p className="notifikasi-warning">
                Izin notifikasi sedang ditolak. Ubah izin situs SIMAK menjadi “Izinkan” di pengaturan browser/perangkat, lalu kembali ke sini.
              </p>
            ) : null}
          </div>
        </section>

        <section className="notifikasi-step">
          <span className={`notifikasi-step-number ${subscribed ? "is-done" : ""}`}>{subscribed ? "✓" : "2"}</span>
          <div>
            <h3>Daftarkan Perangkat Ini</h3>
            <p>Daftarkan perangkat ini untuk menerima pemberitahuan penugasan dan tenggat, bahkan saat SIMAK ditutup.</p>
            {subscribed ? <p className="notifikasi-success">✓ Perangkat berhasil terdaftar!</p> : null}
          </div>
        </section>
      </div>

      {iosNeedsInstall ? (
        <div className="notifikasi-note">
          <strong>Khusus iPhone/iPad:</strong> buka SIMAK di Safari, pilih <strong>Bagikan → Tambahkan ke Layar Utama</strong>, lalu buka ikon SIMAK dari Layar Utama dan aktifkan notifikasi dari sana.
        </div>
      ) : null}
      {unsupported ? (
        <div className="notifikasi-note">Browser ini belum mendukung notifikasi SIMAK. Coba Chrome, Edge, Firefox, atau Safari versi terbaru.</div>
      ) : null}
      {serverStatus && !serverStatus.enabled ? (
        <div className="notifikasi-note">Notifikasi belum diaktifkan pengelola SIMAK. Tombol ini akan berfungsi setelah konfigurasi server dilengkapi.</div>
      ) : null}
      {message ? <p className="notifikasi-message" role="status">{message}</p> : null}

      <section className="notifikasi-inbox" aria-label="Pemberitahuan terakhir">
        <div className="notifikasi-inbox-head">
          <h3>Pemberitahuan terakhir</h3>
          {unreadCount > 0 ? <span>{unreadCount} belum dibaca</span> : null}
        </div>
        {dismissedItem ? (
          <div className="notifikasi-undo" role="status">
            <span>Pemberitahuan disembunyikan.</span>
            <button type="button" onClick={() => void restoreDismissedItem()}>Urungkan</button>
          </div>
        ) : null}
        {inboxItems.length === 0 ? (
          <p className="notifikasi-inbox-empty">Belum ada pemberitahuan. Penugasan dan pengingat tenggat akan tersimpan di sini.</p>
        ) : (
          <div className="notifikasi-inbox-list">
            {inboxItems.map((item) => (
              <NotificationInboxRow
                key={item.id}
                item={item}
                onOpen={() => void openInboxItem(item)}
                onDismiss={() => void dismissInboxItem(item)}
              />
            ))}
          </div>
        )}
        <p className="notifikasi-inbox-hint">Geser pemberitahuan ke kiri untuk menyembunyikannya.</p>
      </section>

      <div className="notifikasi-actions">
        {!subscribed ? (
          <button
            type="button"
            className="button"
            disabled={busy !== null || permissionDenied || unsupported || !serverStatus?.enabled}
            onClick={() => void enable()}
          >
            {busy === "enable" ? "Mengaktifkan…" : "Aktifkan notifikasi"}
          </button>
        ) : (
          <>
            <button type="button" className="button" disabled={busy !== null} onClick={() => void test()}>
              {busy === "test" ? "Mengirim…" : "Kirim notifikasi uji"}
            </button>
            <button type="button" className="button button-secondary" disabled={busy !== null} onClick={() => void disable()}>
              {busy === "disable" ? "Menonaktifkan…" : "Nonaktifkan di perangkat ini"}
            </button>
          </>
        )}
      </div>
    </>
  );

  if (variant === "page") {
    return <section className="notifikasi-page-panel" aria-label="Notifikasi SIMAK">{content}</section>;
  }

  return (
    <>
      <button
        type="button"
        className="button button-secondary notifikasi-trigger"
        onClick={() => {
          setOpen(true);
          void refresh(false);
          void loadInbox();
        }}
        aria-label="Pengaturan notifikasi"
        title="Pengaturan notifikasi"
      >
        <svg className="notifikasi-trigger-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10.3 21a2 2 0 0 0 3.4 0" />
          <path d="M3.3 15.3a1.8 1.8 0 0 0 1.3 3H19.4a1.8 1.8 0 0 0 1.3-3C19.5 14 19 12.7 19 11V9a7 7 0 1 0-14 0v2c0 1.7-.5 3-1.7 4.3Z" />
        </svg>
        <span>Notifikasi</span>
        {subscribed ? <span className="notifikasi-trigger-dot" aria-label="aktif" /> : null}
        {unreadCount > 0 ? <span className="notifikasi-trigger-badge" aria-label={`${unreadCount} pemberitahuan belum dibaca`}>{unreadCount > 99 ? "99+" : unreadCount}</span> : null}
      </button>

      <Modal
        open={open}
        title="Aktifkan Notifikasi"
        subtitle="Pemberitahuan penugasan dan tenggat di perangkat ini"
        onClose={() => setOpen(false)}
        footer={(
          <>
            <span className="notifikasi-footer-note">Izin dapat dicabut kapan saja.</span>
            <button type="button" className="button button-secondary" onClick={() => setOpen(false)}>
              ✓ Selesai
            </button>
          </>
        )}
      >
        {content}
      </Modal>
    </>
  );
}


function NotificationInboxRow({
  item,
  onOpen,
  onDismiss,
}: {
  item: NotificationInboxItem;
  onOpen: () => void;
  onDismiss: () => void;
}) {
  const [dragX, setDragX] = useState(0);
  const [dragStartX, setDragStartX] = useState<number | null>(null);
  const [dragged, setDragged] = useState(false);
  const time = new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(new Date(item.scheduled_for));

  return (
    <article
      className={`notifikasi-inbox-item${item.read_at ? "" : " is-unread"}`}
      style={{ transform: `translateX(${dragX}px)` }}
      onPointerDown={(event) => {
        setDragStartX(event.clientX);
        setDragged(false);
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (dragStartX === null) return;
        const next = Math.min(0, event.clientX - dragStartX);
        if (Math.abs(next) > 6) setDragged(true);
        setDragX(next);
      }}
      onPointerUp={() => {
        if (dragX < -80) onDismiss();
        setDragStartX(null);
        setDragX(0);
      }}
      onPointerCancel={() => {
        setDragStartX(null);
        setDragX(0);
      }}
    >
      <button
        type="button"
        className="notifikasi-inbox-open"
        onClick={() => {
          if (!dragged) onOpen();
        }}
      >
        <span className="notifikasi-inbox-title">{item.title}</span>
        <span className="notifikasi-inbox-body">{item.body}</span>
        <span className="notifikasi-inbox-time">{time} WIB{item.read_at ? "" : " · Belum dibaca"}</span>
      </button>
      <button
        type="button"
        className="notifikasi-inbox-dismiss"
        aria-label={`Sembunyikan pemberitahuan: ${item.title}`}
        onClick={onDismiss}
      >
        ×
      </button>
    </article>
  );
}
