"use client";

// Latar "grafik sinus": kertas grafik hidup dengan kurva y = sin x dan
// y = cos x yang berjalan pelan. Kanvas transparan di lapisan latar
// (gradasi, blob, dan orb asli tetap terlihat), tidak pernah menerima
// klik, dan tidak mengubah perilaku halaman apa pun.
//
// Varian "penuh" (beranda): kisi tipis, sumbu, label, garis putus-putus
// dan titik nilai sinus mengikuti kursor; kursor naik-turun dari sumbu
// mengubah amplitudo dengan halus. Kurva lebih pucat di kiri tempat teks
// hero dan lebih tegas di kanan yang kosong.
// Varian "tipis" (login): kurva pucat berjangkar rendah saja, tanpa kisi,
// label, maupun titik, supaya kolom formulir transparan tetap bersih.
//
// Tanpa kursor gelombang tetap berjalan dan titik acuannya bergerak
// sendiri; prefers-reduced-motion menggambar diam satu kali.

import { useEffect, useRef } from "react";
import {
  amplitudoDariKursor,
  amplitudoDiam,
  faktorKepekatan,
  jangkarSumbu,
  yKurva,
  type VarianGelombang,
} from "../lib/gelombang-sinus";

// Warna identitas SIMAK: biru brand, teal landing, oranye tipis secukupnya.
const BIRU = "23, 92, 211";
const TEAL = "14, 147, 132";
const ORANYE = "242, 128, 32";

type Kurva = {
  warna: string;
  geserFase: number;
  skalaAmplitudo: number;
  tebal: number;
  pekatKiri: number;
  pekatKanan: number;
};

const KURVA: Record<VarianGelombang, Kurva[]> = {
  penuh: [
    { warna: BIRU, geserFase: 0, skalaAmplitudo: 1, tebal: 2.6, pekatKiri: 0.3, pekatKanan: 0.85 },
    { warna: TEAL, geserFase: Math.PI / 2, skalaAmplitudo: 0.66, tebal: 2, pekatKiri: 0.22, pekatKanan: 0.65 },
    { warna: ORANYE, geserFase: Math.PI, skalaAmplitudo: 0.38, tebal: 1.8, pekatKiri: 0.18, pekatKanan: 0.5 },
  ],
  tipis: [
    { warna: BIRU, geserFase: 0, skalaAmplitudo: 1, tebal: 2, pekatKiri: 0.18, pekatKanan: 0.18 },
    { warna: TEAL, geserFase: Math.PI / 2, skalaAmplitudo: 0.66, tebal: 1.6, pekatKiri: 0.14, pekatKanan: 0.14 },
    { warna: ORANYE, geserFase: Math.PI, skalaAmplitudo: 0.38, tebal: 1.4, pekatKiri: 0.1, pekatKanan: 0.1 },
  ],
};

export function GelombangSinus({ varian }: { varian: VarianGelombang }) {
  const kanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const kanvas = kanvasRef.current;
    if (!kanvas) return;
    const ctx = kanvas.getContext("2d");
    if (!ctx) return;

    const penuh = varian === "penuh";
    const gerakMinimum = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let lebar = 0;
    let tinggi = 0;
    let waktu = 0;
    let kursor: { x: number; y: number } | null = null;
    let acuanX = 0;
    let amplitudo = amplitudoDiam(varian);
    let rangka = 0;
    let terakhir = 0;

    function gambar() {
      if (!ctx || lebar === 0 || tinggi === 0) return;
      ctx.clearRect(0, 0, lebar, tinggi);
      const sumbu = jangkarSumbu(varian, tinggi);
      const faktor = faktorKepekatan(lebar);

      if (penuh) {
        // Kisi kertas grafik nyaris tak terlihat, sejajar sumbu.
        ctx.strokeStyle = `rgba(${BIRU}, 0.055)`;
        ctx.lineWidth = 1;
        for (let x = 0; x <= lebar; x += 34) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, tinggi);
          ctx.stroke();
        }
        for (let y = sumbu % 34; y <= tinggi; y += 34) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(lebar, y);
          ctx.stroke();
        }
        // Sumbu horizontal dengan mata panah kecil di kanan.
        ctx.strokeStyle = `rgba(${BIRU}, 0.2)`;
        ctx.beginPath();
        ctx.moveTo(0, sumbu);
        ctx.lineTo(lebar, sumbu);
        ctx.moveTo(lebar - 10, sumbu - 4);
        ctx.lineTo(lebar - 2, sumbu);
        ctx.lineTo(lebar - 10, sumbu + 4);
        ctx.stroke();
      }

      for (const kurva of KURVA[varian]) {
        const gradasi = ctx.createLinearGradient(0, 0, lebar, 0);
        gradasi.addColorStop(0, `rgba(${kurva.warna}, ${kurva.pekatKiri * faktor})`);
        gradasi.addColorStop(1, `rgba(${kurva.warna}, ${kurva.pekatKanan * faktor})`);
        ctx.strokeStyle = gradasi;
        ctx.lineWidth = kurva.tebal;
        ctx.beginPath();
        for (let x = 0; x <= lebar; x += 3) {
          const y = yKurva(x, sumbu, amplitudo * kurva.skalaAmplitudo, kurva.geserFase, waktu);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      if (!penuh) return;

      // Label di kanan, di atas daerah kurva dan jauh dari teks hero;
      // disembunyikan di layar sempit yang teksnya memenuhi lebar.
      if (lebar >= 820) {
        ctx.font = "italic 600 17px Georgia, serif";
        ctx.textAlign = "right";
        ctx.fillStyle = `rgba(${BIRU}, 0.75)`;
        ctx.fillText("y = sin x", lebar - 28, sumbu - 124);
        ctx.fillStyle = `rgba(${TEAL}, 0.8)`;
        ctx.fillText("y = cos x", lebar - 28, sumbu - 100);
      }

      // Garis putus-putus pada titik acuan, hanya di pita sumbu, dengan
      // titik menandai nilai sinus di sana.
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = `rgba(${BIRU}, 0.35)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(acuanX, sumbu - 150);
      ctx.lineTo(acuanX, sumbu + 150);
      ctx.stroke();
      ctx.setLineDash([]);
      const titikY = yKurva(acuanX, sumbu, amplitudo, 0, waktu);
      ctx.fillStyle = `rgba(${BIRU}, 0.9)`;
      ctx.beginPath();
      ctx.arc(acuanX, titikY, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(acuanX, titikY, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }

    function ukur() {
      if (!kanvas || !ctx) return;
      const kotak = kanvas.getBoundingClientRect();
      lebar = kotak.width;
      tinggi = kotak.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      kanvas.width = Math.round(lebar * dpr);
      kanvas.height = Math.round(tinggi * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (acuanX === 0) acuanX = lebar * 0.68;
      if (gerakMinimum) gambar();
    }

    function langkah(sekarang: number) {
      rangka = window.requestAnimationFrame(langkah);
      if (document.hidden) {
        terakhir = sekarang;
        return;
      }
      // Selisih waktu dijepit supaya jeda panjang tidak melompatkan kurva.
      waktu += Math.min(0.05, terakhir ? (sekarang - terakhir) / 1000 : 0);
      terakhir = sekarang;
      const sumbu = jangkarSumbu(varian, tinggi);
      const sasaranAmplitudo = kursor
        ? amplitudoDariKursor(varian, kursor.y - sumbu)
        : amplitudoDiam(varian);
      amplitudo += (sasaranAmplitudo - amplitudo) * 0.06;
      // Tanpa kursor titik acuan menyapu sendiri pelan-pelan.
      const sasaranX = kursor ? kursor.x : lebar * (0.5 + 0.32 * Math.sin(waktu * 0.35));
      acuanX += (sasaranX - acuanX) * 0.08;
      gambar();
    }

    function padaKursor(kejadian: PointerEvent) {
      if (!kanvas) return;
      // Kanvas tidak menerima klik, jadi kursor didengar di window dan
      // dikonversi terhadap kotak kanvas saat kejadian — halaman yang
      // digulir tetap tepat.
      const kotak = kanvas.getBoundingClientRect();
      const x = kejadian.clientX - kotak.left;
      const y = kejadian.clientY - kotak.top;
      kursor = x >= 0 && x <= kotak.width && y >= 0 && y <= kotak.height ? { x, y } : null;
    }
    function kursorPergi() {
      kursor = null;
    }

    ukur();
    let pengamat: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      pengamat = new ResizeObserver(ukur);
      pengamat.observe(kanvas);
    } else {
      window.addEventListener("resize", ukur);
    }
    if (!gerakMinimum) {
      window.addEventListener("pointermove", padaKursor, { passive: true });
      document.documentElement.addEventListener("pointerleave", kursorPergi);
      window.addEventListener("blur", kursorPergi);
      rangka = window.requestAnimationFrame(langkah);
    }

    return () => {
      window.cancelAnimationFrame(rangka);
      pengamat?.disconnect();
      window.removeEventListener("resize", ukur);
      window.removeEventListener("pointermove", padaKursor);
      document.documentElement.removeEventListener("pointerleave", kursorPergi);
      window.removeEventListener("blur", kursorPergi);
    };
  }, [varian]);

  return (
    <canvas
      ref={kanvasRef}
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        display: "block",
        zIndex: 0,
        pointerEvents: "none",
      }}
    />
  );
}
