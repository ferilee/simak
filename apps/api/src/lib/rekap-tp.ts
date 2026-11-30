// Logika murni Rekap per TP (Pantau Hasil → Rekap per TP): mengurai
// nomor ATP dari judul penugasan, mengurutkan kolom penugasan,
// memberi label kolom, memutar nilai per penugasan menjadi matriks
// murid × ATP, dan menghitung rerata. Berkas ini TIDAK menyentuh DB —
// route reports.ts memuat baris Rekap Sesi per penugasan lewat
// loadSessionReportData yang sudah ada, lalu menyerahkan petanya ke
// sini. Aturan laporan mengikuti format yang disetujui pemilik
// (dibuktikan lewat PDF manual 30 Nov 2026): satu baris per murid
// roster kelas, satu kolom per ATP, nilai LKPD kelompok diwariskan ke
// anggota (warisan itu diselesaikan loadSessionReportData, bukan di
// sini), ATP belum ternilai tampil kosong dan TIDAK ikut menghitung
// rerata — rerata hanya dari nilai yang ada.
import { planRekapCellFill, type RekapCellFill, type RekapLkpdStatus } from "./rekap-pdf";

export type AtpNumber = { major: number; minor: number };

/**
 * Nomor ATP dari judul: pola "ATP 2.1" boleh muncul di mana saja
 * dalam judul SIMAK ("LKPD ATP 2.4 — …", "X1-MAT-… · ATP 3.1 — …").
 * Tanpa "ATP" di depannya angka tidak ditebak. Regex biasa tanpa
 * lookbehind (larangan repo).
 */
export function parseAtpFromTitle(title: string): AtpNumber | null {
  const match = /ATP\s+(\d+)\.(\d+)/i.exec(title ?? "");
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]) };
}

export type TpAssignmentLike = {
  id: number;
  title: string;
  /** Waktu buka penugasan (Date atau string ISO) untuk pemecah seri. */
  opensAt: Date | string;
};

function opensAtTime(value: Date | string): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

/**
 * Urutan kolom: penugasan bernomor ATP lebih dulu (mayor lalu minor
 * menaik); seri nomor yang sama dipecah opens_at menaik lalu id;
 * penugasan tanpa nomor ATP sesudahnya (opens_at menaik lalu id).
 * Tidak mengubah array masukan.
 */
export function sortTpAssignments<T extends TpAssignmentLike>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => {
    const atpA = parseAtpFromTitle(a.title);
    const atpB = parseAtpFromTitle(b.title);
    if (atpA && atpB) {
      if (atpA.major !== atpB.major) return atpA.major - atpB.major;
      if (atpA.minor !== atpB.minor) return atpA.minor - atpB.minor;
    } else if (atpA) return -1;
    else if (atpB) return 1;
    const timeDiff = opensAtTime(a.opensAt) - opensAtTime(b.opensAt);
    if (timeDiff !== 0) return timeDiff;
    return a.id - b.id;
  });
}

/** Label kolom untuk judul tanpa nomor ATP: judul dipangkas ±24 karakter. */
export function fallbackTpLabel(title: string): string {
  const trimmed = (title ?? "").trim();
  return trimmed.length > 24 ? trimmed.slice(0, 24).trimEnd() : trimmed;
}

/**
 * Label kolom untuk daftar penugasan yang SUDAH terurut: "ATP x.y"
 * dari nomor terurai; nomor yang sama berulang diberi akhiran
 * " (2)", " (3)", dst. Judul tanpa nomor memakai judul terpangkas;
 * label akhir yang tetap ganda (judul terpangkas sama) ikut diberi
 * akhiran yang sama supaya kepala kolom tidak ambigu.
 */
export function tpColumnLabels(sorted: readonly TpAssignmentLike[]): string[] {
  const counts = new Map<string, number>();
  return sorted.map((assignment) => {
    const atp = parseAtpFromTitle(assignment.title);
    const base = atp ? `ATP ${atp.major}.${atp.minor}` : fallbackTpLabel(assignment.title);
    const seen = (counts.get(base) ?? 0) + 1;
    counts.set(base, seen);
    return seen === 1 ? base : `${base} (${seen})`;
  });
}

export type TpCellInput = {
  /** total_score baris Rekap Sesi murid pada penugasan itu; null = belum ada nilai. */
  score: number | null;
  /** Status submisi baris Rekap Sesi (untuk aturan warna sel). */
  lkpdStatus: RekapLkpdStatus;
};

export type TpStudentInput = { student_id: number; name: string };

export type TpMatrixStudent = {
  student_id: number;
  name: string;
  scores: (number | null)[];
  /** Rerata dari nilai yang ada saja (1 desimal); null bila kosong semua. */
  average: number | null;
  /** Warna sel per kolom menurut aturan Rekap Sesi (planRekapCellFill "nilai"). */
  fills: RekapCellFill[];
  averageFill: RekapCellFill;
};

export type TpMatrix = {
  students: TpMatrixStudent[];
  /** Rerata per kolom dari nilai yang ada di kolom itu; null bila kolom kosong. */
  class_averages: (number | null)[];
  /** Rerata seluruh sel bernilai; null bila tidak ada nilai sama sekali. */
  overall_average: number | null;
};

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function averageOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return round1(values.reduce((sum, value) => sum + value, 0) / values.length);
}

/**
 * Warna satu sel nilai memakai perencana Rekap Sesi yang sama persis
 * (kolom "nilai"): nilai ada & < 60 → merah; belum ada nilai mengikuti
 * status LKPD barisnya (belum → merah; draf/terkumpul/dinilai → kuning).
 */
export function tpCellFill(cell: TpCellInput): RekapCellFill {
  return planRekapCellFill("nilai", {
    materiState: "tuntas",
    lkpdStatus: cell.lkpdStatus,
    nilai: cell.score,
    exitTicketSubmitted: true,
    ruasScore: null,
    ruasBerlaku: false,
  });
}

/**
 * Putar peta nilai per penugasan menjadi matriks. `cells` memetakan
 * assignmentId → studentId → sel; murid tanpa entri pada suatu
 * penugasan (bukan sasaran / belum ada baris) menjadi sel kosong
 * berstatus "belum". Urutan kolom mengikuti `assignments` apa adanya
 * (route mengurutkan lebih dulu lewat sortTpAssignments).
 */
export function buildTpMatrix(input: {
  students: readonly TpStudentInput[];
  assignments: readonly { id: number }[];
  cells: ReadonlyMap<number, ReadonlyMap<number, TpCellInput>>;
}): TpMatrix {
  const columnValues: number[][] = input.assignments.map(() => []);
  const allValues: number[] = [];
  const students = input.students.map((student) => {
    const scores: (number | null)[] = [];
    const fills: RekapCellFill[] = [];
    const present: number[] = [];
    input.assignments.forEach((assignment, columnIndex) => {
      const cell = input.cells.get(assignment.id)?.get(student.student_id) ?? { score: null, lkpdStatus: "belum" as const };
      scores.push(cell.score);
      fills.push(tpCellFill(cell));
      if (cell.score !== null) {
        present.push(cell.score);
        columnValues[columnIndex]!.push(cell.score);
        allValues.push(cell.score);
      }
    });
    const average = averageOf(present);
    return {
      student_id: student.student_id,
      name: student.name,
      scores,
      average,
      fills,
      averageFill: tpCellFill({ score: average, lkpdStatus: average === null ? "belum" : "dinilai" }),
    };
  });
  return {
    students,
    class_averages: columnValues.map((values) => averageOf(values)),
    overall_average: averageOf(allValues),
  };
}

/**
 * Format angka PDF/CSV meniru Rekap Sesi: bilangan bulat tanpa
 * desimal, selain itu 1 desimal dengan titik. null → "-" (tampilan
 * PDF); CSV memakai string kosong lewat formatTpCsvValue.
 */
export function formatTpScore(value: number | null): string {
  if (value === null) return "-";
  const rounded = round1(value);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function formatTpCsvValue(value: number | null): string {
  return value === null ? "" : formatTpScore(value);
}

/** Slug nama berkas unduhan dari nama TP: huruf kecil, non-alfanumerik → "-". */
export function tpFileSlug(topicGroup: string): string {
  const slug = (topicGroup ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug || "tp";
}
