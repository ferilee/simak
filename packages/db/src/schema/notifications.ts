import {
  bigint,
  char,
  datetime,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import { assignments } from "./assignments";
import { users } from "./users";

// Subscription Web Push satu browser/perangkat. Endpoint adalah URL
// capability dari push service browser dan diperlakukan sebagai rahasia:
// tidak pernah dikirim kembali ke klien atau ditulis ke log. Hash endpoint
// menjadi kunci upsert agar perangkat bersama dapat diikat ulang ke akun
// yang sedang masuk tanpa membuat baris ganda.
export const pushSubscriptions = mysqlTable(
  "push_subscriptions",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    userId: bigint("user_id", { mode: "number" })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    endpointHash: char("endpoint_hash", { length: 64 }).notNull(),
    p256dh: varchar("p256dh", { length: 255 }).notNull(),
    auth: varchar("auth", { length: 255 }).notNull(),
    userAgent: varchar("user_agent", { length: 512 }),
    platform: varchar("platform", { length: 64 }),
    lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
    disabledAt: timestamp("disabled_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (t) => [
    uniqueIndex("push_subscriptions_endpoint_hash_unique").on(t.endpointHash),
    index("push_subscriptions_user_idx").on(t.userId, t.disabledAt),
  ],
);

// Satu kejadian notifikasi untuk satu penerima. Baris ini adalah kunci
// dedupe sekaligus antrean pengiriman: penjadwal boleh berjalan berulang
// atau API boleh restart tanpa mengirim pengingat yang sama berkali-kali.
// Payload yang disimpan hanya judul penugasan, tenggat, dan jumlah agregat;
// nilai dan data pribadi murid tidak masuk notifikasi.
export const pushNotificationEvents = mysqlTable(
  "push_notification_events",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    userId: bigint("user_id", { mode: "number" })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    assignmentId: bigint("assignment_id", { mode: "number" }).references(() => assignments.id, {
      onDelete: "set null",
    }),
    eventKey: varchar("event_key", { length: 191 }).notNull(),
    eventType: mysqlEnum("event_type", [
      "assignment_opened",
      "deadline_24h",
      "deadline_3h",
      "teacher_deadline_24h",
      "teacher_deadline_3h",
      "test",
    ]).notNull(),
    title: varchar("title", { length: 160 }).notNull(),
    body: varchar("body", { length: 320 }).notNull(),
    url: varchar("url", { length: 512 }).notNull(),
    tag: varchar("tag", { length: 128 }).notNull(),
    status: mysqlEnum("status", ["pending", "sent", "failed", "skipped"]).notNull().default("pending"),
    attempts: int("attempts").notNull().default(0),
    lastError: varchar("last_error", { length: 500 }),
    scheduledFor: datetime("scheduled_for", { mode: "date" }).notNull(),
    sentAt: timestamp("sent_at"),
    // Arsip pemberitahuan di dalam SIMAK. read_at menandai item sudah
    // dibuka; dismissed_at menyembunyikan item sesudah swipe/hapus dan
    // dapat dikosongkan lagi oleh tombol Urungkan.
    readAt: timestamp("read_at"),
    dismissedAt: timestamp("dismissed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (t) => [
    uniqueIndex("push_notification_events_user_key_unique").on(t.userId, t.eventKey),
    index("push_notification_events_due_idx").on(t.status, t.scheduledFor),
    index("push_notification_events_assignment_idx").on(t.assignmentId, t.eventType),
    index("push_notification_events_inbox_idx").on(t.userId, t.dismissedAt, t.scheduledFor),
  ],
);
