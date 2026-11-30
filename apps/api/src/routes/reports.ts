import { Hono } from "hono";
import { and, asc, eq, gte, inArray, lt } from "drizzle-orm";
import { db, schema } from "@simak/db";
import { requireRole } from "../middleware/auth";
import { mapGroupAttemptsToStudents, pickEffectiveAttempt, resolveEffectiveMemberScore } from "../lib/groups";
import { loadAssignmentSubject } from "../lib/assignment-target";
import { loadTeacherClassMemberships, resolveStudentClass } from "../lib/student-class";
import { REKAP_HEADER_PDF_COLOR, materialReadingText, measurePdfText, planMaterialReadingState, planRekapColumnWidths, planRekapRowFills, rekapFillPdfColor, type MaterialReadingState, type RekapCellFill } from "../lib/rekap-pdf";
import { buildTpMatrix, formatTpCsvValue, formatTpScore, sortTpAssignments, tpColumnLabels, tpFileSlug, type TpCellInput, type TpMatrix } from "../lib/rekap-tp";
import { fetchRuasScores, resolveEffectiveRuasTarget, summarizeRuasPull } from "../lib/ruas-hub";
import { avatarBadgeFields } from "../lib/avatar";

// Rekap bukti = agregasi activity_logs + worksheet_attempts + exit_tickets.
// Format laporan: JSON (default), CSV yang dapat dibuka di Excel, atau PDF.
export const reportRoutes = new Hono();
reportRoutes.use("*", requireRole("guru"));

const { activityLogs, assignmentClasses, assignmentGroupMembers, assignmentGroups, assignmentStudents, assignments, classes, classMembers, exitTickets, modules, ruasScores, users, worksheetAttemptMemberScores, worksheetAttempts } = schema;
type TargetStudent = { id: number; name: string; username: string; nis: string | null; avatarSlug: string | null; classId: number; className: string };
type ReportRow = {
  student_id: number; name: string; username: string; avatar_slug: string | null; avatar_emoji: string | null; class_name: string; hadir: boolean; opened_at: Date | null;
  material_opened: boolean; material_completed: boolean;
  started_lkpd_at: Date | null; submission_status: "belum" | "draf" | "terkumpul" | "dinilai"; submitted_at: Date | null;
  total_score: number | null; exit_ticket_submitted: boolean; exit_ticket_submitted_at: Date | null; ruas_opened_at: Date | null;
  ruas_score: number | null; ruas_match_status: "cocok" | "tidak_ditemukan" | "duplikat" | null;
};
type SessionReportData = {
  assignment: { id: number; title: string; opens_at: Date; due_at: Date };
  summary: { total_students: number; hadir: number; submitted: number; exit_ticket: number; ruas_scored: number; ruas_unmatched: number };
  students: ReportRow[];
  ruas_unmatched: { identifier: string; student_name: string | null; score: number; match_status: string; note: string | null }[];
};

async function ownedAssignment(userId: number, assignmentId: number) {
  const [assignment] = await db.select().from(assignments).where(and(eq(assignments.id, assignmentId), eq(assignments.teacherId, userId))).limit(1);
  return assignment;
}

async function getTargetStudents(assignment: typeof assignments.$inferSelect) {
  // Penugasan "siswa tertentu": sasaran adalah murid yang tercatat langsung;
  // kolom kelas laporan diisi kelas hasil aturan lib/student-class.ts
  // (berpreferensi mapel penugasan) agar baris rekap tetap punya label
  // kelas — tak teratasi berarti classId 0 / className "".
  if (assignment.targetType === "siswa") {
    const rows = await db
      .select({ id: users.id, name: users.name, username: users.username, nis: users.nis, avatarSlug: users.avatarSlug })
      .from(assignmentStudents)
      .innerJoin(users, eq(users.id, assignmentStudents.studentId))
      .where(eq(assignmentStudents.assignmentId, assignment.id));
    const [membershipsByStudent, subject] = await Promise.all([
      loadTeacherClassMemberships(assignment.teacherId),
      loadAssignmentSubject(assignment),
    ]);
    return rows.map((row) => {
      const resolved = resolveStudentClass(membershipsByStudent.get(row.id) ?? [], subject);
      return { ...row, classId: resolved?.id ?? 0, className: resolved?.name ?? "" };
    });
  }
  const targetStudents = await db
    .select({ id: users.id, name: users.name, username: users.username, nis: users.nis, avatarSlug: users.avatarSlug, classId: classes.id, className: classes.name })
    .from(assignmentClasses)
    .innerJoin(classes, eq(classes.id, assignmentClasses.classId))
    .innerJoin(classMembers, eq(classMembers.classId, classes.id))
    .innerJoin(users, eq(users.id, classMembers.studentId))
    .where(and(eq(assignmentClasses.assignmentId, assignment.id), eq(classes.isArchived, false)));
  return [...new Map(targetStudents.map((student) => [student.id, student])).values()];
}

async function loadSessionReportData(userId: number, assignmentId: number): Promise<SessionReportData | null> {
  const assignment = await ownedAssignment(userId, assignmentId);
  if (!assignment) return null;
  const students = await getTargetStudents(assignment);
  const studentIds = students.map((student) => student.id);
  const [activities, attempts, tickets, importedRuas, materialEvents] = await Promise.all([
    studentIds.length ? db.select({ studentId: activityLogs.studentId, event: activityLogs.event, createdAt: activityLogs.createdAt }).from(activityLogs).where(and(eq(activityLogs.assignmentId, assignmentId), inArray(activityLogs.studentId, studentIds))) : Promise.resolve([]),
    assignment.worksheetId !== null && studentIds.length ? db.select({ studentId: worksheetAttempts.studentId, status: worksheetAttempts.status, submittedAt: worksheetAttempts.submittedAt, totalScore: worksheetAttempts.totalScore }).from(worksheetAttempts).where(and(eq(worksheetAttempts.worksheetId, assignment.worksheetId), inArray(worksheetAttempts.studentId, studentIds))) : Promise.resolve([]),
    studentIds.length ? db.select({ studentId: exitTickets.studentId, submittedAt: exitTickets.createdAt }).from(exitTickets).where(and(eq(exitTickets.assignmentId, assignmentId), inArray(exitTickets.studentId, studentIds))) : Promise.resolve([]),
    db.select({ studentId: ruasScores.studentId, identifier: ruasScores.identifier, studentName: ruasScores.studentName, score: ruasScores.score, matchStatus: ruasScores.matchStatus, note: ruasScores.note }).from(ruasScores).where(eq(ruasScores.assignmentId, assignmentId)),
    // Sinyal membaca materi diambil per MODULE_ID penugasan, bukan per
    // assignment_id: event "baca_materi_tuntas" memang dicatat dengan
    // assignment_id null (ketuntasan itu per modul), dan "buka_materi"
    // tercatat baik lewat penugasan maupun dibuka langsung. Penugasan
    // tanpa modul tidak punya sinyal — keduanya false di baris.
    assignment.moduleId !== null && studentIds.length ? db.select({ studentId: activityLogs.studentId, event: activityLogs.event }).from(activityLogs).where(and(eq(activityLogs.moduleId, assignment.moduleId), inArray(activityLogs.studentId, studentIds), inArray(activityLogs.event, ["buka_materi", "baca_materi_tuntas"]))) : Promise.resolve([]),
  ]);

  const materialOpenedStudents = new Set(materialEvents.filter((row) => row.event === "buka_materi").map((row) => row.studentId));
  const materialCompletedStudents = new Set(materialEvents.filter((row) => row.event === "baca_materi_tuntas").map((row) => row.studentId));

  const activitiesByStudent = new Map<number, typeof activities>();
  for (const activity of activities) activitiesByStudent.set(activity.studentId, [...(activitiesByStudent.get(activity.studentId) ?? []), activity]);
  const attemptsByStudent = new Map(attempts.map((attempt) => [attempt.studentId, attempt]));
  // Penugasan kelompok: seorang murid terhitung dari attempt efektifnya —
  // attempt individu ATAU attempt bersama kelompoknya, yang statusnya
  // lebih maju yang dipakai (nilai kelompok diwarisi semua anggota).
  // Murid tanpa kelompok dan tanpa attempt individu tetap "belum".
  if (assignment.workMode === "kelompok" && assignment.worksheetId !== null && studentIds.length > 0) {
    const [groupRows, memberRows] = await Promise.all([
      db.select({ id: assignmentGroups.id }).from(assignmentGroups).where(eq(assignmentGroups.assignmentId, assignmentId)),
      db
        .select({ studentId: assignmentGroupMembers.studentId, groupId: assignmentGroupMembers.groupId })
        .from(assignmentGroupMembers)
        .where(eq(assignmentGroupMembers.assignmentId, assignmentId)),
    ]);
    const groupIds = groupRows.map((row) => row.id);
    const groupAttempts = groupIds.length
      ? await db
          .select({ id: worksheetAttempts.id, groupId: worksheetAttempts.groupId, status: worksheetAttempts.status, submittedAt: worksheetAttempts.submittedAt, totalScore: worksheetAttempts.totalScore })
          .from(worksheetAttempts)
          .where(and(eq(worksheetAttempts.worksheetId, assignment.worksheetId), inArray(worksheetAttempts.groupId, groupIds)))
      : [];
    const attemptsByGroup = new Map(groupAttempts.flatMap((attempt) => (attempt.groupId === null ? [] : [[attempt.groupId, attempt] as const])));
    const groupAttemptByStudent = mapGroupAttemptsToStudents(memberRows, attemptsByGroup);
    // Tahap 2: penyesuaian nilai individu menggantikan warisan nilai
    // kelompok pada nilai laporan (status dan waktu kumpul tidak berubah).
    const groupIdByStudent = new Map(memberRows.map((row) => [row.studentId, row.groupId]));
    const overrideRows = groupAttempts.length
      ? await db
          .select({ attemptId: worksheetAttemptMemberScores.attemptId, studentId: worksheetAttemptMemberScores.studentId, score: worksheetAttemptMemberScores.score })
          .from(worksheetAttemptMemberScores)
          .where(inArray(worksheetAttemptMemberScores.attemptId, groupAttempts.map((attempt) => attempt.id)))
      : [];
    const overrideByAttemptStudent = new Map(overrideRows.map((row) => [`${row.attemptId}:${row.studentId}`, row.score]));
    for (const studentId of studentIds) {
      const groupSnapshot = groupAttemptByStudent.get(studentId);
      const effective = pickEffectiveAttempt(attemptsByStudent.get(studentId), groupSnapshot);
      if (effective) {
        let totalScore = effective.totalScore;
        if (groupSnapshot && effective === groupSnapshot) {
          const groupAttemptId = attemptsByGroup.get(groupIdByStudent.get(studentId)!)?.id;
          const override = groupAttemptId === undefined ? null : (overrideByAttemptStudent.get(`${groupAttemptId}:${studentId}`) ?? null);
          const effectiveScore = resolveEffectiveMemberScore(override, effective.totalScore);
          totalScore = effectiveScore === null ? null : effectiveScore.toFixed(2);
        }
        attemptsByStudent.set(studentId, { studentId, status: effective.status, submittedAt: effective.submittedAt, totalScore });
      }
    }
  }
  const ticketsByStudent = new Map(tickets.map((ticket) => [ticket.studentId, ticket]));
  const ruasByStudent = new Map<number, (typeof importedRuas)[number]>();
  for (const score of importedRuas) if (score.studentId !== null && score.matchStatus === "cocok") ruasByStudent.set(score.studentId, score);

  const rows: ReportRow[] = students.map((student) => {
    const studentActivities = activitiesByStudent.get(student.id) ?? [];
    const firstEvent = (event: (typeof activityLogs.event.enumValues)[number]) => studentActivities.filter((activity) => activity.event === event).map((activity) => activity.createdAt).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
    const openedAt = firstEvent("buka_materi");
    const attempt = attemptsByStudent.get(student.id);
    const ticket = ticketsByStudent.get(student.id);
    const ruas = ruasByStudent.get(student.id);
    const submitted = Boolean(attempt && attempt.status !== "draf") || Boolean(ticket);
    return {
      student_id: student.id, name: student.name, username: student.username, ...avatarBadgeFields(student.avatarSlug), class_name: student.className,
      hadir: Boolean(openedAt && submitted), opened_at: openedAt,
      material_opened: materialOpenedStudents.has(student.id), material_completed: materialCompletedStudents.has(student.id),
      started_lkpd_at: firstEvent("mulai_lkpd"),
      submission_status: attempt?.status ?? "belum", submitted_at: attempt?.submittedAt ?? null,
      total_score: attempt?.totalScore === null || attempt?.totalScore === undefined ? null : Number(attempt.totalScore),
      exit_ticket_submitted: Boolean(ticket), exit_ticket_submitted_at: ticket?.submittedAt ?? null,
      ruas_opened_at: firstEvent("buka_kuis_ruas"), ruas_score: ruas ? Number(ruas.score) : null, ruas_match_status: ruas?.matchStatus ?? null,
    };
  });
  return {
    assignment: { id: assignment.id, title: assignment.title, opens_at: assignment.opensAt, due_at: assignment.dueAt },
    summary: {
      total_students: rows.length, hadir: rows.filter((row) => row.hadir).length, submitted: rows.filter((row) => row.submission_status !== "belum").length,
      exit_ticket: rows.filter((row) => row.exit_ticket_submitted).length, ruas_scored: rows.filter((row) => row.ruas_score !== null).length,
      ruas_unmatched: importedRuas.filter((row) => row.matchStatus !== "cocok").length,
    },
    students: rows,
    ruas_unmatched: importedRuas.filter((row) => row.matchStatus !== "cocok").map((row) => ({ identifier: row.identifier, student_name: row.studentName, score: Number(row.score), match_status: row.matchStatus, note: row.note })),
  };
}

reportRoutes.get("/session", async (c) => {
  const user = c.get("user")!;
  const assignmentId = Number(c.req.query("assignmentId"));
  if (!Number.isInteger(assignmentId) || assignmentId <= 0) return c.json({ ok: false, message: "assignmentId wajib berupa ID positif." }, 400);
  const data = await loadSessionReportData(user.userId, assignmentId);
  if (!data) return c.json({ ok: false, message: "Penugasan tidak ditemukan." }, 404);
  return respondSessionReport(c, data, c.req.query("format"), `simak-rekap-${assignmentId}`);
});

reportRoutes.get("/range", async (c) => {
  const user = c.get("user")!;
  const from = c.req.query("from");
  const to = c.req.query("to");
  const range = parseWibRange(from, to);
  if (!range) return c.json({ ok: false, message: "from dan to wajib berformat YYYY-MM-DD, dengan rentang maksimal 366 hari." }, 400);
  const rangeAssignments = await db.select({ id: assignments.id }).from(assignments).where(and(eq(assignments.teacherId, user.userId), inArray(assignments.status, ["terbit", "ditutup"]), gte(assignments.opensAt, range.from), lt(assignments.opensAt, range.toExclusive)));
  const reports = (await Promise.all(rangeAssignments.map((row) => loadSessionReportData(user.userId, row.id)))).filter((report): report is SessionReportData => report !== null);
  const data = {
    from, to,
    summary: {
      assignments: reports.length, students: reports.reduce((total, report) => total + report.summary.total_students, 0), hadir: reports.reduce((total, report) => total + report.summary.hadir, 0),
      submitted: reports.reduce((total, report) => total + report.summary.submitted, 0), exit_ticket: reports.reduce((total, report) => total + report.summary.exit_ticket, 0),
      ruas_scored: reports.reduce((total, report) => total + report.summary.ruas_scored, 0), ruas_unmatched: reports.reduce((total, report) => total + report.summary.ruas_unmatched, 0),
    },
    assignments: reports,
  };
  if (c.req.query("format") === "csv") return respondRangeCsv(c, data);
  if (c.req.query("format") === "pdf") return respondRangePdf(c, data);
  return c.json({ ok: true, data });
});

// Rekap per TP: matriks murid roster kelas × penugasan dalam satu
// kelompok materi (topic_group modul), untuk guru yang ingin melihat
// hasil satu TP utuh (mis. Matematika Keuangan = ATP 2.1–2.5) dalam
// satu laporan. Nilai per sel TIDAK dihitung ulang di sini: tiap
// penugasan dimuat lewat loadSessionReportData yang sama dengan
// Rekap Sesi (warisan nilai kelompok + penyesuaian individu sudah
// selesai di sana), lalu diputar menjadi matriks oleh lib/rekap-tp.
type TpReportData = {
  class: { id: number; name: string };
  topic_group: string;
  assignments: { id: number; title: string; label: string }[];
  students: { student_id: number; name: string; scores: (number | null)[]; average: number | null }[];
  class_averages: (number | null)[];
  overall_average: number | null;
};
type TpReportBundle = { data: TpReportData; matrix: TpMatrix };

reportRoutes.get("/tp", async (c) => {
  const user = c.get("user")!;
  const classId = Number(c.req.query("classId"));
  if (!Number.isInteger(classId) || classId <= 0) return c.json({ ok: false, message: "classId wajib berupa ID positif." }, 400);
  const topicGroup = (c.req.query("topicGroup") ?? "").trim();
  if (!topicGroup) return c.json({ ok: false, message: "topicGroup wajib diisi." }, 400);
  const [kelas] = await db
    .select({ id: classes.id, name: classes.name })
    .from(classes)
    .where(and(eq(classes.id, classId), eq(classes.teacherId, user.userId), eq(classes.isArchived, false)))
    .limit(1);
  if (!kelas) return c.json({ ok: false, message: "Kelas tidak ditemukan." }, 404);
  const tpRows = await db
    .select({ id: assignments.id, title: assignments.title, opensAt: assignments.opensAt })
    .from(assignments)
    .innerJoin(assignmentClasses, eq(assignmentClasses.assignmentId, assignments.id))
    .innerJoin(modules, eq(modules.id, assignments.moduleId))
    .where(and(eq(assignments.teacherId, user.userId), inArray(assignments.status, ["terbit", "ditutup"]), eq(assignmentClasses.classId, classId), eq(modules.topicGroup, topicGroup)));
  const sortedAssignments = sortTpAssignments([...new Map(tpRows.map((row) => [row.id, row])).values()]);
  const labels = tpColumnLabels(sortedAssignments);
  const roster = await db
    .select({ student_id: users.id, name: users.name })
    .from(classMembers)
    .innerJoin(users, eq(users.id, classMembers.studentId))
    .where(eq(classMembers.classId, classId))
    .orderBy(asc(users.name));
  const cells = new Map<number, Map<number, TpCellInput>>();
  for (const assignment of sortedAssignments) {
    const report = await loadSessionReportData(user.userId, assignment.id);
    const perStudent = new Map<number, TpCellInput>();
    if (report) for (const row of report.students) perStudent.set(row.student_id, { score: row.total_score, lkpdStatus: row.submission_status });
    cells.set(assignment.id, perStudent);
  }
  const matrix = buildTpMatrix({ students: roster, assignments: sortedAssignments, cells });
  const data: TpReportData = {
    class: { id: kelas.id, name: kelas.name },
    topic_group: topicGroup,
    assignments: sortedAssignments.map((assignment, index) => ({ id: assignment.id, title: assignment.title, label: labels[index]! })),
    students: matrix.students.map((student) => ({ student_id: student.student_id, name: student.name, scores: student.scores, average: student.average })),
    class_averages: matrix.class_averages,
    overall_average: matrix.overall_average,
  };
  return respondTpReport(c, { data, matrix }, c.req.query("format"));
});

reportRoutes.post("/ruas-import", async (c) => {
  const user = c.get("user")!;
  let input: { assignmentId?: number; rows?: { identifier?: string; score?: number | string; studentName?: string }[] };
  try { input = await c.req.json(); } catch { return c.json({ ok: false, message: "Isi impor harus berupa JSON yang valid." }, 400); }
  const assignmentId = Number(input.assignmentId);
  if (!Number.isInteger(assignmentId) || assignmentId <= 0 || !Array.isArray(input.rows) || input.rows.length === 0) return c.json({ ok: false, message: "assignmentId dan minimal satu baris nilai wajib diisi." }, 400);
  if (input.rows.length > 1000) return c.json({ ok: false, message: "Impor dibatasi maksimal 1.000 baris." }, 400);
  const importAssignment = await ownedAssignment(user.userId, assignmentId);
  if (!importAssignment) return c.json({ ok: false, message: "Penugasan tidak ditemukan." }, 404);
  const students = await getTargetStudents(importAssignment);
  const byIdentifier = new Map<string, TargetStudent>();
  for (const student of students) { if (student.nis) byIdentifier.set(student.nis.trim().toLowerCase(), student); byIdentifier.set(student.username.trim().toLowerCase(), student); }
  const seen = new Set<string>();
  const rows = input.rows.map((row) => {
    const identifier = String(row.identifier ?? "").trim(); const key = identifier.toLowerCase();
    const score = typeof row.score === "string" ? Number(row.score.replace(",", ".")) : Number(row.score);
    const duplicate = !identifier || seen.has(key); seen.add(key); const student = duplicate ? undefined : byIdentifier.get(key);
    const matchStatus: "cocok" | "tidak_ditemukan" | "duplikat" = duplicate ? "duplikat" : student ? "cocok" : "tidak_ditemukan";
    return { assignmentId, teacherId: user.userId, studentId: student?.id ?? null, identifier: identifier || "(kosong)", studentName: String(row.studentName ?? "").trim() || null, score: score.toFixed(2), matchStatus, source: "csv" as const, pulledAt: null, note: !Number.isFinite(score) || score < 0 || score > 100 ? "Nilai harus berada pada rentang 0-100." : student ? null : duplicate ? "Identifier muncul lebih dari sekali." : "Identifier tidak ditemukan di kelas tujuan." };
  });
  const invalid = rows.find((row) => !Number.isFinite(Number(row.score)) || Number(row.score) < 0 || Number(row.score) > 100);
  if (invalid) return c.json({ ok: false, message: `Nilai untuk identifier ${invalid.identifier} harus berupa angka 0-100.` }, 400);
  await db.transaction(async (tx) => { await tx.delete(ruasScores).where(eq(ruasScores.assignmentId, assignmentId)); await tx.insert(ruasScores).values(rows); });
  return c.json({ ok: true, data: { assignment_id: assignmentId, total: rows.length, cocok: rows.filter((row) => row.matchStatus === "cocok").length, tidak_ditemukan: rows.filter((row) => row.matchStatus === "tidak_ditemukan").length, duplikat: rows.filter((row) => row.matchStatus === "duplikat").length, unmatched: rows.filter((row) => row.matchStatus !== "cocok").map((row) => ({ identifier: row.identifier, student_name: row.studentName, score: Number(row.score), match_status: row.matchStatus, note: row.note })) } });
});

// Tarik nilai RUAS otomatis (Hub Murid Tahap 2): nilai attempt selesai
// TERAKHIR tiap murid sasaran ditarik dari RUAS lewat endpoint internal
// dan ditulis ke ruas_scores yang sama dengan impor CSV — Rekap/PDF
// tidak berubah sama sekali. Semantik penulisannya meniru impor CSV
// persis: seluruh baris lama penugasan ini diganti hasil tarikan
// (baris baru bertanda source "tarik" + pulled_at), jadi tarik dan
// impor adalah dua cara mengisi snapshot yang sama dan yang terakhir
// dijalankan yang berlaku. Pencocokan murid memakai USERNAME (akun
// SIMAK adalah akun RUAS) — tidak ada tebakan NIS/nama seperti CSV.
// Penugasan tanpa pemetaan efektif ditolak dengan petunjuk, dan
// jembatan yang belum disetel/tak terjangkau menjawab 503 — ini aksi
// guru yang memang harus tahu tarikannya gagal, bukan sinyal latar.
reportRoutes.post("/ruas-pull", async (c) => {
  const user = c.get("user")!;
  let input: { assignmentId?: number };
  try { input = await c.req.json(); } catch { return c.json({ ok: false, message: "Isi permintaan harus berupa JSON yang valid." }, 400); }
  const assignmentId = Number(input.assignmentId);
  if (!Number.isInteger(assignmentId) || assignmentId <= 0) return c.json({ ok: false, message: "assignmentId wajib berupa ID positif." }, 400);
  const pullAssignment = await ownedAssignment(user.userId, assignmentId);
  if (!pullAssignment) return c.json({ ok: false, message: "Penugasan tidak ditemukan." }, 404);
  const target = resolveEffectiveRuasTarget(pullAssignment);
  if (!target) return c.json({ ok: false, message: "Penugasan ini belum terpetakan ke topik RUAS. Isi tautan kuis RUAS atau pilih topik RUAS pada formulir penugasan terlebih dahulu." }, 400);
  const students = await getTargetStudents(pullAssignment);
  if (students.length === 0) return c.json({ ok: false, message: "Penugasan ini belum mempunyai murid sasaran." }, 400);
  const scores = await fetchRuasScores(target, students.map((student) => student.username));
  if (scores === null) return c.json({ ok: false, message: "Nilai RUAS belum dapat ditarik. Jembatan internal RUAS belum disetel atau RUAS sedang tidak terjangkau — coba lagi nanti, atau gunakan impor CSV." }, 503);
  const summary = summarizeRuasPull(students, scores);
  const pulledAt = new Date();
  const rows = summary.rows.map((row) => ({
    assignmentId,
    teacherId: user.userId,
    studentId: row.studentId,
    identifier: row.username,
    studentName: row.studentName,
    score: row.score.toFixed(2),
    matchStatus: "cocok" as const,
    source: "tarik" as const,
    pulledAt,
    note: null,
  }));
  await db.transaction(async (tx) => {
    await tx.delete(ruasScores).where(eq(ruasScores.assignmentId, assignmentId));
    if (rows.length > 0) await tx.insert(ruasScores).values(rows);
  });
  return c.json({ ok: true, data: { assignment_id: assignmentId, terbarui: summary.terbarui, belum_ada_skor: summary.belumAdaSkor, tidak_dikenal: summary.tidakDikenal, pulled_at: pulledAt } });
});

function respondSessionReport(c: any, data: SessionReportData, format: string | undefined, filename: string) {
  if (format === "csv") return respondSessionCsv(c, data, filename);
  if (format === "pdf") { const pdf = createSessionPdf(data); c.header("Content-Type", "application/pdf"); c.header("Content-Disposition", `attachment; filename=\"${filename}.pdf\"`); return c.body(pdf); }
  return c.json({ ok: true, data });
}
function respondSessionCsv(c: any, data: SessionReportData, filename: string) {
  const csvRows = [["Nama", "Username", "Kelas", "Materi/Modul", "Status LKPD", "Waktu kumpul", "Nilai LKPD", "Exit ticket", "Waktu exit ticket", "Kuis RUAS", "Waktu buka RUAS", "Nilai RUAS"], ...data.students.map((row) => [row.name, row.username, row.class_name, readingTextOf(row), row.submission_status, csvDate(row.submitted_at), row.total_score === null ? "" : String(row.total_score), row.exit_ticket_submitted ? "Sudah" : "Belum", csvDate(row.exit_ticket_submitted_at), row.ruas_opened_at ? "Dibuka" : "Belum", csvDate(row.ruas_opened_at), row.ruas_score === null ? "" : String(row.ruas_score)])];
  const csv = `\uFEFF${csvRows.map((row) => row.map(csvEscape).join(",")).join("\r\n")}\r\n`; c.header("Content-Type", "text/csv; charset=utf-8"); c.header("Content-Disposition", `attachment; filename=\"${filename}.csv\"`); return c.body(csv);
}
function respondRangeCsv(c: any, data: { from: string | undefined; to: string | undefined; assignments: SessionReportData[] }) {
  const csvRows = [["Penugasan", "Dibuka", "Batas", "Nama", "Username", "Kelas", "Materi/Modul", "Status LKPD", "Nilai LKPD", "Exit ticket", "Nilai RUAS"], ...data.assignments.flatMap((report) => report.students.map((row) => [report.assignment.title, csvDate(report.assignment.opens_at), csvDate(report.assignment.due_at), row.name, row.username, row.class_name, readingTextOf(row), row.submission_status, row.total_score === null ? "" : String(row.total_score), row.exit_ticket_submitted ? "Sudah" : "Belum", row.ruas_score === null ? "" : String(row.ruas_score)]))];
  const csv = `\uFEFF${csvRows.map((row) => row.map(csvEscape).join(",")).join("\r\n")}\r\n`; c.header("Content-Type", "text/csv; charset=utf-8"); c.header("Content-Disposition", `attachment; filename=\"simak-rekap-${data.from}-${data.to}.csv\"`); return c.body(csv);
}
function respondRangePdf(c: any, data: { from: string | undefined; to: string | undefined; summary: { assignments: number; students: number; hadir: number; submitted: number; exit_ticket: number; ruas_scored: number }; assignments: SessionReportData[] }) { const pdf = createRangePdf(data); c.header("Content-Type", "application/pdf"); c.header("Content-Disposition", `attachment; filename=\"simak-rekap-${data.from}-${data.to}.pdf\"`); return c.body(pdf); }

function parseWibRange(from: string | undefined, to: string | undefined) {
  if (!from || !to || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return null;
  const start = new Date(`${from}T00:00:00.000+07:00`); const end = new Date(`${to}T00:00:00.000+07:00`); const toExclusive = new Date(end.getTime() + 86400000);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end < start || toExclusive.getTime() - start.getTime() > 366 * 86400000) return null;
  return { from: start, toExclusive };
}
function csvDate(value: Date | null) { return value?.toISOString() ?? ""; }
// Keadaan membaca materi per baris laporan — satu sumber untuk PDF
// sesi dan kedua CSV (pengganti kolom Presensi era daring).
function readingStateOf(row: ReportRow): MaterialReadingState { return planMaterialReadingState({ opened: row.material_opened, completed: row.material_completed }); }
function readingTextOf(row: ReportRow): string { return materialReadingText(readingStateOf(row)); }
function csvEscape(value: string) { return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value; }

function createSessionPdf(data: SessionReportData) {
  const headers = ["No.", "Murid", "Kelas", "Materi/Modul", "LKPD", "Nilai", "Exit", "RUAS"];
  // Kolom keempat kini keadaan membaca materi (Tuntas/Belum tuntas/
  // Belum) dari sinyal activity_logs per modul penugasan — kolom
  // Presensi era daring diganti untuk pembelajaran tatap muka.
  // Kolom Murid pada PDF sesi hanya nama tampilan — username tidak
  // ditampilkan (tetap ada pada CSV dan JSON).
  const rows = data.students.map((student, index) => [String(index + 1), student.name, student.class_name, readingTextOf(student), student.submission_status, student.total_score === null ? "-" : String(student.total_score), student.exit_ticket_submitted ? "Sudah" : "Belum", student.ruas_score === null ? "-" : String(student.ruas_score)]);
  // Lebar kolom mengikuti isi (lib/rekap-pdf): tidak ada lagi teks
  // terpotong seperti "terkumpul" pada lebar tetap lama. Lebar cetak
  // halaman A4 potret di antara margin 36pt kiri/kanan = 523pt, dan
  // perencana melebarkan tabel hingga tepat memenuhi lebar itu.
  const widthPlan = planRekapColumnWidths({ headers, rows, measure: measurePdfText, headerFontSize: 8, bodyFontSize: 7.5, cellPaddingX: 4, maxTableWidth: 523, wrapColumnIndex: 1 });
  const columns = headers.map((title, index) => ({ title, width: widthPlan.widths[index]!, chars: widthPlan.chars[index]! }));
  // Warna latar sel menurut ketuntasan (lib/rekap-pdf). Penugasan
  // dianggap memakai kuis RUAS bila ada bukti impor nilai RUAS untuk
  // penugasan ini (yang cocok terhitung di ringkasan, sisanya tercatat
  // sebagai baris tak cocok) — lihat catatan model data di lib.
  const ruasBerlaku = data.summary.ruas_scored > 0 || data.ruas_unmatched.length > 0;
  const cellFills: (RekapCellFill)[][] = data.students.map((student) => {
    const fills = planRekapRowFills({
      materiState: readingStateOf(student),
      lkpdStatus: student.submission_status,
      nilai: student.total_score,
      exitTicketSubmitted: student.exit_ticket_submitted,
      ruasScore: student.ruas_score,
      ruasBerlaku,
    });
    return [null, null, null, fills.materi, fills.lkpd, fills.nilai, fills.exit, fills.ruas];
  });
  return createTabularPdf(`SIMAK - Rekap Sesi: ${data.assignment.title}`, `Batas: ${pdfDate(data.assignment.due_at)} | Murid: ${data.summary.total_students} | Hadir: ${data.summary.hadir} | Kumpul: ${data.summary.submitted} | Exit: ${data.summary.exit_ticket}`, columns, rows, { cellFills, headerColor: REKAP_HEADER_PDF_COLOR });
}
function createRangePdf(data: { from: string | undefined; to: string | undefined; summary: { assignments: number; students: number; hadir: number; submitted: number; exit_ticket: number; ruas_scored: number }; assignments: SessionReportData[] }) {
  const columns = [{ title: "No.", width: 28, chars: 4 }, { title: "Penugasan", width: 190, chars: 30 }, { title: "Dibuka", width: 90, chars: 14 }, { title: "Murid", width: 48, chars: 7 }, { title: "Hadir", width: 48, chars: 7 }, { title: "Kumpul", width: 52, chars: 8 }, { title: "Exit", width: 48, chars: 7 }, { title: "RUAS", width: 48, chars: 7 }];
  const rows = data.assignments.map((report, index) => [String(index + 1), report.assignment.title, pdfDate(report.assignment.opens_at), String(report.summary.total_students), String(report.summary.hadir), String(report.summary.submitted), String(report.summary.exit_ticket), String(report.summary.ruas_scored)]);
  return createTabularPdf(`SIMAK - Rekap Rentang ${data.from} s.d. ${data.to}`, `Penugasan: ${data.summary.assignments} | Murid: ${data.summary.students} | Hadir: ${data.summary.hadir} | Kumpul: ${data.summary.submitted} | Exit: ${data.summary.exit_ticket} | RUAS: ${data.summary.ruas_scored}`, columns, rows);
}
type TabularPdfOptions = { cellFills?: (RekapCellFill)[][]; headerColor?: string; footerRow?: string[]; footerColor?: string };
function createTabularPdf(title: string, subtitle: string, columns: { title: string; width: number; chars: number }[], tableRows: string[][], options: TabularPdfOptions = {}) {
  // Baris kaki (footerRow, tambahan aditif untuk Rekap per TP) ikut
  // dihitung dalam paginasi sebagai baris terakhir; pemanggil lama
  // yang tidak mengisinya tidak berubah sama sekali.
  const allRows = options.footerRow ? [...tableRows, options.footerRow] : tableRows;
  const footerIndex = options.footerRow ? allRows.length - 1 : -1;
  const pageRows: string[][][] = []; const pageFills: (RekapCellFill)[][][] = []; let currentPage: string[][] = []; let currentFills: (RekapCellFill)[][] = []; let currentHeight = 0;
  allRows.forEach((row, rowIndex) => { const height = pdfRowHeight(row, columns); if (currentPage.length > 0 && currentHeight + height > 661) { pageRows.push(currentPage); pageFills.push(currentFills); currentPage = []; currentFills = []; currentHeight = 0; } currentPage.push(row); currentFills.push(options.cellFills?.[rowIndex] ?? []); currentHeight += height; });
  if (currentPage.length > 0 || pageRows.length === 0) { pageRows.push(currentPage); pageFills.push(currentFills); }
  const objects: (string | null)[] = [null, "<< /Type /Catalog /Pages 2 0 R >>", null, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]; const pageRefs: string[] = [];
  let pageStart = 0;
  for (const [index, rows] of pageRows.entries()) { const footerLocal = footerIndex >= pageStart && footerIndex < pageStart + rows.length ? footerIndex - pageStart : -1; const content = createPdfTablePage(title, subtitle, rows, columns, index + 1, pageRows.length, pageFills[index] ?? [], options.headerColor, footerLocal, options.footerColor); pageStart += rows.length; const pageObject = objects.length; const contentObject = pageObject + 1; pageRefs.push(`${pageObject} 0 R`); objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObject} 0 R >>`); objects.push(`<< /Length ${content.length} >>\nstream\n${content}endstream`); }
  objects[2] = `<< /Type /Pages /Kids [${pageRefs.join(" ")}] /Count ${pageRows.length} >>`; let pdf = "%PDF-1.4\n"; const offsets = [0];
  for (let index = 1; index < objects.length; index += 1) { offsets[index] = pdf.length; pdf += `${index} 0 obj\n${objects[index]}\nendobj\n`; }
  const xrefOffset = pdf.length; pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`; for (let index = 1; index < objects.length; index += 1) pdf += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`; return `${pdf}trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
}
function createPdfTablePage(title: string, subtitle: string, rows: string[][], columns: { title: string; width: number; chars: number }[], pageNumber: number, pageCount: number, rowFills: (RekapCellFill)[][] = [], headerColor?: string, footerRowIndex = -1, footerColor?: string) {
  const left = 36; const tableWidth = columns.reduce((total, column) => total + column.width, 0); let content = pdfText(title, left, 805, 15) + pdfText(subtitle, left, 783, 8); if (pageCount > 1) content += pdfText(`Halaman ${pageNumber} dari ${pageCount}`, 470, 805, 8);
  let y = 735; content += pdfRect(left, y - 24, tableWidth, 24, true, headerColor); let x = left; for (const column of columns) { content += pdfText(column.title, x + 4, y - 16, 8); x += column.width; } y -= 24;
  rows.forEach((row, rowIndex) => { const height = pdfRowHeight(row, columns); content += pdfRect(left, y - height, tableWidth, height); if (rowIndex === footerRowIndex && footerColor) content += pdfCellFill(left, y - height, tableWidth, height, footerColor); const fills = rowFills[rowIndex] ?? []; x = left; row.forEach((value, index) => { const fill = fills[index]; if (fill) content += pdfCellFill(x, y - height, columns[index]!.width, height, rekapFillPdfColor(fill)); x += columns[index]!.width; }); x = left; row.forEach((value, index) => { const column = columns[index]!; wrapPdfText(value, column.chars).forEach((line, lineIndex) => { content += pdfText(line, x + 4, y - 14 - lineIndex * 10, 7.5); }); x += column.width; }); x = left; for (const column of columns.slice(0, -1)) { x += column.width; content += `${x} ${y - height} m ${x} ${y} l S\n`; } y -= height; });
  return content;
}
function pdfRowHeight(row: string[], columns: { chars: number }[]) { return Math.max(24, Math.max(...row.map((value, index) => wrapPdfText(value, columns[index]!.chars).length)) * 10 + 10); }
function wrapPdfText(value: string, maxChars: number) { const words = value.split(/\s+/).filter(Boolean); const lines: string[] = []; let current = ""; for (const word of words) { if (word.length > maxChars) { if (current) lines.push(current); for (let index = 0; index < word.length; index += maxChars) lines.push(word.slice(index, index + maxChars)); current = ""; continue; } const next = current ? `${current} ${word}` : word; if (next.length > maxChars) { lines.push(current); current = word; } else current = next; } if (current) lines.push(current); return lines.length > 0 ? lines : [""]; }
function pdfRect(x: number, y: number, width: number, height: number, fill = false, fillColor = "0.93 0.95 0.98") { return fill ? `${fillColor} rg ${x} ${y} ${width} ${height} re f 0 0 0 rg ${x} ${y} ${width} ${height} re S\n` : `${x} ${y} ${width} ${height} re S\n`; }
function pdfCellFill(x: number, y: number, width: number, height: number, color: string) { return `${color} rg ${x} ${y} ${width} ${height} re f 0 0 0 rg\n`; }
function pdfDate(value: Date | null) { return value ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(value) : "-"; }
function pdfText(value: string, x: number, y: number, size: number) { const safe = value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7E]/g, "?").replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)"); return `BT /F1 ${size} Tf ${x} ${y} Td (${safe}) Tj ET\n`; }

// --- Rekap per TP: keluaran -------------------------------------------------
// Sengaja diletakkan di akhir berkas: irisan sumber fungsi lama yang
// dikunci suite lama (createSessionPdf → createRangePdf →
// TabularPdfOptions, respondSessionCsv → respondRangePdf) tidak
// berubah isinya oleh tambahan ini.
function respondTpReport(c: any, bundle: TpReportBundle, format: string | undefined) {
  const filename = `simak-rekap-tp-${bundle.data.class.id}-${tpFileSlug(bundle.data.topic_group)}`;
  if (format === "csv") return respondTpCsv(c, bundle, filename);
  if (format === "pdf") { const pdf = createTpPdf(bundle); c.header("Content-Type", "application/pdf"); c.header("Content-Disposition", `attachment; filename=\"${filename}.pdf\"`); return c.body(pdf); }
  return c.json({ ok: true, data: bundle.data });
}
function respondTpCsv(c: any, bundle: TpReportBundle, filename: string) {
  const { data } = bundle;
  const csvRows = [["Nama", ...data.assignments.map((assignment) => assignment.label), "Rerata"], ...data.students.map((student) => [student.name, ...student.scores.map((score) => formatTpCsvValue(score)), formatTpCsvValue(student.average)])];
  const csv = `\uFEFF${csvRows.map((row) => row.map(csvEscape).join(",")).join("\r\n")}\r\n`; c.header("Content-Type", "text/csv; charset=utf-8"); c.header("Content-Disposition", `attachment; filename=\"${filename}.csv\"`); return c.body(csv);
}
function createTpPdf(bundle: TpReportBundle) {
  const { data, matrix } = bundle;
  const headers = ["No.", "Murid", ...data.assignments.map((assignment) => assignment.label), "Rerata"];
  const rows = data.students.map((student, index) => [String(index + 1), student.name, ...student.scores.map((score) => formatTpScore(score)), formatTpScore(student.average)]);
  // Lebar kolom mengikuti isi seperti Rekap Sesi (perencana yang
  // sama, lebar cetak 523pt, kolom Murid sebagai kolom bungkus).
  const widthPlan = planRekapColumnWidths({ headers, rows, measure: measurePdfText, headerFontSize: 8, bodyFontSize: 7.5, cellPaddingX: 4, maxTableWidth: 523, wrapColumnIndex: 1 });
  const columns = headers.map((title, index) => ({ title, width: widthPlan.widths[index]!, chars: widthPlan.chars[index]! }));
  // Warna sel dari matriks lib/rekap-tp (aturan planRekapCellFill
  // kolom "nilai" yang sama dengan Rekap Sesi).
  const cellFills: RekapCellFill[][] = matrix.students.map((student) => [null, null, ...student.fills, student.averageFill]);
  const footerRow = ["", "Rata-rata kelas", ...data.class_averages.map((value) => formatTpScore(value)), formatTpScore(data.overall_average)];
  // Pemisah judul memakai "-" biasa seperti judul Rekap Sesi —
  // aksara di luar ASCII tercetak menjadi "?" oleh penulis PDF.
  return createTabularPdf(`SIMAK - Rekap TP: ${data.topic_group} - ${data.class.name}`, `Penugasan: ${data.assignments.length} | Murid: ${data.students.length} | Dicetak: ${pdfDate(new Date())}`, columns, rows, { cellFills, headerColor: REKAP_HEADER_PDF_COLOR, footerRow, footerColor: REKAP_HEADER_PDF_COLOR });
}
