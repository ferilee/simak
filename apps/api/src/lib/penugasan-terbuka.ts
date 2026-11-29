// Aturan murni Panel Penugasan Terbuka (ruang kerja guru, Langkah 5):
// status waktu penugasan, definisi "terbuka", urutan panel, dan aturan
// "Perlu perhatian". Semua keputusan waktu memakai hari kalender WIB
// (Asia/Jakarta, UTC+7 tetap tanpa DST) supaya chip "berakhir hari ini"
// berarti hari yang sama dengan yang dilihat guru — bukan hari UTC
// server. Berkas ini tidak menyentuh basis data; pemanggil memberi
// hitungan rollup (lib/grading-rollup) apa adanya.
//
// Aturan panel (rancangan yang disetujui pemilik):
//  - Terbuka = status "terbit" DAN opens_at sudah masuk. Penugasan
//    terbit yang belum tiba jadwal bukanya tidak ikut panel.
//  - Urutan: lewat tenggat dulu (paling lama lewat di atas), lalu
//    tenggat terdekat naik; id naik sebagai penentu seri.
//  - Perlu perhatian maksimal tiga aturan, terurut urgensi:
//    (1) lewat tenggat masih terbit, (2) antrean menilai yang
//    pengumpulan tertuanya berumur > 48 jam, (3) dibuka >= 3 hari
//    tanpa satu pun pengumpulan. Ketiganya hanya menilai penugasan
//    yang terbuka.

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Bentuk minimal penugasan + rollup yang dibutuhkan aturan panel. */
export type PenugasanTerbukaLike = {
  id: number;
  status: string;
  opens_at: Date | string;
  due_at: Date | string;
  submitted_count: number;
  graded_count: number;
  oldest_ungraded_at: Date | string | null;
};

function toMs(value: Date | string): number {
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

/** Nomor hari kalender WIB untuk sebuah waktu (hari sejak epoch, WIB). */
export function wibDayNumber(ms: number): number {
  const shifted = new Date(ms + WIB_OFFSET_MS);
  return Math.floor(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) / DAY_MS);
}

export type AssignmentTimeStatus =
  | { kind: "belum_buka"; days_until_open: number }
  | { kind: "berlangsung"; days_left: number }
  | { kind: "berakhir_hari_ini" }
  | { kind: "lewat_tenggat"; days_overdue: number };

/** Status waktu penugasan terhadap "sekarang", berbasis hari kalender WIB. */
export function assignmentTimeStatus(
  assignment: Pick<PenugasanTerbukaLike, "opens_at" | "due_at">,
  now: Date,
): AssignmentTimeStatus {
  const nowDay = wibDayNumber(now.getTime());
  const opensDay = wibDayNumber(toMs(assignment.opens_at));
  if (opensDay > nowDay || toMs(assignment.opens_at) > now.getTime()) {
    return { kind: "belum_buka", days_until_open: Math.max(0, opensDay - nowDay) };
  }
  const dueDay = wibDayNumber(toMs(assignment.due_at));
  const diff = dueDay - nowDay;
  if (diff < 0) return { kind: "lewat_tenggat", days_overdue: -diff };
  if (diff === 0) return { kind: "berakhir_hari_ini" };
  return { kind: "berlangsung", days_left: diff };
}

/** Terbuka untuk panel: terbit dan jadwal bukanya sudah masuk. */
export function isOpenAssignment(assignment: Pick<PenugasanTerbukaLike, "status" | "opens_at">, now: Date): boolean {
  return assignment.status === "terbit" && toMs(assignment.opens_at) <= now.getTime();
}

/**
 * Pembanding urutan panel: tingkat lewat tenggat (sudah lewat hari
 * tenggatnya, WIB) selalu di atas yang belum; di dalam tingkat yang
 * sama tenggat lebih dulu (due_at naik) menang — untuk yang lewat itu
 * berarti paling lama lewatnya paling atas; id naik penentu seri.
 */
export function compareOpenAssignments(
  a: PenugasanTerbukaLike,
  b: PenugasanTerbukaLike,
  now: Date,
): number {
  const nowDay = wibDayNumber(now.getTime());
  const overdueA = wibDayNumber(toMs(a.due_at)) < nowDay ? 0 : 1;
  const overdueB = wibDayNumber(toMs(b.due_at)) < nowDay ? 0 : 1;
  if (overdueA !== overdueB) return overdueA - overdueB;
  const dueDiff = toMs(a.due_at) - toMs(b.due_at);
  if (dueDiff !== 0) return dueDiff;
  return a.id - b.id;
}

/** Penugasan terbuka milik panel, sudah terurut urutan panel. Murni. */
export function openAssignments<T extends PenugasanTerbukaLike>(assignments: readonly T[], now: Date): T[] {
  return assignments
    .filter((assignment) => isOpenAssignment(assignment, now))
    .sort((a, b) => compareOpenAssignments(a, b, now));
}

export type AttentionItem =
  | { rule: "lewat_tenggat"; assignment_id: number; days_overdue: number }
  | { rule: "antrean_menilai"; assignment_id: number; ungraded_count: number; oldest_ungraded_at: string }
  | { rule: "sepi"; assignment_id: number; days_open: number };

const ATTENTION_RULE_ORDER: Record<AttentionItem["rule"], number> = {
  lewat_tenggat: 0,
  antrean_menilai: 1,
  sepi: 2,
};

/** Ambang aturan 2: antrean menilai dianggap menua sesudah 48 jam. */
export const ATTENTION_UNGRADED_AGE_MS = 48 * 60 * 60 * 1000;
/** Ambang aturan 3: penugasan dianggap sepi sesudah 3 hari kalender WIB dibuka. */
export const ATTENTION_QUIET_DAYS = 3;

/**
 * Item "Perlu perhatian" dari penugasan-penugasan yang terbuka,
 * terurut urgensi: aturan 1 (paling lama lewat di atas), lalu aturan 2
 * (antrean tertua di atas), lalu aturan 3 (paling lama dibuka di atas).
 * Satu penugasan boleh menyumbang lebih dari satu item — tiap aturan
 * menunjuk tindakan yang berbeda. Murni.
 */
export function attentionItems(assignments: readonly PenugasanTerbukaLike[], now: Date): AttentionItem[] {
  const items: AttentionItem[] = [];
  const nowMs = now.getTime();
  const nowDay = wibDayNumber(nowMs);
  for (const assignment of assignments) {
    if (!isOpenAssignment(assignment, now)) continue;
    const time = assignmentTimeStatus(assignment, now);
    if (time.kind === "lewat_tenggat") {
      items.push({ rule: "lewat_tenggat", assignment_id: assignment.id, days_overdue: time.days_overdue });
    }
    const ungraded = assignment.submitted_count - assignment.graded_count;
    if (ungraded > 0 && assignment.oldest_ungraded_at !== null) {
      const oldestMs = toMs(assignment.oldest_ungraded_at);
      if (nowMs - oldestMs > ATTENTION_UNGRADED_AGE_MS) {
        items.push({
          rule: "antrean_menilai",
          assignment_id: assignment.id,
          ungraded_count: ungraded,
          oldest_ungraded_at: new Date(oldestMs).toISOString(),
        });
      }
    }
    if (assignment.submitted_count === 0) {
      const daysOpen = nowDay - wibDayNumber(toMs(assignment.opens_at));
      if (daysOpen >= ATTENTION_QUIET_DAYS) {
        items.push({ rule: "sepi", assignment_id: assignment.id, days_open: daysOpen });
      }
    }
  }
  return items.sort((a, b) => {
    const ruleDiff = ATTENTION_RULE_ORDER[a.rule] - ATTENTION_RULE_ORDER[b.rule];
    if (ruleDiff !== 0) return ruleDiff;
    if (a.rule === "lewat_tenggat" && b.rule === "lewat_tenggat" && a.days_overdue !== b.days_overdue) {
      return b.days_overdue - a.days_overdue;
    }
    if (a.rule === "antrean_menilai" && b.rule === "antrean_menilai") {
      const oldestDiff = Date.parse(a.oldest_ungraded_at) - Date.parse(b.oldest_ungraded_at);
      if (oldestDiff !== 0) return oldestDiff;
    }
    if (a.rule === "sepi" && b.rule === "sepi" && a.days_open !== b.days_open) {
      return b.days_open - a.days_open;
    }
    return a.assignment_id - b.assignment_id;
  });
}
