// Helper murni Rekap per TP (web): daftar opsi TP untuk pemilih di
// tab Rentang Langkah 5 diturunkan dari modul-modul guru yang sudah
// dimuat halaman — kelompok materi (topic_group) yang benar-benar
// terisi, unik, terurut alfabetis. Modul belum berkelompok (null /
// kosong) tidak pernah menjadi opsi: endpoint API memang menolak
// topicGroup kosong.

export function distinctTopicGroups(
  modules: ReadonlyArray<{ topic_group: string | null }>,
): string[] {
  const seen = new Set<string>();
  const groups: string[] = [];
  for (const module of modules) {
    const group = (module.topic_group ?? "").trim();
    if (group && !seen.has(group)) {
      seen.add(group);
      groups.push(group);
    }
  }
  return groups.sort((a, b) => a.localeCompare(b));
}

/** Jalur unduhan laporan TP (dipakai fetch blob di halaman guru). */
export function tpReportPath(classId: number, topicGroup: string, format: "pdf" | "csv"): string {
  return `/reports/tp?classId=${classId}&topicGroup=${encodeURIComponent(topicGroup)}&format=${format}`;
}
