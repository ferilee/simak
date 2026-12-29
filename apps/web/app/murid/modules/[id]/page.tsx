"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { apiRequest } from "../../../../lib/api";
import { planTableOfContents, tocAnchorForBlock, tocHeadingPrefix, type TocEntry } from "../../../../lib/daftar-isi";
import { ReadingProgress } from "../../../../components/ReadingProgress";
import { XpCelebration } from "../../../../components/XpCelebration";
import { xpPointsFor } from "../../../../lib/xp";
import { MuridBottomNav } from "../../../../components/MuridBottomNav";
import { MuridThemeGuard } from "../../../../components/MuridTheme";
import { InteractiveBlock } from "../../../../components/InteractiveBlock";
import { Toast } from "../../../../components/Toast";
import { MarkdownHtml, MathHtml, MathText } from "../../../../components/MathContent";

type Block = {
  id: number;
  sort_order: number;
  type: "teks" | "gambar" | "video" | "berkas" | "sub_bab" | "interaktif";
  content: Record<string, unknown>;
  attachment_key: string | null;
};

type ModuleResponse = {
  ok: true;
  data: {
    module: { id: number; title: string; subject: string; description: string | null; cover_key: string | null };
    blocks: Block[];
    worksheets: { id: number; title: string; instructions: string | null }[];
    material_completed: boolean;
    reading: { word_count: number; min_seconds: number };
  };
};

type MeResponse = {
  ok: true;
  user: { id?: number; username: string; role: "guru" | "murid" };
};

export default function ModulePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [data, setData] = useState<ModuleResponse["data"] | null>(null);
  const [message, setMessage] = useState("");
  const [studentId, setStudentId] = useState<number | null>(null);
  // Panel perayaan XP materi tuntas (Kilau Murid 2): dibuka oleh
  // panggilan balik onCompleted ReadingProgress, tepat sekali per
  // ketuntasan baru. Angka perolehan dari konstanta bersama
  // (respons POST /activity tidak membawa angka perolehan).
  const [celebrationOpen, setCelebrationOpen] = useState(false);
  const tocEntries = useMemo(() => (data ? planTableOfContents(data.blocks) : []), [data]);

  useEffect(() => {
    void apiRequest<ModuleResponse>(`/murid/modules/${params.id}`)
      .then((response) => setData(response.data))
      .catch((error: unknown) => {
        if (error instanceof Error && error.message === "Belum masuk.") {
          router.replace("/login");
          return;
        }
        setMessage(error instanceof Error ? error.message : "Materi belum dapat dimuat.");
      });
  }, [params.id, router]);

  // Id murid untuk kunci persistensi waktu membaca (perangkat dipakai
  // bergantian). Gagal memuatnya tidak mengganggu membaca: pelacakan
  // waktu aktif tetap berjalan, hanya tanpa simpanan antar-kunjungan.
  useEffect(() => {
    void apiRequest<MeResponse>("/auth/me")
      .then((response) => {
        if (typeof response.user?.id === "number") setStudentId(response.user.id);
      })
      .catch(() => {});
  }, []);

  if (message) return <main className="murid-page-container murid-dark-mobile" style={styles.container}><MuridThemeGuard /><Toast message={message} onDismiss={() => setMessage("")} /><Link href="/murid">← Kembali ke ruang murid</Link><MuridBottomNav active="materi" /></main>;
  if (!data) return <main className="murid-page-container murid-dark-mobile" style={styles.container}><MuridThemeGuard /><p>Memuat materi...</p><MuridBottomNav active="materi" /></main>;

  return (
    <main className="murid-page-container murid-dark-mobile" style={styles.container}>
      <MuridThemeGuard />
      <Link href="/murid" style={styles.back}>← Ruang murid</Link>
      <p style={styles.subject}>{data.module.subject}</p>
      <h1 style={styles.title}>{data.module.title}</h1>
      {data.module.description ? <p style={styles.description}><MathText text={data.module.description} /></p> : null}
      {data.module.cover_key ? <ModuleCover moduleId={data.module.id} coverKey={data.module.cover_key} /> : null}
      {tocEntries.length >= 2 ? <ModuleToc entries={tocEntries} /> : null}
      <article style={styles.content}>
        {data.blocks.map((block) => <ModuleBlock key={block.id} block={block} moduleId={data.module.id} />)}
      </article>
      {data.worksheets.length > 0 ? (
        <section style={styles.worksheetSection}>
          <h2 style={styles.subheading}>LKPD</h2>
          {data.worksheets.map((worksheet) => (
            <Link key={worksheet.id} href={`/murid/worksheets/${worksheet.id}`} style={styles.worksheetLink}>
              <strong>{worksheet.title}</strong>
              <span>{worksheet.instructions ?? "Buka dan kerjakan LKPD ini."}</span>
              <span style={styles.fileLink}>Kerjakan LKPD →</span>
            </Link>
          ))}
        </section>
      ) : null}
      <ReadingProgress
        moduleId={data.module.id}
        alreadyCompleted={data.material_completed}
        minSeconds={data.reading?.min_seconds ?? null}
        studentId={studentId}
        onCompleted={() => setCelebrationOpen(true)}
      />
      {celebrationOpen ? (
        <XpCelebration
          points={xpPointsFor("materi_tuntas") ?? 10}
          headline="Materi selesai dibaca sampai tuntas."
          onClose={() => setCelebrationOpen(false)}
        />
      ) : null}
      <MuridBottomNav active="materi" />
    </main>
  );
}

function ModuleBlock({ block, moduleId }: { block: Block; moduleId: number }) {
  if (block.type === "sub_bab") {
    return <h2 id={tocAnchorForBlock(block.id)} style={styles.subheading}>{String(block.content.title ?? "Sub-bab")}</h2>;
  }
  if (block.type === "teks") {
    if (block.content.format === "markdown" || typeof block.content.markdown === "string") {
      return <MarkdownHtml markdown={String(block.content.markdown ?? "")} className="math-rich-content" moduleId={moduleId} headingIdPrefix={tocHeadingPrefix(block.id)} />;
    }
    return <MathHtml html={String(block.content.html ?? "")} className="math-rich-content" moduleId={moduleId} headingIdPrefix={tocHeadingPrefix(block.id)} />;
  }
  if (block.type === "video") {
    return <VideoBlock block={block} />;
  }
  if (block.type === "interaktif") {
    return <InteractiveBlock block={block} moduleId={moduleId} />;
  }
  if (block.type === "gambar" || block.type === "berkas") {
    return <AttachmentBlock block={block} moduleId={moduleId} />;
  }
  return null;
}

// Daftar isi materi: panel lengket yang bisa dilipat di atas artikel.
// Klik entri menggulir halus ke jangkarnya lalu panel menutup lagi,
// supaya layar HP kembali lega untuk membaca.
function ModuleToc({ entries }: { entries: TocEntry[] }) {
  const [open, setOpen] = useState(false);

  function jumpTo(anchor: string) {
    setOpen(false);
    document.getElementById(anchor)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <nav className="module-toc" aria-label="Daftar isi materi">
      <button type="button" className="module-toc-toggle" onClick={() => setOpen((current) => !current)} aria-expanded={open}>
        <span aria-hidden="true">☰</span> Daftar isi <span className="module-toc-count">{entries.length} bagian</span>
        <span aria-hidden="true">{open ? "▾" : "▸"}</span>
      </button>
      {open ? (
        <ol className="module-toc-list">
          {entries.map((entry) => (
            <li key={entry.anchor} className={entry.depth === 2 ? "module-toc-item is-depth-2" : "module-toc-item"}>
              <button type="button" onClick={() => jumpTo(entry.anchor)}>{entry.label}</button>
            </li>
          ))}
        </ol>
      ) : null}
    </nav>
  );
}

// Sampul modul sebagai banner di bawah judul: URL diterbitkan segar lewat
// /uploads/download dari kuncinya, sama seperti lampiran blok.
function ModuleCover({ moduleId, coverKey }: { moduleId: number; coverKey: string }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void apiRequest<{ ok: true; data: { download_url: string } }>(
      `/uploads/download?moduleId=${moduleId}&key=${encodeURIComponent(coverKey)}`,
    )
      .then((response) => {
        if (!cancelled) setUrl(response.data.download_url);
      })
      .catch(() => {
        // Sampul gagal dimuat: materi tetap tampil tanpa banner.
      });
    return () => {
      cancelled = true;
    };
  }, [moduleId, coverKey]);

  if (!url) return null;
  return (
    <figure style={styles.coverFigure}>
      <img src={url} alt="Sampul materi" style={styles.coverImage} />
    </figure>
  );
}

function youtubeEmbedId(url: string): string | null {
  const match = url.match(/(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return match ? match[1]! : null;
}

function VideoBlock({ block }: { block: Block }) {
  const url = typeof block.content.youtubeUrl === "string" ? block.content.youtubeUrl
    : typeof block.content.url === "string" ? block.content.url : "";
  const caption = typeof block.content.caption === "string" ? block.content.caption : "";
  const videoId = url ? youtubeEmbedId(url) : null;
  if (videoId) {
    return (
      <figure style={styles.figure}>
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${videoId}`}
          title={caption || "Video pembelajaran"}
          style={styles.video}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
        {caption ? <figcaption>{caption}</figcaption> : null}
      </figure>
    );
  }
  if (url) {
    return (
      <p style={styles.notice}>
        <a href={url} target="_blank" rel="noreferrer" style={styles.fileLink}>Buka video di YouTube</a>
        {caption ? <> · {caption}</> : null}
      </p>
    );
  }
  return <p style={styles.notice}>Video tersedia melalui tautan pembelajaran.</p>;
}

function AttachmentBlock({ block, moduleId }: { block: Block; moduleId: number }) {
  const contentKey = typeof block.content.attachmentKey === "string" ? block.content.attachmentKey : null;
  const key = block.attachment_key ?? contentKey;
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!key) return;
    void apiRequest<{ ok: true; data: { download_url: string } }>(
      `/uploads/download?moduleId=${moduleId}&key=${encodeURIComponent(key)}`,
    )
      .then((response) => setUrl(response.data.download_url))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Lampiran belum dapat dibuka."));
  }, [key, moduleId]);

  if (error) return <p style={styles.notice}>{error}</p>;
  if (!url) return <p style={styles.notice}>Memuat lampiran...</p>;
  if (block.type === "gambar") {
    return (
      <figure style={styles.figure}>
        <img src={url} alt={String(block.content.caption ?? "Lampiran materi")} style={styles.image} />
        {block.content.caption ? <figcaption>{String(block.content.caption)}</figcaption> : null}
      </figure>
    );
  }
  return <a href={url} target="_blank" rel="noreferrer" style={styles.fileLink}>Buka {String(block.content.label ?? "lampiran")} →</a>;
}

const styles = {
  // Padding bawah longgar agar isi terakhir bisa digulir bebas dari
  // lencana indikator kemajuan membaca yang melayang di pojok kanan bawah.
  // overflowX "clip": satu elemen isi yang kebetulan lebih lebar dari
  // layar (rumus/tabel panjang) tidak boleh melebarkan seluruh halaman
  // di HP — elemen semacam itu digeser di dalam stripnya sendiri.
  container: { maxWidth: 720, margin: "0 auto", padding: "32px 20px 128px", overflowX: "clip" as const },
  back: { color: "#175cd3", textDecoration: "none" },
  subject: { color: "#175cd3", fontWeight: 700, margin: "32px 0 8px" },
  title: { fontSize: 34, margin: 0 },
  description: { color: "#667085", lineHeight: 1.6 },
  content: { marginTop: 32, display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12, lineHeight: 1.7 },
  subheading: { fontSize: 24, margin: "24px 0 0", borderTop: "1px solid #eaecf0", paddingTop: 20 },
  textBlock: { color: "#344054" },
  notice: { color: "#667085", background: "#f8f9fc", padding: 12, borderRadius: 8 },
  figure: { margin: 0, display: "grid", gap: 8, minWidth: 0 },
  coverFigure: { margin: "20px 0 0", display: "grid", gap: 8, minWidth: 0 },
  coverImage: { width: "100%", maxHeight: 260, objectFit: "cover" as const, borderRadius: 10, display: "block" },
  video: { width: "100%", aspectRatio: "16 / 9", border: 0, borderRadius: 10 },
  image: { maxWidth: "100%", borderRadius: 10 },
  fileLink: { color: "#175cd3", fontWeight: 700 },
  worksheetSection: { marginTop: 32, display: "grid", gap: 12 },
  worksheetLink: { display: "grid", gap: 6, border: "1px solid #d0d5dd", borderRadius: 10, padding: 16, textDecoration: "none", color: "inherit" },
  error: { color: "#b42318", background: "#fef3f2", padding: 12, borderRadius: 8 },
};
