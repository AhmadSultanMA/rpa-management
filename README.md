# RPA Management Platform

Aplikasi web terpusat (*Single Source of Truth*) untuk memantau **Portofolio Proyek RPA, Beban Kerja & Jadwal PIC, Penjadwalan Operasional Bot (24-Jam), serta Tata Kelola Infrastruktur & Lisensi**, sekaligus mendukung **sinkronisasi dua arah (*round-trip* `.xlsx`)** dengan workbook Excel manajemen proyek.

---

## Daftar Isi
1. [Stack Teknologi](#1-stack-teknologi)
2. [Arsitektur, Peta Kode & Peran Skill](#2-arsitektur-peta-kode--peran-skill)
3. [Cara Menjalankan Project (Step-by-Step)](#3-cara-menjalankan-project-step-by-step)
4. [Panduan Modul & Fitur Utama](#4-panduan-modul--fitur-utama)
5. [Panduan Monitoring & Troubleshooting](#5-panduan-monitoring--troubleshooting)
6. [Panduan Migrasi SQLite ke PostgreSQL (Production)](#6-panduan-migrasi-sqlite-ke-postgresql-production)

---

## 1. Stack Teknologi

| Lapisan | Teknologi |
|---|---|
| **Framework & Bahasa** | Next.js 16.5 (App Router, Turbopack, Cache Components) + TypeScript 5 |
| **UI, Tabel & Interaksi** | Tailwind CSS v4 + shadcn/ui (`@base-ui/react`) + Lucide Icons + TanStack Table v9 + `@dnd-kit/core` + `next-themes` |
| **Visualisasi Data** | Recharts 3 + Custom CSS-Grid Gantt (3-Level Zoom) + 24-Hour Server Matrix |
| **Database & ORM** | Prisma ORM 6.19 + SQLite (siap migrasi ke PostgreSQL) |
| **Excel Ingestion & Export** | SheetJS (`xlsx` 0.20.3) |
| **Validasi & Pengujian** | Zod 4 + Vitest 5 |

---

## 2. Arsitektur, Peta Kode & Peran Skill

### 2.1 Struktur Direktori Utama

```text
rpa_management/
├── .agents/skills/                 # 6 spesifikasi domain & tata kelola platform
├── config/mappings/
│   ├── pic-aliases.json            # Kamus kanonik resolusi nama PIC lintas sheet
│   └── project-aliases.json        # Kamus resolusi variasi judul proyek lintas sheet
├── excel/                          # Lokasi workbook sumber lokal (di-ignore oleh Git!)
├── prisma/
│   ├── schema.prisma               # Skema relasional (13 model + enum ketat)
│   ├── migrations/                 # Riwayat migrasi SQL
│   └── seed.ts                     # Skrip seeding idempoten dari excel/rpa-management.xlsx
├── scripts/
│   └── import-excel.ts             # CLI importer (mendukung --dry-run)
├── src/
│   ├── app/
│   │   ├── (app)/                  # Layout utama (Sidebar, Local Admin Header, Cross-Filter)
│   │   │   ├── page.tsx            # /               — Executive Dashboard
│   │   │   ├── projects/page.tsx   # /projects       — Daftar Proyek Ringkas (Nama & Status)
│   │   │   ├── projects/[id]/      # /projects/[id]  — Detail Proyek (PIC Workspace, PIC Timeline, Overview & Multi-Reference)
│   │   │   ├── infrastructure/     # /infrastructure — Server Nodes, Register/Edit Bot 24h FIFO, Licenses & SFTP
│   │   │   ├── sync/page.tsx       # /sync           — Excel Import/Export, Conflicts, Audit
│   │   │   └── settings/page.tsx   # /settings       — PIC Directory, Phase Weights, RAM Tiers, Aliases
│   │   ├── api/export/[report]/    # GET /api/export/{workbook|weekly-digest|compliance}
│   │   └── reports/print/[report]/ # Halaman laporan A4 siap cetak / Save as PDF
│   ├── components/                 # Komponen UI per modul (projects, tasks, timeline, robots, dsb.)
│   ├── lib/
│   │   ├── prisma.ts               # Singleton PrismaClient
│   │   ├── tokens.ts               # Token warna semantik lintas modul
│   │   ├── filters.ts              # Parser & serializer Global Cross-Filtering URL
│   │   └── format.ts               # Formatter tanggal ISO & jam WIB
│   └── server/
│       ├── domain/                 # Fungsi bisnis MURNI (tanpa ketergantungan Prisma, mudah diuji)
│       │   ├── capacity-guard/     # Deteksi bentrok +5m, lisensi H-30/H-7, tier RAM, isolasi env
│       │   └── sync-reconciler/    # Roll-up task→fase→proyek, normalisasi bobot, beban harian PIC
│       ├── excel/                  # Pipeline pembacaan, normalisasi, parser 6 sheet & importer
│       │   ├── normalize/          # Pembersih teks U+200B, tanggal campuran, durasi, jadwal
│       │   ├── parsers/            # ip-rpa, sftp-list, manage-rpa, todo-list, ongoing-timeline, manage-robot
│       │   ├── resolve/            # PicResolver & ProjectResolver (exact → alias → INP-code → fuzzy)
│       │   ├── importer.ts         # Importer transaksional sumber Excel
│       │   └── roundtrip-importer.ts # Importer snapshot berbasis System_Record_ID
│       ├── export/                 # Generator .xlsx 6 sheet, Weekly Digest & Compliance Report
│       ├── services/               # Query terpusat, audit diff logger & reconciler runner
│       └── actions/                # Server Actions tervalidasi Zod untuk seluruh mutasi UI
└── tests/                          # Suite pengujian otomatis Vitest (unit + integrasi SQLite)
```

### 2.2 Alur Data & Sinkronisasi Dua Arah

```text
[Excel Source / Round-Trip .xlsx]
        │  (SheetJS + Unmerge + Alias Resolver + Conflict Guard)
        ▼
┌───────────────────────────────────────────────────────────────────┐
│ SQLite / PostgreSQL (Prisma ORM)                                  │
│  Pic ──< ToDoTask >── Project ──< ProjectTimeline (5 SDLC Phases) │
│                         │                                         │
│                         └──< Robot ──> ServerNode ──< License     │
│  ImportBatch ──< SyncAuditLog / ConflictReview                    │
└───────────────────────────────────────────────────────────────────┘
        │                                       ▲
        │ (Server Components + Streaming)       │ (Zod Server Actions + Audit + Reconciler)
        ▼                                       │
[UI: Grid / Kanban / 3-Zoom Gantt (@dnd-kit) / 24h Matrix / Print PDF / .xlsx Export]
```

### 2.3 Pemetaan Peran 6 Skill Lokal (`.agents/skills/`)

| Skill | Implementasi di Codebase |
|---|---|
| `rpa-excel-extract` | `src/server/excel/parsers/*` — ekstraksi 5 sheet inti + `SFTP List` (tanpa kredensial), *fallback* bar `Ongoing Timeline` → `ToDoTask`. |
| `excel-to-relational-db` | `prisma/schema.prisma` & `src/server/excel/importer.ts` — urutan integritas referensial (`pics → servers → licenses → projects → timelines → tasks → robots`) & `SyncAuditLog`. |
| `rpa-data-sync-reconciler` | `src/server/domain/sync-reconciler/*` & `reconciler-service.ts` — *roll-up* dua arah `ToDoTask ↔ Ongoing Timeline`, normalisasi bobot fase saat `TMP` tidak berlaku, `scheduleWarning`, dan proteksi `manualWebOverride` → `ConflictReview`. |
| `rpa-bot-capacity-guard` | `src/server/domain/capacity-guard/` (`robot-timeline.ts`, `capacity.ts`, `license.ts`) & `day-matrix.tsx` — mesin tunggal timeline FIFO 24 jam (`1 Server → 1 Bot → Banyak Jobs`), urutan `start → prioritas proyek`, status `PLANNED` abu-abu, `FORCED_COLLISION` merah, peta slot kosong 1.440 menit, dan isolasi *environment* `LIVE → PRODUCTION`. |
| `rpa-web-ui-ux` | `src/lib/tokens.ts` & `src/components/*` — warna semantik konsisten, *Global Cross-Filtering Bar*, *Slide-Over Drawer* 4 tab, *Spreadsheet Grid* navigasi keyboard, dan Dark/Light mode. |
| `rpa-reporting-export` | `src/server/export/*`, `/api/export/[report]`, `/reports/print/[report]` — ekspor `.xlsx` 6 sheet + kolom tersembunyi `System_Record_ID`, *Weekly Digest*, dan *Compliance Report*. |

---

## 3. Cara Menjalankan Project (Step-by-Step)

### 3.1 Prasyarat
- **Node.js** `>= 22.x` dan **npm** `>= 10.x`
- File workbook sumber diletakkan di `excel/rpa-management.xlsx` *(folder `excel/*.xlsx` otomatis diabaikan oleh `.gitignore` demi keamanan kredensial)*.

### 3.2 Instalasi & Konfigurasi Awal

```powershell
# 1. Pasang seluruh dependensi
npm install

# 2. Salin konfigurasi environment (.env)
Copy-Item .env.example .env
```

Pastikan isi `.env` untuk mode lokal SQLite adalah:
```env
DATABASE_URL="file:./dev.db"
```

### 3.3 Migrasi Database & Seeding Data Excel

```powershell
# 3. Terapkan skema database SQLite & generate Prisma Client
npx prisma migrate dev

# 4. (Opsional) Uji simulasi impor tanpa mengubah database (Dry-Run)
npx tsx scripts/import-excel.ts excel/rpa-management.xlsx --dry-run

# 5. Jalankan seeding / impor aktual ke prisma/dev.db
npm run db:seed
```

> **Catatan Idempotensi:** Menjalankan `npm run db:seed` atau `npx tsx scripts/import-excel.ts` berkali-kali pada berkas yang sama dijamin menghasilkan **0 duplikat (`0 created, 0 updated`)**.

### 3.4 Menjalankan Aplikasi

```powershell
# Mode pengembangan (Hot Reload di http://localhost:3000)
npm run dev

# Mode produksi (Build optimal + jalankan server produksi)
npm run build
npm run start
```

---

## 4. Panduan Modul & Fitur Utama

- **Audit Trail Admin Lokal (`withAudit`):** Seluruh operasi Create, Update, dan Delete pada Web UI divalidasi dengan Zod dan otomatis dicatat ke `SyncAuditLog` atas nama aktor admin lokal (`local-admin` / `Local Admin`).
- **1 Project — 1 PIC — Banyak Task (`/projects` → `/projects/[id]`):** Daftar `/projects` menampilkan ringkasan proyek dan status; klik proyek membuka halaman detail `/projects/[id]` dengan tab **PIC Workspace** (tanpa *progress slider*) dan **PIC Timeline** yang tersinkronisasi otomatis saat task dibuat atau diubah.
- **Mesin Tunggal Timeline Robot FIFO & Slot Kosong 24 Jam (`/robots` & `/infrastructure`):** Seluruh penjadwalan memakai urutan `start → prioritas proyek` dengan pergeseran FIFO (`PLANNED` abu-abu, merah hanya untuk `Forced Collision`), mendukung tampilan **Per Jam** maupun **Per Menit (1.440m)** serta pemetaan slot kosong (*Idle / Free Time*) pada struktur `1 Server → 1 Bot → Banyak Jobs`.
- **Global Cross-Filtering Bar:** Saring portofolio berdasarkan kata kunci, proyek, PIC, *environment*, status *lifecycle*, atau unit kerja; filter otomatis dipertahankan di URL saat berpindah halaman.
- **Navigasi Keyboard di `/tasks` (Spreadsheet Grid):** Gunakan `Alt + ↑` / `Alt + ↓` di dalam sel untuk berpindah cepat antar-baris pada kolom yang sama, dan tekan `Enter` untuk menyimpan perubahan sel.
- **Interaksi Gantt di `/timeline`:**
  - Geser badan bar untuk memajukan/memundurkan jadwal task; tarik tepi kiri/kanan bar untuk mengubah durasi (*two-way sync* langsung ke `/tasks`).
  - Gunakan tombol zoom **Harian / Mingguan / Bulanan** untuk memeriksa detail beban harian PIC pada *heatmap*.
- **Round-Trip Export & Re-Import di `/sync`:**
  - Klik **Download .xlsx Snapshot** untuk mengunduh 6 sheet lengkap dengan kolom tersembunyi `System_Record_ID`.
  - Setelah diedit di Excel, unggah kembali lewat `/sync`: gunakan **Preview Diff (Dry-Run)** untuk meninjau perubahan sebelum menekan **Commit Sync to Database**.

---

## 5. Panduan Monitoring & Troubleshooting

### 5.1 Memantau Kesehatan Data & Audit lewat UI (`/sync`)
1. **Tab Conflict Review:** Muncul apabila sebuah proyek/task sudah diubah manual di web (`manualWebOverride = true`), lalu diunggah ulang file Excel dengan nilai berbeda. Pilih **Keep Web** untuk mempertahankan versi web atau **Accept Excel** untuk menerapkan nilai Excel.
2. **Tab Sync Audit Log:** Menampilkan jejak perubahan tingkat *field* (`{ field: [sebelum, sesudah] }`), sumber perubahan (`WEB` vs `EXCEL_IMPORT`), dan nama PIC pelaksana.
3. **Tab Import Batches:** Memeriksa riwayat SHA-256 berkas Excel yang pernah diimpor beserta ringkasan statistik *created / updated / unchanged / conflicts*.

### 5.2 Menjalankan Suite Pemeriksaan Kualitas Kode

```powershell
# 1. Jalankan seluruh unit & integration test (termasuk uji round-trip .xlsx)
npm run test

# 2. Generate route types Next.js 16 & periksa tipe TypeScript ketat
npx next typegen
npx tsc --noEmit

# 3. Periksa aturan linter ESLint
npm run lint

# 4. Buka antarmuka visual tabel SQLite secara langsung
npx prisma studio
```

### 5.3 Troubleshooting Umum

| Gejala / Masalah | Penyebab | Solusi |
|---|---|---|
| **Peringatan bentrok jadwal robot di `/robots` (7 Live / 11 What-If)** | Dua job aktif pada IP server yang sama memiliki irisan jam jalan (`Start..Start+Durasi+5m`), contoh pada `10.0.1.240` dan `10.0.1.241`. | Buka `/robots`, lihat **24-Hour WIB Execution Matrix** (sel merah), lalu geser jam mulai salah satu job atau pindahkan ke mesin Unattended yang masih longgar. |
| **Proyek berlabel `Unregistered` di `/projects`** | Task di `To Do List RPA` atau bar di `Ongoing Timeline` belum memiliki entri induk di sheet `Manage RPA`. | Klik judul proyek di `/projects` untuk membuka *Drawer*, lengkapi metadata unit/PIC, lalu klik **Confirm in Master RPA** (atau tambahkan padanan namanya di `/settings` → *Project Alias Dictionary*). |
| **Lisensi UiPath berstatus `Unknown (Set Date)`** | Sheet `IP RPA` sumber tidak mencantumkan tanggal kedaluwarsa lisensi UiPath. | Buka `/infrastructure` → tab **Licenses**, lalu isi kolom **Expiry Date (Editable)** secara langsung. Tanggal ini tidak akan terhapus saat re-import Excel. |
| **Error TypeScript `Cannot find name 'LayoutProps'` setelah clean clone** | File tipe rute `.next/types` belum di-generate oleh Next.js 16. | Jalankan `npx next typegen` sebelum `npx tsc --noEmit`. |
| **Ingin mereset database lokal SQLite kembali bersih dari Excel awal** | Data uji coba lokal ingin dikembalikan ke kondisi awal workbook. | Hentikan `npm run dev`, lalu jalankan: `npx prisma migrate reset --force` (otomatis membuat ulang `dev.db`, menjalankan migrasi, dan mengeksekusi `prisma/seed.ts`). |

---

## 6. Panduan Migrasi SQLite ke PostgreSQL (Production)

Skema Prisma sudah dirancang portabel untuk PostgreSQL (`Json` otomatis dipetakan ke `JSONB`, kunci CUID `String`, dan waktu robot disimpan sebagai integer menit WIB `0..1439`). Ikuti langkah berikut saat berpindah ke server produksi:

1. **Ubah Provider di `prisma/schema.prisma`:**
   ```prisma
   datasource db {
     provider = "postgresql"
     url      = env("DATABASE_URL")
   }
   ```
   *(Opsional)* Anda dapat menambahkan anotasi `@db.Date` pada kolom tanggal murni seperti `startDate`, `endDate`, `dueDate`, `targetGoLiveDate`, dan `expiryDate`.

2. **Siapkan `DATABASE_URL` PostgreSQL di `.env` / Environment Server:**
   ```env
   DATABASE_URL="postgresql://rpa_user:STRONG_PASSWORD@db-host:5432/rpa_management?schema=public&connection_limit=10"
   ```

3. **Buat Ulang Baseline Migrasi PostgreSQL:**
   Karena sintaks DDL migrasi awal dibuat untuk SQLite, hapus folder `prisma/migrations` lokal pada *branch* deployment PostgreSQL, lalu buat migrasi awal PostgreSQL:
   ```powershell
   Remove-Item -Recurse -Force prisma/migrations
   npx prisma migrate dev --name init_postgres
   ```
   Pada pipeline CI/CD produksi berikutnya, gunakan:
   ```powershell
   npx prisma migrate deploy
   ```

4. **Cutover Data dari SQLite / Excel ke PostgreSQL:**
   - **Opsi A (Dari Snapshot Terkini):** Di lingkungan SQLite, unduh **Full Workbook Snapshot (`.xlsx`)** melalui `/sync` (`/api/export/workbook`), lalu unggah berkas `.xlsx` tersebut ke instance produksi PostgreSQL melalui halaman `/sync` (seluruh `System_Record_ID`, progres, dan relasi langsung masuk secara utuh).
   - **Opsi B (Dari Workbook Sumber):** Jalankan `npm run db:seed` terhadap database PostgreSQL baru.
