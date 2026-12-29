import { z } from "zod";

// Semua rahasia hanya hidup di variabel lingkungan (blueprint Bagian 08).
const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  RUAS_AUTH_MODE: z.enum(["shared-db", "internal-endpoint"]).default("internal-endpoint"),
  RUAS_DATABASE_URL: z.string().optional(),
  RUAS_AUTH_ENDPOINT: z.string().optional(),
  // Endpoint internal RUAS untuk cek status selesai kuis (server-ke-server).
  // Keduanya opsional: bila salah satu kosong, cek status tidak dilakukan.
  RUAS_STATUS_ENDPOINT: z.string().optional(),
  RUAS_INTERNAL_SECRET: z.string().optional(),
  // Penyetuju Perpustakaan Bersama: username SIMAK pemilik platform yang
  // menyetujui pengajuan berbagi guru lain. Opsional — bila kosong, mode
  // persetujuan NONAKTIF dan berbagi berjalan tayang-langsung seperti
  // sebelumnya. String kosong diperlakukan sama seperti tidak diatur.
  SIMAK_LIBRARY_APPROVER: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().optional(),
  ),
  SESSION_SECRET: z.string().min(16),
  RUSTFS_ENDPOINT: z.string().url(),
  RUSTFS_PUBLIC_ENDPOINT: z.preprocess(
    (value) => value === "" ? undefined : value,
    z.string().url().optional(),
  ),
  RUSTFS_BUCKET: z.string().default("simak"),
  RUSTFS_ACCESS_KEY: z.string().min(1),
  RUSTFS_SECRET_KEY: z.string().min(1),
  CORS_ORIGIN: z.string().url().default("http://localhost:3000"),
  // Web Push bersifat opt-in. Ketiga variabel VAPID harus terisi agar
  // notifikasi aktif; string kosong diperlakukan sama seperti tidak diatur.
  // Private key hanya hidup di API dan tidak pernah dikirim ke browser.
  VAPID_PUBLIC_KEY: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().trim().min(1).optional(),
  ),
  VAPID_PRIVATE_KEY: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().trim().min(1).optional(),
  ),
  VAPID_SUBJECT: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().trim().min(1).optional(),
  ),
  API_PORT: z.coerce.number().default(3001),
});

export const env = envSchema.parse(process.env);
