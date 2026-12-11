// Tests for latar grafik sinus (lib/gelombang-sinus.ts + wiring beranda/login).
// Run with bun from apps/web:  bun lib/gelombang-sinus.test.mjs
//
// Yang dikunci di sini:
//  - Amplitudo dari kursor selalu terjepit pada batas variannya, dan
//    varian tipis selalu jauh lebih kecil daripada varian penuh.
//  - Kurva benar-benar sinus: periodik satu PERIODE_PX, kosinus adalah
//    sinus bergeser π/2, dan nilainya tidak pernah melewati amplitudo.
//  - Jangkar sumbu: beranda berjangkar dari atas (daerah hero) walau
//    halaman memanjang; login berjangkar rendah di bawah formulir.
//  - Wiring: beranda memakai varian penuh, login varian tipis, kanvas
//    tidak menerima klik, tersembunyi dari pembaca layar, dan
//    prefers-reduced-motion dihormati.
import { readFileSync } from "node:fs";
import {
  PERIODE_PX,
  amplitudoDariKursor,
  amplitudoDiam,
  faktorKepekatan,
  jangkarSumbu,
  yKurva,
} from "./gelombang-sinus.ts";

let passed = 0;
let failed = 0;

function check(label, condition, detail = "") {
  if (condition) {
    passed++;
    console.log(`  PASS ${label}`);
  } else {
    failed++;
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

const dekat = (a, b) => Math.abs(a - b) < 1e-9;

check("amplitudo penuh terjepit 36–92", [-5000, -300, 0, 120, 5000].every((j) => {
  const a = amplitudoDariKursor("penuh", j);
  return a >= 36 && a <= 92;
}));
check("amplitudo tipis terjepit 18–38", [-5000, -300, 0, 120, 5000].every((j) => {
  const a = amplitudoDariKursor("tipis", j);
  return a >= 18 && a <= 38;
}));
check("kursor di sumbu → amplitudo terkecil", amplitudoDariKursor("penuh", 0) === 36 && amplitudoDariKursor("tipis", 0) === 18);
check("jarak di atas dan di bawah sumbu sama pengaruhnya", amplitudoDariKursor("penuh", -150) === amplitudoDariKursor("penuh", 150));
check("kursor menjauh → amplitudo membesar", amplitudoDariKursor("penuh", 150) > amplitudoDariKursor("penuh", 50));
check("tipis selalu lebih kecil daripada penuh", amplitudoDariKursor("tipis", 5000) < amplitudoDariKursor("penuh", 5000) && amplitudoDiam("tipis") < amplitudoDiam("penuh"));
check("amplitudo diam di dalam batas variannya", amplitudoDiam("penuh") >= 36 && amplitudoDiam("penuh") <= 92 && amplitudoDiam("tipis") >= 18 && amplitudoDiam("tipis") <= 38);

check("kurva periodik satu periode piksel", [0, 137, 640].every((x) =>
  dekat(yKurva(x, 400, 58, 0, 2.5), yKurva(x + PERIODE_PX, 400, 58, 0, 2.5))));
check("kosinus = sinus bergeser π/2 (di x=0, t=0 berada di puncak)", dekat(yKurva(0, 400, 58, Math.PI / 2, 0), 400 - 58));
check("sinus di x=0, t=0 memotong sumbu", dekat(yKurva(0, 400, 58, 0, 0), 400));
check("kurva ketiga (geser π) cerminan sinus terhadap sumbu", [50, 210, 900].every((x) =>
  dekat(yKurva(x, 400, 58, 0, 1.2) - 400, -(yKurva(x, 400, 58, Math.PI, 1.2) - 400))));
check("nilai kurva tidak pernah melewati amplitudo", Array.from({ length: 200 }, (_, i) => i * 9).every((x) =>
  Math.abs(yKurva(x, 400, 58, 0, 3.7) - 400) <= 58 + 1e-9));

check("sumbu beranda berjangkar dari atas, tidak ikut halaman panjang", jangkarSumbu("penuh", 2400) === 420 && jangkarSumbu("penuh", 700) === 300);
check("sumbu login berjangkar rendah (84% tinggi)", dekat(jangkarSumbu("tipis", 900), 756));
check("kurva login tetap di sepertiga bawah walau amplitudo terbesar", jangkarSumbu("tipis", 900) - amplitudoDariKursor("tipis", 5000) > 600);
check("layar sempit menipiskan kurva", faktorKepekatan(390) < 1 && faktorKepekatan(1280) === 1);

const beranda = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
const login = readFileSync(new URL("../app/login/page.tsx", import.meta.url), "utf8");
const komponen = readFileSync(new URL("../components/GelombangSinus.tsx", import.meta.url), "utf8");
check("beranda memakai varian penuh", beranda.includes('<GelombangSinus varian="penuh" />'));
check("login memakai varian tipis", login.includes('<GelombangSinus varian="tipis" />'));
check("kanvas tidak menerima klik dan tersembunyi dari pembaca layar", komponen.includes('pointerEvents: "none"') && komponen.includes('aria-hidden="true"'));
check("kanvas di lapisan latar (zIndex 0, absolute)", komponen.includes("zIndex: 0") && komponen.includes('position: "absolute"'));
check("prefers-reduced-motion dihormati", komponen.includes("(prefers-reduced-motion: reduce)"));
check("berhenti menggambar saat tab tersembunyi", komponen.includes("document.hidden"));
check("label dan titik hanya varian penuh", komponen.includes("if (!penuh) return;") && komponen.includes("y = sin x") && komponen.includes("y = cos x"));
check("tanpa dependency baru (hanya react + lib sendiri)", !/from "(?!react"|\.\.\/lib\/gelombang-sinus")/.test(komponen));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
