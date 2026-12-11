// Geometri murni latar "grafik sinus" (beranda pengunjung + login).
// Tanpa DOM supaya bisa diuji langsung; penggambaran canvas-nya ada di
// components/GelombangSinus.tsx.
//
// Dua varian:
//  - "penuh" untuk beranda: kertas grafik, sumbu, label, dan titik nilai
//    sinus. Sumbu berjangkar dari ATAS halaman (daerah hero), bukan tengah
//    halaman, karena beranda bisa lebih panjang dari layar.
//  - "tipis" untuk login: kurva pucat berjangkar rendah, jauh di bawah
//    kolom formulir yang transparan, tanpa label dan tanpa kisi.

export type VarianGelombang = "penuh" | "tipis";

// Satu radian digambar selebar ini; satu periode penuh = 2π × SKALA_X piksel.
export const SKALA_X = 68;
export const PERIODE_PX = 2 * Math.PI * SKALA_X;

// Kecepatan kurva berjalan (radian per detik) — pelan, latar bukan tontonan.
export const KECEPATAN = 0.9;

const BATAS_AMPLITUDO: Record<VarianGelombang, { min: number; maks: number; diam: number; laju: number }> = {
  penuh: { min: 36, maks: 92, diam: 58, laju: 0.28 },
  tipis: { min: 18, maks: 38, diam: 26, laju: 0.08 },
};

function jepit(nilai: number, min: number, maks: number): number {
  return Math.min(maks, Math.max(min, nilai));
}

// Posisi sumbu horizontal (y = 0 pada grafik) dalam piksel dari atas kanvas.
export function jangkarSumbu(varian: VarianGelombang, tinggi: number): number {
  if (varian === "tipis") return tinggi * 0.84;
  // Daerah hero: cukup rendah supaya kurva tidak menenggelamkan judul,
  // tetapi tidak ikut turun bila halaman memanjang ke bawah.
  return jepit(tinggi * 0.38, 300, 420);
}

// Amplitudo sasaran dari jarak tegak kursor ke sumbu: kursor menjauh dari
// sumbu → gelombang membesar, selalu terjepit pada batas variannya.
// Jarak boleh negatif (kursor di atas sumbu); yang dipakai nilai mutlaknya.
export function amplitudoDariKursor(varian: VarianGelombang, jarakKeSumbu: number): number {
  const batas = BATAS_AMPLITUDO[varian];
  return jepit(batas.min + Math.abs(jarakKeSumbu) * batas.laju, batas.min, batas.maks);
}

// Amplitudo saat tidak ada kursor (HP, atau kursor keluar halaman).
export function amplitudoDiam(varian: VarianGelombang): number {
  return BATAS_AMPLITUDO[varian].diam;
}

// y kanvas satu kurva pada x tertentu. geserFase 0 = sinus, π/2 = kosinus.
// Tanda minus karena y kanvas bertambah ke bawah, sedangkan grafik
// matematika bertambah ke atas.
export function yKurva(
  x: number,
  sumbu: number,
  amplitudo: number,
  geserFase: number,
  waktu: number,
): number {
  return sumbu - Math.sin(x / SKALA_X - waktu * KECEPATAN + geserFase) * amplitudo;
}

// Di layar sempit teks hero memenuhi lebar halaman, jadi kurva ditipiskan
// lagi supaya tetap latar, bukan saingan teks.
export function faktorKepekatan(lebar: number): number {
  return lebar < 760 ? 0.65 : 1;
}
