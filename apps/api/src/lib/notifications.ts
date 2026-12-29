import { createHash } from "node:crypto";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import * as webpush from "web-push";
import { db, schema } from "@simak/db";
import { env } from "./env";
import {
  assignmentOpenedEventKey,
  assignmentOpenedPayload,
  deadlineEventKey,
  deadlinePayload,
  deadlineWindow,
  pushDeliveryOptions,
  teacherDeadlinePayload,
  type PushEventType,
  type PushPayloadPlan,
} from "./notifikasi-push-plan";

const {
  assignmentClasses,
  assignmentGroupMembers,
  assignmentGroups,
  assignmentStudents,
  assignments,
  classMembers,
  classes,
  exitTickets,
  pushNotificationEvents,
  pushSubscriptions,
  users,
  worksheetAttempts,
} = schema;

type AssignmentRow = typeof assignments.$inferSelect;
type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;
type PushEventRow = typeof pushNotificationEvents.$inferSelect;

export type PushSubscriptionInput = {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  platform?: string | null;
};

export type PushSendResult = {
  sent: number;
  failed: number;
  removed: number;
  skipped: number;
};

const MAX_EVENT_ATTEMPTS = 5;
const SCHEDULER_INTERVAL_MS = 5 * 60 * 1000;
const EVENT_LEASE_MS = 10 * 60 * 1000;
const RETRY_DELAY_MS = 15 * 60 * 1000;
const NO_SUBSCRIPTION_DELAY_MS = 6 * 60 * 60 * 1000;

let vapidConfiguredFor = "";
let cycleRunning = false;
let schedulerStarted = false;

function vapidConfig() {
  const publicKey = env.VAPID_PUBLIC_KEY;
  const privateKey = env.VAPID_PRIVATE_KEY;
  const subject = env.VAPID_SUBJECT;
  if (!publicKey || !privateKey || !subject) return null;
  if (!subject.startsWith("mailto:") && !subject.startsWith("https://")) return null;
  return { publicKey, privateKey, subject };
}

export function notificationStatus() {
  const config = vapidConfig();
  return {
    enabled: Boolean(config),
    public_key: config?.publicKey ?? null,
  };
}

export function notificationsEnabled(): boolean {
  return Boolean(vapidConfig());
}

function configureVapid(): boolean {
  const config = vapidConfig();
  if (!config) return false;
  const fingerprint = `${config.subject}:${config.publicKey}`;
  if (vapidConfiguredFor !== fingerprint) {
    webpush.setVapidDetails(config.subject, config.publicKey, config.privateKey);
    vapidConfiguredFor = fingerprint;
  }
  return true;
}

export function hashPushEndpoint(endpoint: string): string {
  return createHash("sha256").update(endpoint).digest("hex");
}

function pushTopic(eventKey: string): string {
  return createHash("sha256").update(eventKey).digest("base64url").slice(0, 32);
}

function affectedRows(result: unknown): number {
  const header = (Array.isArray(result) ? result[0] : result) as { affectedRows?: number } | undefined;
  return header?.affectedRows ?? 0;
}

function safeError(error: unknown): string {
  const statusCode = (error as { statusCode?: unknown } | null)?.statusCode;
  const message = error instanceof Error ? error.message : String(error);
  const prefix = typeof statusCode === "number" ? `HTTP ${statusCode}: ` : "";
  return `${prefix}${message}`.replace(/https?:\/\/\S+/g, "[endpoint]").slice(0, 500);
}

export async function upsertPushSubscription(
  userId: number,
  input: PushSubscriptionInput,
  userAgent: string | null,
): Promise<void> {
  const now = new Date();
  const values = {
    userId,
    endpoint: input.endpoint,
    endpointHash: hashPushEndpoint(input.endpoint),
    p256dh: input.keys.p256dh,
    auth: input.keys.auth,
    userAgent: userAgent?.slice(0, 512) ?? null,
    platform: input.platform?.slice(0, 64) ?? null,
    lastSeenAt: now,
    disabledAt: null,
  };
  await db
    .insert(pushSubscriptions)
    .values(values)
    .onDuplicateKeyUpdate({
      set: {
        userId: values.userId,
        endpoint: values.endpoint,
        p256dh: values.p256dh,
        auth: values.auth,
        userAgent: values.userAgent,
        platform: values.platform,
        lastSeenAt: values.lastSeenAt,
        disabledAt: null,
      },
    });
}

export async function deletePushSubscription(userId: number, endpoint: string): Promise<void> {
  await db
    .delete(pushSubscriptions)
    .where(
      and(
        eq(pushSubscriptions.userId, userId),
        eq(pushSubscriptions.endpointHash, hashPushEndpoint(endpoint)),
      ),
    );
}

async function activeSubscriptionsForUser(userId: number): Promise<PushSubscriptionRow[]> {
  return db
    .select()
    .from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), isNull(pushSubscriptions.disabledAt)));
}

async function sendPayloadToSubscriptions(
  subscriptions: PushSubscriptionRow[],
  payload: PushPayloadPlan & { eventType?: PushEventType | "test" },
  eventKey: string,
): Promise<PushSendResult> {
  const result: PushSendResult = { sent: 0, failed: 0, removed: 0, skipped: 0 };
  if (!configureVapid()) {
    result.skipped = subscriptions.length;
    return result;
  }

  const delivery = payload.eventType && payload.eventType !== "test"
    ? pushDeliveryOptions(payload.eventType)
    : { ttl: 60 * 60, urgency: "normal" as const };
  const body = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url,
    tag: payload.tag,
    icon: "/icon-192.png",
    badge: "/icon-192.png",
  });

  await Promise.all(
    subscriptions.map(async (subscription) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: {
              p256dh: subscription.p256dh,
              auth: subscription.auth,
            },
          },
          body,
          {
            TTL: delivery.ttl,
            urgency: delivery.urgency,
            topic: pushTopic(eventKey),
          },
        );
        result.sent += 1;
      } catch (error) {
        const statusCode = (error as { statusCode?: unknown } | null)?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, subscription.id));
          result.removed += 1;
        } else {
          result.failed += 1;
        }
      }
    }),
  );

  return result;
}

export async function sendTestNotification(userId: number): Promise<PushSendResult> {
  const subscriptions = await activeSubscriptionsForUser(userId);
  const now = new Date();
  const eventKey = `test:${userId}:${now.getTime()}`;
  const result = await sendPayloadToSubscriptions(
    subscriptions,
    {
      title: "Notifikasi SIMAK aktif",
      body: "Perangkat ini sudah terdaftar. Pemberitahuan penugasan dan tenggat akan muncul di sini.",
      url: "/",
      tag: "simak-notification-test",
      eventType: "test",
    },
    eventKey,
  );
  await db.insert(pushNotificationEvents).values({
    userId,
    assignmentId: null,
    eventKey,
    eventType: "test",
    title: "Notifikasi SIMAK aktif",
    body: "Perangkat ini sudah terdaftar. Pemberitahuan penugasan dan tenggat akan muncul di sini.",
    url: "/",
    tag: "simak-notification-test",
    status: result.sent > 0 ? "sent" : "failed",
    attempts: 1,
    scheduledFor: now,
    sentAt: result.sent > 0 ? now : null,
  });
  return result;
}

export type NotificationInboxItem = {
  id: number;
  event_type: PushEventRow["eventType"];
  title: string;
  body: string;
  url: string;
  scheduled_for: Date;
  sent_at: Date | null;
  read_at: Date | null;
};

function inboxWhere(userId: number, now: Date) {
  return and(
    eq(pushNotificationEvents.userId, userId),
    isNull(pushNotificationEvents.dismissedAt),
    lte(pushNotificationEvents.scheduledFor, now),
    ne(pushNotificationEvents.status, "skipped"),
  );
}

export async function listNotificationInbox(userId: number): Promise<{
  items: NotificationInboxItem[];
  unread_count: number;
}> {
  const now = new Date();
  const [rows, unreadRows] = await Promise.all([
    db
      .select({
        id: pushNotificationEvents.id,
        eventType: pushNotificationEvents.eventType,
        title: pushNotificationEvents.title,
        body: pushNotificationEvents.body,
        url: pushNotificationEvents.url,
        scheduledFor: pushNotificationEvents.scheduledFor,
        sentAt: pushNotificationEvents.sentAt,
        readAt: pushNotificationEvents.readAt,
      })
      .from(pushNotificationEvents)
      .where(inboxWhere(userId, now))
      .orderBy(desc(pushNotificationEvents.scheduledFor), desc(pushNotificationEvents.id))
      .limit(50),
    db
      .select({ count: sql<number>`count(*)` })
      .from(pushNotificationEvents)
      .where(and(inboxWhere(userId, now), isNull(pushNotificationEvents.readAt))),
  ]);
  return {
    items: rows.map((row) => ({
      id: row.id,
      event_type: row.eventType,
      title: row.title,
      body: row.body,
      url: row.url,
      scheduled_for: row.scheduledFor,
      sent_at: row.sentAt,
      read_at: row.readAt,
    })),
    unread_count: Number(unreadRows[0]?.count ?? 0),
  };
}

export async function updateNotificationInboxItem(
  userId: number,
  eventId: number,
  action: "read" | "dismiss" | "restore",
): Promise<boolean> {
  const now = new Date();
  const values = action === "read"
    ? { readAt: now }
    : action === "dismiss"
      ? { dismissedAt: now, readAt: now }
      : { dismissedAt: null };
  const result = await db
    .update(pushNotificationEvents)
    .set(values)
    .where(and(eq(pushNotificationEvents.id, eventId), eq(pushNotificationEvents.userId, userId)));
  return affectedRows(result) > 0;
}

async function insertEventsIgnoreDuplicates(
  events: Array<typeof pushNotificationEvents.$inferInsert>,
): Promise<void> {
  if (events.length === 0) return;
  await db
    .insert(pushNotificationEvents)
    .values(events)
    .onDuplicateKeyUpdate({
      set: {
        eventKey: sql`event_key`,
      },
    });
}

async function loadAssignmentRecipientIds(assignment: AssignmentRow): Promise<number[]> {
  const rows = assignment.targetType === "siswa"
    ? await db
        .select({ studentId: assignmentStudents.studentId })
        .from(assignmentStudents)
        .innerJoin(users, eq(users.id, assignmentStudents.studentId))
        .where(
          and(
            eq(assignmentStudents.assignmentId, assignment.id),
            eq(users.role, "murid"),
            eq(users.isActive, true),
          ),
        )
    : await db
        .select({ studentId: classMembers.studentId })
        .from(assignmentClasses)
        .innerJoin(classes, eq(classes.id, assignmentClasses.classId))
        .innerJoin(classMembers, eq(classMembers.classId, classes.id))
        .innerJoin(users, eq(users.id, classMembers.studentId))
        .where(
          and(
            eq(assignmentClasses.assignmentId, assignment.id),
            eq(classes.isArchived, false),
            eq(users.role, "murid"),
            eq(users.isActive, true),
          ),
        );
  return [...new Set(rows.map((row) => row.studentId))];
}

async function loadCompletedStudentIds(
  assignment: AssignmentRow,
  recipientIds: number[],
): Promise<Set<number>> {
  const completed = new Set<number>();
  if (recipientIds.length === 0) return completed;

  if (assignment.worksheetId === null) {
    const tickets = await db
      .select({ studentId: exitTickets.studentId })
      .from(exitTickets)
      .where(
        and(
          eq(exitTickets.assignmentId, assignment.id),
          inArray(exitTickets.studentId, recipientIds),
        ),
      );
    for (const ticket of tickets) completed.add(ticket.studentId);
    return completed;
  }

  const individualAttempts = await db
    .select({ studentId: worksheetAttempts.studentId })
    .from(worksheetAttempts)
    .where(
      and(
        eq(worksheetAttempts.worksheetId, assignment.worksheetId),
        inArray(worksheetAttempts.studentId, recipientIds),
        inArray(worksheetAttempts.status, ["terkumpul", "dinilai"]),
      ),
    );
  for (const attempt of individualAttempts) {
    if (attempt.studentId !== null) completed.add(attempt.studentId);
  }

  const submittedGroups = await db
    .select({ groupId: worksheetAttempts.groupId })
    .from(worksheetAttempts)
    .innerJoin(assignmentGroups, eq(assignmentGroups.id, worksheetAttempts.groupId))
    .where(
      and(
        eq(assignmentGroups.assignmentId, assignment.id),
        eq(worksheetAttempts.worksheetId, assignment.worksheetId),
        inArray(worksheetAttempts.status, ["terkumpul", "dinilai"]),
      ),
    );
  const groupIds = submittedGroups
    .map((row) => row.groupId)
    .filter((groupId): groupId is number => groupId !== null);
  if (groupIds.length > 0) {
    const members = await db
      .select({ studentId: assignmentGroupMembers.studentId })
      .from(assignmentGroupMembers)
      .where(
        and(
          eq(assignmentGroupMembers.assignmentId, assignment.id),
          inArray(assignmentGroupMembers.groupId, groupIds),
          inArray(assignmentGroupMembers.studentId, recipientIds),
        ),
      );
    for (const member of members) completed.add(member.studentId);
  }

  return completed;
}

async function ensureAssignmentOpenedEvents(assignment: AssignmentRow, now: Date): Promise<void> {
  if (assignment.status !== "terbit") return;
  if (assignment.opensAt > now || assignment.dueAt <= now) return;
  const recipientIds = await loadAssignmentRecipientIds(assignment);
  const payload = assignmentOpenedPayload(assignment);
  await insertEventsIgnoreDuplicates(
    recipientIds.map((userId) => ({
      userId,
      assignmentId: assignment.id,
      eventKey: assignmentOpenedEventKey(assignment),
      eventType: "assignment_opened" as const,
      ...payload,
      scheduledFor: assignment.opensAt,
    })),
  );
}

async function ensureDeadlineEvents(assignment: AssignmentRow, now: Date): Promise<void> {
  if (assignment.status !== "terbit" || assignment.opensAt > now) return;
  const window = deadlineWindow(now, assignment.dueAt);
  if (!window) return;

  const recipientIds = await loadAssignmentRecipientIds(assignment);
  const completed = await loadCompletedStudentIds(assignment, recipientIds);
  const incompleteIds = recipientIds.filter((studentId) => !completed.has(studentId));
  if (incompleteIds.length === 0) return;

  const studentPayload = deadlinePayload(assignment, window);
  const events: Array<typeof pushNotificationEvents.$inferInsert> = incompleteIds.map((userId) => ({
    userId,
    assignmentId: assignment.id,
    eventKey: deadlineEventKey(assignment.id, window),
    eventType: window === "24h" ? "deadline_24h" as const : "deadline_3h" as const,
    ...studentPayload,
    scheduledFor: now,
  }));

  const teacherPayload = teacherDeadlinePayload(assignment, window, incompleteIds.length);
  events.push({
    userId: assignment.teacherId,
    assignmentId: assignment.id,
    eventKey: deadlineEventKey(assignment.id, window, true),
    eventType: window === "24h" ? "teacher_deadline_24h" as const : "teacher_deadline_3h" as const,
    ...teacherPayload,
    scheduledFor: now,
  });

  await insertEventsIgnoreDuplicates(events);
}


async function revalidateEventBeforeDelivery(
  event: PushEventRow,
  now: Date,
): Promise<{ deliver: boolean; body: string }> {
  if (event.assignmentId === null) return { deliver: true, body: event.body };
  const [assignment] = await db
    .select()
    .from(assignments)
    .where(eq(assignments.id, event.assignmentId))
    .limit(1);
  if (!assignment || assignment.status !== "terbit" || assignment.dueAt <= now) {
    return { deliver: false, body: event.body };
  }

  const recipientIds = await loadAssignmentRecipientIds(assignment);
  if (event.eventType === "assignment_opened") {
    return { deliver: recipientIds.includes(event.userId), body: event.body };
  }

  const completed = await loadCompletedStudentIds(assignment, recipientIds);
  const incompleteIds = recipientIds.filter((studentId) => !completed.has(studentId));
  if (event.eventType === "teacher_deadline_24h" || event.eventType === "teacher_deadline_3h") {
    if (event.userId !== assignment.teacherId || incompleteIds.length === 0) {
      return { deliver: false, body: event.body };
    }
    const window = event.eventType === "teacher_deadline_24h" ? "24h" : "3h";
    return {
      deliver: true,
      body: teacherDeadlinePayload(assignment, window, incompleteIds.length).body,
    };
  }

  return { deliver: incompleteIds.includes(event.userId), body: event.body };
}

async function deliverEvent(event: PushEventRow, now: Date): Promise<void> {
  if (!notificationsEnabled()) return;
  if (event.status === "sent" || event.status === "skipped") return;
  if (event.attempts >= MAX_EVENT_ATTEMPTS) return;
  if (event.scheduledFor > now) return;

  // Keadaan dapat berubah selagi event menunggu perangkat aktif: tugas
  // mungkin sudah dikumpulkan/ditutup atau sasaran berubah. Periksa lagi
  // tepat sebelum kirim agar pengingat lama tidak menjadi spam.
  const revalidation = await revalidateEventBeforeDelivery(event, now);
  if (!revalidation.deliver) {
    await db
      .update(pushNotificationEvents)
      .set({ status: "skipped", lastError: "Keadaan penugasan berubah sebelum notifikasi dikirim." })
      .where(eq(pushNotificationEvents.id, event.id));
    return;
  }

  const subscriptions = await activeSubscriptionsForUser(event.userId);
  if (subscriptions.length === 0) {
    await db
      .update(pushNotificationEvents)
      .set({ scheduledFor: new Date(now.getTime() + NO_SUBSCRIPTION_DELAY_MS) })
      .where(
        and(
          eq(pushNotificationEvents.id, event.id),
          inArray(pushNotificationEvents.status, ["pending", "failed"]),
          lte(pushNotificationEvents.scheduledFor, now),
        ),
      );
    return;
  }

  // Klaim atomik dengan masa sewa. Proses lain yang membaca event yang sama
  // akan melihat scheduled_for sudah bergeser ke depan dan tidak ikut
  // mengirim. Bila proses ini mati, event dapat dicoba lagi sesudah masa
  // sewanya lewat.
  const claim = await db
    .update(pushNotificationEvents)
    .set({
      attempts: sql`${pushNotificationEvents.attempts} + 1`,
      scheduledFor: new Date(now.getTime() + EVENT_LEASE_MS),
      lastError: null,
    })
    .where(
      and(
        eq(pushNotificationEvents.id, event.id),
        inArray(pushNotificationEvents.status, ["pending", "failed"]),
        lte(pushNotificationEvents.scheduledFor, now),
        sql`${pushNotificationEvents.attempts} < ${MAX_EVENT_ATTEMPTS}`,
      ),
    );
  if (affectedRows(claim) !== 1) return;

  try {
    const result = await sendPayloadToSubscriptions(
      subscriptions,
      {
        title: event.title,
        body: revalidation.body,
        url: event.url,
        tag: event.tag,
        eventType: event.eventType,
      },
      event.eventKey,
    );

    if (result.sent > 0) {
      await db
        .update(pushNotificationEvents)
        .set({ status: "sent", sentAt: new Date(), lastError: null })
        .where(eq(pushNotificationEvents.id, event.id));
    } else if (result.failed === 0 && result.removed > 0) {
      await db
        .update(pushNotificationEvents)
        .set({ status: "skipped", lastError: "Semua subscription perangkat sudah tidak berlaku." })
        .where(eq(pushNotificationEvents.id, event.id));
    } else {
      await db
        .update(pushNotificationEvents)
        .set({
          status: "failed",
          scheduledFor: new Date(Date.now() + RETRY_DELAY_MS),
          lastError: "Push service belum menerima kiriman; akan dicoba lagi terbatas.",
        })
        .where(eq(pushNotificationEvents.id, event.id));
    }
  } catch (error) {
    await db
      .update(pushNotificationEvents)
      .set({
        status: "failed",
        scheduledFor: new Date(Date.now() + RETRY_DELAY_MS),
        lastError: safeError(error),
      })
      .where(eq(pushNotificationEvents.id, event.id));
  }
}

export async function runNotificationCycle(now = new Date()): Promise<void> {
  if (!notificationsEnabled() || cycleRunning) return;
  cycleRunning = true;
  try {
    const openedSince = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const deadlineUntil = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const relevantAssignments = await db
      .select()
      .from(assignments)
      .where(
        and(
          eq(assignments.status, "terbit"),
          lte(assignments.opensAt, now),
          gt(assignments.dueAt, now),
          or(gte(assignments.opensAt, openedSince), lte(assignments.dueAt, deadlineUntil)),
        ),
      )
      .limit(500);

    for (const assignment of relevantAssignments) {
      await ensureAssignmentOpenedEvents(assignment, now);
      await ensureDeadlineEvents(assignment, now);
    }

    const dueEvents = await db
      .select()
      .from(pushNotificationEvents)
      .where(
        and(
          inArray(pushNotificationEvents.status, ["pending", "failed"]),
          lte(pushNotificationEvents.scheduledFor, now),
          sql`${pushNotificationEvents.attempts} < ${MAX_EVENT_ATTEMPTS}`,
        ),
      )
      .orderBy(asc(pushNotificationEvents.scheduledFor), asc(pushNotificationEvents.id))
      .limit(500);

    for (const event of dueEvents) {
      await deliverEvent(event, now);
    }
  } finally {
    cycleRunning = false;
  }
}

export function queueAssignmentPublishedNotifications(_assignmentId: number): void {
  if (!notificationsEnabled()) return;
  setTimeout(() => {
    void runNotificationCycle().catch((error) => {
      console.error("Notifikasi penugasan belum dapat diproses:", safeError(error));
    });
  }, 0);
}

export function startNotificationScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;
  if (!notificationsEnabled()) {
    console.log("Notifikasi Web Push nonaktif: variabel VAPID belum lengkap.");
    return;
  }

  const run = () => {
    void runNotificationCycle().catch((error) => {
      console.error("Penjadwal notifikasi SIMAK gagal berjalan:", safeError(error));
    });
  };
  const first = setTimeout(run, 30_000);
  const interval = setInterval(run, SCHEDULER_INTERVAL_MS);
  first.unref?.();
  interval.unref?.();
  console.log("Notifikasi Web Push aktif; penjadwal berjalan setiap lima menit.");
}
