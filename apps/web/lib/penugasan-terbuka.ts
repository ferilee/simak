// Model tampilan Panel Penugasan Terbuka di ruang kerja guru (Langkah 5
// Pantau Hasil): dari payload GET /assignments yang memang sudah dimuat
// halaman, berkas ini menurunkan baris panel — chip waktu, teks sasaran,
// teks kemajuan, tab tujuan tombol Pantau — dan item "Perlu perhatian".
// Aturannya meniru lib API penugasan-terbuka (sumber kebenaran semantik):
// terbuka = terbit + opens_at sudah masuk; urutan lewat tenggat dulu
// lalu tenggat terdekat; perhatian = lewat tenggat / antrean menilai
// tertua > 48 jam / dibuka >= 3 hari tanpa pengumpulan. Semua hitungan
// hari memakai hari kalender WIB (Asia/Jakarta) agar sama dengan yang
// dilihat guru. Murni — tanpa state/DOM kecuali penyimpanan keadaan
// lipat panel di paling bawah berkas.

export type OpenPanelGradingLike = {
  submitted_count: number;
  graded_count: number;
  partial_count: number;
  grading_status: string;
  // Agregat Panel Penugasan Terbuka dari server (aditif); payload lama
  // tanpa keduanya dibaca sebagai penyebut tak diketahui + tanpa antrean.
  target_count?: number;
  oldest_ungraded_at?: string | null;
};

/** Bentuk minimal penugasan yang dibutuhkan panel. */
export type OpenPanelAssignmentLike = {
  id: number;
  title: string;
  status: string;
  work_mode: string;
  target_type: string;
  group_size: number | null;
  opens_at: string;
  due_at: string;
  classes: { id: number; name: string }[];
  students: { id: number }[];
  grading?: OpenPanelGradingLike | null;
};

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const ATTENTION_UNGRADED_AGE_MS = 48 * 60 * 60 * 1000;
const ATTENTION_QUIET_DAYS = 3;

/** Nomor hari kalender WIB untuk sebuah waktu (hari sejak epoch, WIB). */
export function wibDayNumber(ms: number): number {
  const shifted = new Date(ms + WIB_OFFSET_MS);
  return Math.floor(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) / DAY_MS);
}

export type TimeChip = { label: string; tone: "danger" | "warning" | "neutral" };

/** Chip waktu satu penugasan terbuka terhadap "sekarang" (hari WIB). */
export function timeChip(assignment: Pick<OpenPanelAssignmentLike, "due_at">, now: Date): TimeChip {
  const diff = wibDayNumber(Date.parse(assignment.due_at)) - wibDayNumber(now.getTime());
  if (diff < 0) return { label: `Lewat tenggat ${-diff} hari`, tone: "danger" };
  if (diff === 0) return { label: "Berakhir hari ini", tone: "warning" };
  return { label: `Berakhir dalam ${diff} hari`, tone: "neutral" };
}

/** Terbuka untuk panel: terbit dan jadwal bukanya sudah masuk. */
export function isOpenAssignment(assignment: Pick<OpenPanelAssignmentLike, "status" | "opens_at">, now: Date): boolean {
  return assignment.status === "terbit" && Date.parse(assignment.opens_at) <= now.getTime();
}

/** Jumlah lembar/unit yang sudah masuk tetapi belum tuntas dinilai. */
export function ungradedCount(assignment: OpenPanelAssignmentLike): number {
  const grading = assignment.grading;
  if (!grading) return 0;
  return Math.max(0, grading.submitted_count - grading.graded_count);
}

/** Tab Langkah 5 tujuan tombol Pantau: Nilai bila masih ada antrean, selain itu Rekap. */
export function pantauTab(assignment: OpenPanelAssignmentLike): "nilai" | "rekap" {
  return ungradedCount(assignment) > 0 ? "nilai" : "rekap";
}

/** Teks sasaran baris panel (pola yang sama dengan baris Langkah 4). */
export function targetLabel(assignment: OpenPanelAssignmentLike): string {
  if (assignment.target_type === "siswa") return `${assignment.students.length} siswa tertentu`;
  return assignment.classes.map((kelas) => kelas.name).join(", ") || "Tanpa kelas";
}

/** Label mode kelompok (👥) atau null untuk mode individu. */
export function groupLabel(assignment: OpenPanelAssignmentLike): string | null {
  if (assignment.work_mode !== "kelompok") return null;
  return assignment.group_size ? `👥 Kelompok · ${assignment.group_size} orang` : "👥 Kelompok";
}

/**
 * Teks kemajuan baris panel: pecahan terkumpul dari sasaran — kelompok
 * pada mode kelompok, murid pada mode individu — ditambah sisa antrean
 * menilai bila ada. Penyebut tak diketahui (payload lama / 0) jatuh ke
 * hitungan pengumpulan saja agar tidak pernah tampil "dari 0".
 */
export function progressLabel(assignment: OpenPanelAssignmentLike): string {
  const grading = assignment.grading;
  const submitted = grading?.submitted_count ?? 0;
  const target = grading?.target_count ?? 0;
  let base: string;
  if (target > 0) {
    base = assignment.work_mode === "kelompok"
      ? `${submitted} dari ${target} kelompok sudah mengumpulkan`
      : `${submitted} dari ${target} murid sudah mengumpulkan`;
  } else {
    base = `${submitted} pengumpulan masuk`;
  }
  const ungraded = ungradedCount(assignment);
  return ungraded > 0 ? `${base} · ${ungraded} menunggu dinilai` : base;
}

/** Persen bar progres tipis: terkumpul dari sasaran, dibatasi 0–100. */
export function progressPercent(assignment: OpenPanelAssignmentLike): number {
  const grading = assignment.grading;
  const target = grading?.target_count ?? 0;
  if (!grading || target <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((grading.submitted_count / target) * 100)));
}

export type OpenPanelRow = {
  assignment: OpenPanelAssignmentLike;
  chip: TimeChip;
  targetLabel: string;
  groupLabel: string | null;
  progressLabel: string;
  progressPercent: number;
  pantauTab: "nilai" | "rekap";
};

/**
 * Baris-baris panel dari semua penugasan: hanya yang terbuka, terurut
 * lewat tenggat dulu (paling lama lewat di atas) lalu tenggat terdekat
 * naik, id naik penentu seri. Tanpa batas jumlah — pemanggil memotong
 * untuk tampilan dan memakai panjangnya untuk tombol "Lihat semua".
 */
export function openPanelRows(assignments: readonly OpenPanelAssignmentLike[], now: Date): OpenPanelRow[] {
  const nowDay = wibDayNumber(now.getTime());
  return assignments
    .filter((assignment) => isOpenAssignment(assignment, now))
    .sort((a, b) => {
      const overdueA = wibDayNumber(Date.parse(a.due_at)) < nowDay ? 0 : 1;
      const overdueB = wibDayNumber(Date.parse(b.due_at)) < nowDay ? 0 : 1;
      if (overdueA !== overdueB) return overdueA - overdueB;
      const dueDiff = Date.parse(a.due_at) - Date.parse(b.due_at);
      if (dueDiff !== 0) return dueDiff;
      return a.id - b.id;
    })
    .map((assignment) => ({
      assignment,
      chip: timeChip(assignment, now),
      targetLabel: targetLabel(assignment),
      groupLabel: groupLabel(assignment),
      progressLabel: progressLabel(assignment),
      progressPercent: progressPercent(assignment),
      pantauTab: pantauTab(assignment),
    }));
}

export type AttentionViewItem = {
  key: string;
  rule: "lewat_tenggat" | "antrean_menilai" | "sepi";
  assignmentId: number;
  text: string;
  actionLabel: string;
  // "langkah4" = kelola di Langkah 4 (tutup/perpanjang/bagikan ulang);
  // "nilai" = antrean menilai di Langkah 5 tab Nilai.
  target: "langkah4" | "nilai";
};

/** Tanggal ringkas Bahasa Indonesia zona WIB, pola lib/label-kumpulkan. */
export function formatTanggalWib(iso: string): string {
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date(iso));
}

/**
 * Item "Perlu perhatian" siap tampil (teks jadi), terurut urgensi:
 * aturan 1 lewat tenggat (paling lama lewat di atas), aturan 2 antrean
 * menilai menua (tertua di atas), aturan 3 dibuka tapi sepi (paling
 * lama dibuka di atas). Satu penugasan boleh menyumbang lebih dari
 * satu item — tindakannya berbeda.
 */
export function attentionViewItems(assignments: readonly OpenPanelAssignmentLike[], now: Date): AttentionViewItem[] {
  const nowMs = now.getTime();
  const nowDay = wibDayNumber(nowMs);
  const staged: { item: AttentionViewItem; ruleOrder: number; severity: number }[] = [];
  for (const assignment of assignments) {
    if (!isOpenAssignment(assignment, now)) continue;
    const chip = timeChip(assignment, now);
    if (chip.tone === "danger") {
      const daysOverdue = nowDay - wibDayNumber(Date.parse(assignment.due_at));
      staged.push({
        ruleOrder: 0,
        severity: -daysOverdue,
        item: {
          key: `lewat-${assignment.id}`,
          rule: "lewat_tenggat",
          assignmentId: assignment.id,
          text: `${assignment.title} — batas berakhir ${daysOverdue} hari lalu, masih terbuka.`,
          actionLabel: "Kelola",
          target: "langkah4",
        },
      });
    }
    const ungraded = ungradedCount(assignment);
    const oldest = assignment.grading?.oldest_ungraded_at ?? null;
    if (ungraded > 0 && oldest !== null && nowMs - Date.parse(oldest) > ATTENTION_UNGRADED_AGE_MS) {
      staged.push({
        ruleOrder: 1,
        severity: Date.parse(oldest),
        item: {
          key: `antrean-${assignment.id}`,
          rule: "antrean_menilai",
          assignmentId: assignment.id,
          text: `${ungraded} lembar pada ${assignment.title} menunggu dinilai sejak ${formatTanggalWib(oldest)}.`,
          actionLabel: "Nilai sekarang",
          target: "nilai",
        },
      });
    }
    if ((assignment.grading?.submitted_count ?? 0) === 0) {
      const daysOpen = nowDay - wibDayNumber(Date.parse(assignment.opens_at));
      if (daysOpen >= ATTENTION_QUIET_DAYS) {
        staged.push({
          ruleOrder: 2,
          severity: -daysOpen,
          item: {
            key: `sepi-${assignment.id}`,
            rule: "sepi",
            assignmentId: assignment.id,
            text: `${assignment.title} — belum ada pengumpulan sejak dibuka ${daysOpen} hari lalu.`,
            actionLabel: "Kelola",
            target: "langkah4",
          },
        });
      }
    }
  }
  return staged
    .sort((a, b) => (a.ruleOrder - b.ruleOrder) || (a.severity - b.severity) || (a.item.assignmentId - b.item.assignmentId))
    .map((entry) => entry.item);
}

// ---------------------------------------------------------------------------
// Keadaan lipat panel, tersimpan lokal per perangkat (pola lib/nilai-saya):
// murni kosmetik — tanpa penyimpanan, panel selalu mulai terbuka.

export const PENUGASAN_TERBUKA_FOLD_KEY = "simak.penugasan-terbuka.lipat";

/** Baca keadaan lipat tersimpan; false bila belum ada atau penyimpanan tidak tersedia. */
export function readPanelFolded(): boolean {
  try {
    return window.localStorage.getItem(PENUGASAN_TERBUKA_FOLD_KEY) === "1";
  } catch {
    return false;
  }
}

/** Simpan keadaan lipat; kegagalan penyimpanan diabaikan. */
export function writePanelFolded(folded: boolean): void {
  try {
    window.localStorage.setItem(PENUGASAN_TERBUKA_FOLD_KEY, folded ? "1" : "0");
  } catch {
    // Abaikan — tanpa penyimpanan, panel mulai terbuka di kunjungan berikut.
  }
}
