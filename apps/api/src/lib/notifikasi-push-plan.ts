// Perencana murni notifikasi Web Push. Berkas ini sengaja tidak mengimpor
// database atau environment agar aturan jendela tenggat, kunci dedupe, dan
// isi payload dapat diuji tanpa layanan lain.

export type PushEventType =
  | "assignment_opened"
  | "deadline_24h"
  | "deadline_3h"
  | "teacher_deadline_24h"
  | "teacher_deadline_3h";

export type AssignmentNotificationLike = {
  id: number;
  title: string;
  opensAt: Date;
  dueAt: Date;
};

export type PushPayloadPlan = {
  title: string;
  body: string;
  url: string;
  tag: string;
};

const HOUR_MS = 60 * 60 * 1000;

export function formatDeadlineWib(date: Date): string {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date) + " WIB";
}

function trimTitle(title: string): string {
  const clean = title.trim().replace(/\s+/g, " ");
  return clean.length > 90 ? `${clean.slice(0, 87)}…` : clean;
}

export function assignmentOpenedEventKey(assignment: AssignmentNotificationLike): string {
  return `assignment:${assignment.id}:opened:${assignment.opensAt.getTime()}:${assignment.dueAt.getTime()}`;
}

export function deadlineEventKey(assignmentId: number, window: "24h" | "3h", teacher = false): string {
  return `assignment:${assignmentId}:${teacher ? "teacher-" : ""}deadline-${window}`;
}

/**
 * Jendela pengingat yang berlaku sekarang. Bila proses baru hidup setelah
 * melewati H-24 jam, hanya H-3 jam yang dikembalikan agar murid tidak
 * menerima dua pengingat sekaligus.
 */
export function deadlineWindow(now: Date, dueAt: Date): "24h" | "3h" | null {
  const remaining = dueAt.getTime() - now.getTime();
  if (remaining <= 0 || remaining > 24 * HOUR_MS) return null;
  return remaining <= 3 * HOUR_MS ? "3h" : "24h";
}

export function assignmentOpenedPayload(assignment: AssignmentNotificationLike): PushPayloadPlan {
  return {
    title: "Penugasan baru di SIMAK",
    body: `${trimTitle(assignment.title)} sudah dibuka. Batas pengumpulan ${formatDeadlineWib(assignment.dueAt)}.`,
    url: "/murid",
    tag: `simak-assignment-${assignment.id}-opened`,
  };
}

export function deadlinePayload(
  assignment: AssignmentNotificationLike,
  window: "24h" | "3h",
): PushPayloadPlan {
  return {
    title: window === "3h" ? "Tenggat tugas kurang dari 3 jam" : "Pengingat tenggat tugas",
    body: `${trimTitle(assignment.title)} belum terkumpul. Batas pengumpulan ${formatDeadlineWib(assignment.dueAt)}.`,
    url: "/murid",
    tag: `simak-assignment-${assignment.id}-deadline-${window}`,
  };
}

export function teacherDeadlinePayload(
  assignment: AssignmentNotificationLike,
  window: "24h" | "3h",
  incompleteCount: number,
): PushPayloadPlan {
  return {
    title: window === "3h" ? "Tenggat penugasan kurang dari 3 jam" : "Pengingat tenggat penugasan",
    body: `${trimTitle(assignment.title)}: ${incompleteCount} murid belum mengumpulkan. Batas ${formatDeadlineWib(assignment.dueAt)}.`,
    url: "/guru",
    tag: `simak-assignment-${assignment.id}-teacher-deadline-${window}`,
  };
}

export function pushDeliveryOptions(eventType: PushEventType): { ttl: number; urgency: "normal" | "high" } {
  switch (eventType) {
    case "assignment_opened":
      return { ttl: 24 * 60 * 60, urgency: "normal" };
    case "deadline_24h":
    case "teacher_deadline_24h":
      return { ttl: 12 * 60 * 60, urgency: "normal" };
    case "deadline_3h":
    case "teacher_deadline_3h":
      return { ttl: 3 * 60 * 60, urgency: "high" };
  }
}
