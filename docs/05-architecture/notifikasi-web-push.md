# Notifikasi Web Push SIMAK

Status: MVP, disetujui pemilik 29 Desember 2026.

## Tujuan

SIMAK mengirim pemberitahuan ke perangkat guru dan murid walaupun tab SIMAK
sedang ditutup, tanpa aplikasi native dan tanpa layanan push berbayar. Kanal
yang dipakai adalah standar Web Push: Notifications API, Push API, service
worker, dan VAPID.

MVP ini sengaja dibatasi pada pemberitahuan yang langsung membantu alur
penugasan:

1. aktivasi notifikasi per perangkat dan notifikasi uji;
2. penugasan baru yang sudah dibuka untuk murid sasaran;
3. pengingat tenggat H-24 jam dan H-3 jam untuk murid yang belum
   mengumpulkan;
4. ringkasan tenggat yang sama untuk guru pemilik penugasan, hanya bila masih
   ada murid yang belum mengumpulkan.

Nilai, nama murid lain, jawaban, dan data pribadi tidak dimasukkan ke isi
notifikasi. Isi maksimumnya judul penugasan, tenggat, dan jumlah belum
mengumpulkan untuk guru.

## Pengalaman pengguna

Tombol **Notifikasi** tampil di kepala ruang guru dan ruang murid. Modalnya
meniru pola dua langkah yang dikenal pengguna dari layanan ASN:

1. **Izinkan Notifikasi Browser** — izin diminta hanya sesudah pengguna
   menekan tombol aktivasi.
2. **Daftarkan Perangkat Ini** — subscription browser dikirim ke API SIMAK dan
   diikat ke akun yang sedang masuk.

Sesudah aktif, pengguna dapat mengirim notifikasi uji atau menonaktifkan
perangkat itu. Menekan **Keluar** juga mencabut subscription perangkat sebelum
sesi diakhiri. Ini penting untuk komputer dan HP bersama: notifikasi akun
sebelumnya tidak boleh diteruskan ke pemakai berikutnya.

Bila pengguna menolak izin, SIMAK tidak meminta izin berulang-ulang. Modal
menjelaskan bahwa izin harus diubah dari pengaturan situs/perangkat.

### iPhone dan iPad

SIMAK sudah mempunyai manifest `display: standalone`, ikon, dan service
worker. Pada iOS/iPadOS 16.4 ke atas, murid tetap harus:

1. membuka SIMAK di Safari;
2. memilih **Bagikan → Tambahkan ke Layar Utama**;
3. membuka ikon SIMAK dari Layar Utama;
4. masuk, lalu menekan **Notifikasi → Aktifkan notifikasi**.

Tab Safari biasa tidak dapat meminta izin Web Push. Modal SIMAK menampilkan
petunjuk ini bila perangkat Apple belum berjalan sebagai web app.

## Arsitektur

```text
Browser/PWA
  Notification.requestPermission()
  PushManager.subscribe(VAPID public key)
            │ subscription (endpoint + p256dh + auth)
            ▼
API SIMAK (Hono/Bun) ── MariaDB
  push_subscriptions       perangkat per akun
  push_notification_events dedupe, jadwal, status kirim
            │ payload terenkripsi + JWT VAPID
            ▼
Push service browser (Google/Mozilla/Apple)
            │ event push
            ▼
Service worker SIMAK ── showNotification() ── klik membuka halaman tujuan
```

Tidak ada Firebase, OneSignal, atau akun Apple Developer. Endpoint
subscription diperlakukan sebagai rahasia perangkat: tidak ditampilkan di UI,
tidak ditulis ke log, dan hanya dapat dihapus oleh akun pemiliknya.

## Data

### `push_subscriptions`

Satu baris adalah satu subscription browser/perangkat.

- `user_id`: pemilik subscription;
- `endpoint`: URL capability dari push service;
- `endpoint_hash`: SHA-256 endpoint, unik, untuk upsert dan pencarian tanpa
  membandingkan teks panjang;
- `p256dh`, `auth`: kunci enkripsi payload dari browser;
- `user_agent`, `platform`: petunjuk perangkat untuk diagnosis;
- `last_seen_at`, `disabled_at`, `created_at`, `updated_at`.

Subscription yang sama dapat berpindah pemilik bila perangkat bersama dipakai
akun lain dan akun itu mengaktifkan notifikasi. Upsert berdasarkan
`endpoint_hash` selalu mengikatnya ke akun yang sedang masuk.

### `push_notification_events`

Satu baris adalah satu kejadian untuk satu penerima.

- `user_id`, `assignment_id`;
- `event_key`: kunci dedupe, unik bersama `user_id`;
- `event_type`: `assignment_opened`, `deadline_24h`, `deadline_3h`,
  `teacher_deadline_24h`, atau `teacher_deadline_3h`;
- `title`, `body`, `url`, `tag`: payload aman yang siap kirim;
- `status`: `pending`, `sent`, `failed`, atau `skipped`;
- `attempts`, `last_error`, `scheduled_for`, `sent_at`.

Kunci kejadian penugasan dibuka memuat id penugasan serta waktu buka dan
tenggat. Menerbitkan ulang dengan jadwal yang sama tidak mengirim duplikat;
mengubah jadwal membuat siklus pemberitahuan baru. Pengingat memakai kunci
per penugasan dan jendela tenggat.

## API

Semua endpoint berada di balik sesi SIMAK dan dapat dipakai guru maupun murid.

| Endpoint | Fungsi |
| --- | --- |
| `GET /api/v1/notifications/status` | fitur aktif/tidak dan VAPID public key |
| `POST /api/v1/notifications/subscriptions` | daftarkan/ikat subscription perangkat ke akun |
| `DELETE /api/v1/notifications/subscriptions` | hapus subscription milik akun berdasarkan endpoint |
| `POST /api/v1/notifications/test` | kirim notifikasi uji ke perangkat akun, dibatasi satu kali per menit |

VAPID private key tidak pernah dikirim ke browser.

## Pemicu dan penjadwal

Transisi penugasan menjadi `terbit` memanggil penyiapan notifikasi secara
asinkron. Kegagalan push tidak menggagalkan penerbitan penugasan.

API juga menjalankan pemeriksaan berkala setiap lima menit:

- menyiapkan kejadian **penugasan dibuka** untuk penugasan terbit yang waktu
  bukanya sudah tiba dan tenggatnya belum lewat; pencarian dibatasi penugasan
  yang dibuka dalam tujuh hari terakhir agar murid yang baru bergabung tetap
  menerima pemberitahuan tanpa membanjiri penugasan lama;
- menyiapkan pengingat H-24 jam dan H-3 jam;
- mengirim kejadian `pending` yang jadwalnya sudah tiba;
- mencoba ulang kejadian gagal terbatas, lalu berhenti agar tidak menjadi
  spam.

Sasaran murid mengikuti aturan penugasan yang sudah ada: anggota kelas tujuan
yang tidak diarsipkan, atau murid sasaran langsung untuk `target_type =
"siswa"`. Murid dianggap sudah mengumpulkan bila attempt LKPD individu atau
kelompoknya berstatus `terkumpul`/`dinilai`. Untuk penugasan tanpa LKPD,
exit ticket menjadi penanda selesai.

Bila API mati melewati jendela H-24 jam dan baru hidup di dalam jendela H-3
jam, hanya pengingat H-3 jam yang dikirim. Pengingat tidak dikirim sesudah
tenggat lewat.

## Pengiriman dan kegagalan

- Payload memakai TTL dan urgensi sesuai jenis kejadian.
- Subscription yang dijawab push service dengan 404/410 dihapus.
- Kegagalan jaringan atau 5xx dicatat pada event dan dicoba ulang terbatas.
- Satu event dianggap terkirim bila minimal satu perangkat penerima berhasil
  menerima kiriman ke push service. Itu bukan jaminan notifikasi terlihat:
  perangkat dapat mati, kehabisan data, atau menahan notifikasi lewat mode
  fokus/penghemat baterai.
- Service worker selalu menampilkan notifikasi untuk setiap push yang masuk
  dan hanya membuka URL internal SIMAK saat notifikasi diklik.

## Konfigurasi

Fitur bersifat opt-in lewat environment API:

```env
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VAPID_SUBJECT=mailto:admin@smkpasirian-lmj.sch.id
```

Ketiganya harus terisi agar fitur aktif. Bila kosong, tombol tetap dapat
menjelaskan bahwa notifikasi belum diaktifkan pengelola, API tidak mengirim
push, dan fungsi SIMAK lain berjalan seperti biasa.

Buat pasangan kunci satu kali di komputer pemilik:

```bash
npm install
npm run vapid:generate -w @simak/api
```

Perintah itu hanya mencetak kunci ke terminal pemilik. Salin hasilnya ke
environment Arcane/`.env`, jangan commit, dan jangan kirim private key lewat
chat. Mengganti pasangan VAPID sesudah murid berlangganan memaksa subscription
lama dibuat ulang, jadi pasangan produksi harus dipertahankan.

Variabel tersebut hanya masuk ke service API SIMAK. Private key tidak perlu
dan tidak boleh disalin ke RUAS atau service web.

## Urutan rilis

1. Cadangkan database SIMAK.
2. Pasang patch, commit, dan push.
3. Buat tag versi baru dan tunggu image selesai dibangun.
4. Isi tiga variabel VAPID pada environment Arcane dan pastikan blok
   `environment` service `api` pada `compose.yaml` server meneruskan
   ketiganya.
5. Perbarui `SIMAK_IMAGE_TAG`, lalu **Pull** image baru.
6. Jalankan service `migrate` profil `ops` satu kali untuk membuat dua tabel
   notifikasi, verifikasi tabelnya, lalu **Redeploy**.
7. Masuk sebagai guru, aktifkan notifikasi, kirim notifikasi uji.
8. Terbitkan penugasan uji ke kelas kecil/sasaran terbatas dan periksa
   notifikasi murid serta klik tujuannya.
9. Periksa satu perangkat Android dan, bila tersedia, iPhone yang sudah
   menambahkan SIMAK ke Layar Utama.

## Pengembangan berikutnya

Belum termasuk MVP:

- notifikasi nilai/feedback tersedia;
- ringkasan pengumpulan masuk untuk guru;
- pengumuman broadcast oleh admin/guru;
- preferensi jenis notifikasi per pengguna;
- lencana angka pada ikon PWA;
- laporan keterkiriman per perangkat di panel guru.
