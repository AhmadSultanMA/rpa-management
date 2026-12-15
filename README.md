# RPA Management Platform

Aplikasi web terpusat (*Single Source of Truth*) untuk memantau **Portofolio Usecase/Proyek RPA, Beban Kerja & Jadwal PIC, Penjadwalan Operasional Bot (24-Jam), Laporan Utilisasi Armada, serta Tata Kelola Infrastruktur & Lisensi**, dilengkapi **Autentikasi & RBAC 3 Role** dan **sinkronisasi dua arah (*round-trip* `.xlsx`)** dengan workbook Excel manajemen proyek.

---

## Daftar Isi
1. [Stack Teknologi](#1-stack-teknologi)
2. [Arsitektur, Peta Kode & Peran Skill](#2-arsitektur-peta-kode--peran-skill)
3. [Cara Menjalankan Project (Step-by-Step)](#3-cara-menjalankan-project-step-by-step)
4. [Autentikasi & Hak Akses (RBAC 3 Role)](#4-autentikasi--hak-akses-rbac-3-role)
5. [Panduan Modul & Fitur Utama](#5-panduan-modul--fitur-utama)
6. [Build Standalone & Deployment Linux](#6-build-standalone--deployment-linux)
7. [Panduan Monitoring & Troubleshooting](#7-panduan-monitoring--troubleshooting)

---

## 1. Stack Teknologi

| Lapisan | Teknologi |
|---|---|
| **Framework & Bahasa** | Next.js 16.5 (App Router, Turbopack, Cache Components, `output: "standalone"`) + TypeScript 5 |
| **Autentikasi & Keamanan** | Signed HTTP-only JWT Cookie (`jose`) + `bcryptjs` + Next.js 16.5 `proxy.ts` + RBAC (`ADMIN`, `OFFICER`, `REVIEWER`) |
| **UI, Tabel & Interaksi** | Tailwind CSS v4 (`Plus Jakarta Sans` + `JetBrains Mono`) + shadcn/ui (`@base-ui/react`) + Lucide Icons + TanStack Table v9 + `@dnd-kit/core` + `next-themes` |
| **Visualisasi Data** | Recharts 3 + Custom CSS-Grid Gantt (3-Level Zoom) + 24-Hour FIFO Server Matrix + 1-Minute Hourly Drill-Down |
| **Database & ORM** | PostgreSQL (15–19) + Prisma ORM 6.19 (`debian-openssl-3.0.x` & `rhel-openssl-3.0.x` ready) |
| **Excel Ingestion & Export** | SheetJS (`xlsx` 0.20.3) + Print-Ready Landscape/A4 PDF Views |
| **Validasi & Pengujian** | Zod 4 + Vitest 5 (skema PostgreSQL terisolasi per suite) |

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
│   ├── schema.prisma               # Skema relasional PostgreSQL (User, Pic, Project, ProjectReference, ProjectInterconnection, Robot, ServerNode, License, dll.)
│   └── seed.ts                     # Skrip seeding idempoten Excel + 5 akun pengguna default
├── scripts/
│   ├── import-excel.ts             # CLI importer (mendukung --dry-run)
│   └── prepare-release.mjs         # Pengemas bundle standalone (.next/static, public, Prisma Linux engine)
├── src/
│   ├── proxy.ts                    # Proteksi sesi JWT & Route Guard per role (Next.js 16.5)
│   ├── app/
│   │   ├── login/page.tsx          # Halaman login korporat BSI
│   │   ├── (app)/                  # Layout utama terproteksi (Sidebar RBAC, User Badge + Logout, Global Filter)
│   │   │   ├── page.tsx            # /               — Executive Dashboard (PLAN RPA 2027 & 4 PIC Utama)
│   │   │   ├── projects/page.tsx   # /projects       — Manage Usecase (checklist preview & export Excel)
│   │   │   ├── projects/[id]/      # /projects/[id]  — Detail Usecase (PIC Workspace, PIC Timeline, Overview + Business Impact + Multi-Interconnection + Multi-Reference)
│   │   │   ├── infrastructure/     # /infrastructure — Manage Robots (Server Nodes, 1 Server → 1 Bot → Many Jobs 24h FIFO + Drill-Down 1 Menit, Licenses & SFTP)
│   │   │   ├── reports/page.tsx    # /reports        — Reports (Utilisasi RPA & Robot Automation Schedule + Export PDF/Excel)
│   │   │   ├── sync/page.tsx       # /sync           — Excel Import/Export, Conflicts, SyncAuditLog
│   │   │   └── settings/page.tsx   # /settings       — PIC Directory, Phase Weights, RAM Tiers, Aliases
│   │   ├── api/export/[report]/    # GET /api/export/{workbook|weekly-digest|compliance|usecase-review|fleet-utilization|fleet-schedule}
│   │   └── reports/print/[report]/ # Halaman cetak PDF (Usecase Review maks. 4 usecase/hal, Fleet Reports Landscape, Weekly Digest, Compliance)
│   ├── components/                 # Komponen UI per modul (auth, dashboard, projects, infrastructure, reports, robots, settings, sync, layout)
│   ├── lib/
│   │   ├── auth.ts                 # Helper sesi JWT, bcrypt, & cookie rpa_session
│   │   ├── rbac.ts                 # Aturan sidebar, rute & predikat UI isomorfik
│   │   ├── rbac-server.ts          # Guard Server Actions & halaman server (enforceRouteAccess, authorizeAdmin, authorizeRobotMutation, authorizeProjectEdit)
│   │   ├── prisma.ts               # Singleton PrismaClient
│   │   ├── tokens.ts               # Palet BSI & token warna semantik lintas modul
│   │   ├── filters.ts              # Parser & serializer Global Cross-Filtering URL
│   │   └── format.ts               # Formatter tanggal ISO & jam WIB
│   └── server/
│       ├── domain/                 # Fungsi bisnis MURNI (capacity-guard FIFO 24h, sync-reconciler rollup & workload)
│       ├── excel/                  # Pipeline pembacaan, normalisasi, parser 6 sheet, legacy interconnection parser & importer
│       ├── export/                 # Generator .xlsx (6-sheet snapshot, usecase review, fleet utilization & schedule)
│       ├── services/               # Query terpusat, audit logger (atribusi user login) & reconciler runner
│       └── actions/                # Server Actions tervalidasi Zod + terproteksi RBAC untuk seluruh mutasi UI
└── tests/                          # Suite pengujian otomatis Vitest (skema PostgreSQL terisolasi)
```

### 2.2 Alur Data & Sinkronisasi Dua Arah

```text
[Excel Source / Round-Trip .xlsx]
        │  (SheetJS + Unmerge + Alias Resolver + Conflict Guard)
        ▼
┌──────────────────────────────────────────────────────────────────────┐
│ PostgreSQL (Prisma ORM)                                              │
│  User (ADMIN/OFFICER/REVIEWER) ──?── Pic                             │
│  Pic ──< ToDoTask >── Project ──< ProjectTimeline (5 SDLC Phases)    │
│                         ├──< ProjectReference (Folder + Link)        │
│                         ├──< ProjectInterconnection (Nama + IP)      │
│                         └──< Robot ──< RobotRunSlot ──> ServerNode   │
│                                                           └──< License│
│  ImportBatch ──< SyncAuditLog (atribusi user login) / ConflictReview │
└──────────────────────────────────────────────────────────────────────┘
        │                                       ▲
        │ (Server Components + Streaming)       │ (Zod + RBAC Guards + Audit + Reconciler)
        ▼                                       │
[UI: Executive Dashboard / Manage Usecase / Manage Robots 24h Matrix / Reports / Print PDF / .xlsx]
```

### 2.3 Pemetaan Peran 6 Skill Lokal (`.agents/skills/`)

| Skill | Implementasi di Codebase |
|---|---|
| `rpa-excel-extract` | `src/server/excel/parsers/*` — ekstraksi 5 sheet inti + `SFTP List` (tanpa kredensial), *fallback* bar `Ongoing Timeline` → `ToDoTask`, serta parser `interconnection` legacy (`parseLegacyInterconnections`). |
| `excel-to-relational-db` | `prisma/schema.prisma` & `src/server/excel/importer.ts` — skema PostgreSQL relasional, urutan integritas referensial, dan `SyncAuditLog`. |
| `rpa-data-sync-reconciler` | `src/server/domain/sync-reconciler/*` & `reconciler-service.ts` — aturan `1 Project — 1 PIC — Banyak Task`, sinkronisasi otomatis `Task → PIC Timeline`, *roll-up* bobot fase, `scheduleWarning`, dan proteksi `manualWebOverride` → `ConflictReview`. |
| `rpa-bot-capacity-guard` | `src/server/domain/capacity-guard/` (`robot-timeline.ts`, `capacity.ts`, `license.ts`) & `day-matrix.tsx` — mesin tunggal timeline FIFO 24 jam (`1 Server → 1 Bot → Banyak Jobs`), urutan `start → prioritas proyek`, `PLANNED` abu-abu, `FORCED_COLLISION` merah, peta slot kosong 1.440 menit, dan drill-down 1 menit per jam. |
| `rpa-web-ui-ux` | `src/lib/tokens.ts` & `src/components/*` — palet BSI, tipografi `Plus Jakarta Sans` & `JetBrains Mono`, *Global Cross-Filtering Bar*, kartu server collapsible, dan Dark/Light mode. |
| `rpa-reporting-export` | `src/server/export/*`, `/api/export/[report]`, `/reports/print/[report]` — Usecase Review (maks. 4 usecase/halaman PDF & Excel terfilter), Fleet Utilization & Automation Schedule, Weekly Digest, dan 6-sheet round-trip `.xlsx`. |

---

## 3. Cara Menjalankan Project (Step-by-Step)

### 3.1 Prasyarat
- **Node.js** `>= 20.x` (direkomendasikan **22 LTS**) dan **npm** `>= 10.x`
- **PostgreSQL** `>= 15` (termasuk **PostgreSQL 19**, database kosong mis. `rpamanagement`)
- File workbook sumber diletakkan di `excel/rpa-management.xlsx` *(folder `excel/*.xlsx` otomatis diabaikan oleh `.gitignore` demi keamanan kredensial)*.

### 3.2 Instalasi & Konfigurasi Awal

```powershell
# 1. Pasang seluruh dependensi
npm install

# 2. Salin konfigurasi environment (.env)
Copy-Item .env.example .env
```

Sesuaikan `.env` dengan koneksi PostgreSQL lokal Anda dan secret JWT:
```env
DATABASE_URL="postgresql://postgres:password_anda@localhost:5432/rpamanagement?schema=public"
AUTH_SECRET="ganti-dengan-string-acak-minimal-32-karakter"
```

### 3.3 Sinkronisasi Skema PostgreSQL & Seeding Data

```powershell
# 3. Terapkan skema ke PostgreSQL & generate Prisma Client
npx prisma db push
npx prisma generate

# 4. (Opsional) Uji simulasi impor Excel tanpa mengubah database (Dry-Run)
npx tsx scripts/import-excel.ts excel/rpa-management.xlsx --dry-run

# 5. Jalankan seeding idempoten (mengimpor data Excel + 5 akun pengguna default)
npm run db:seed
```

> **Catatan Idempotensi:** Menjalankan `npm run db:seed` berkali-kali bersifat aman dan idempoten (`0 created, 0 updated` untuk data Excel yang sama, serta upsert 5 akun default).

### 3.4 Menjalankan Aplikasi

```powershell
# Mode pengembangan (Hot Reload di http://localhost:3000)
npm run dev

# Mode produksi (Build optimal + jalankan server produksi)
npm run build
npm run start
```

---

## 4. Autentikasi & Hak Akses (RBAC 3 Role)

Seluruh rute (kecuali `/login`) dilindungi oleh cookie sesi JWT (`rpa_session`), `src/proxy.ts`, guard halaman server, serta otorisasi pada setiap Server Action dan endpoint API ekspor.

### 4.1 Akun Bawaan Hasil `npm run db:seed`

Password default awal seluruh akun adalah `BsiRpa@2026!` (dapat diubah melalui `SEED_DEFAULT_PASSWORD` di `.env`):

| Username | Nama Lengkap | Role | Tautan PIC |
|---|---|---|---|
| `faiq` | Muhammad Faiq Ardyanto Putro | `ADMIN` | PIC Faiq |
| `andhini` | Andhini Widyasari Putri | `OFFICER` | PIC Andhini |
| `faisal` | Faisal Abraham | `OFFICER` | PIC Faisal |
| `silvia` | Silvia Ayu Anggraeini | `OFFICER` | PIC Silvia |
| `hendra` | Hendra | `REVIEWER` | — |

### 4.2 Matriks Izin per Role

| Role | Menu Sidebar | Akses Rute | Hak Mutasi Data |
|---|---|---|---|
| **ADMIN** | Semua 6 menu (`/`, `/projects`, `/infrastructure`, `/reports`, `/sync`, `/settings`) | Bebas ke seluruh rute | Penuh (Create, Edit, Delete, Reassign PIC, Sync Excel, Settings, PIC Directory) |
| **OFFICER** | **2 menu**: `Manage Usecase` (`/projects`) & `Manage Robots` (`/infrastructure`) | Rute lain otomatis redirect ke `/projects` (kecuali preview/export Usecase Review) | Di **Manage Usecase**: hanya boleh mengedit/menyimpan use case dengan `leadPicId === user.picId` miliknya sendiri. Di **Manage Robots**: bebas menambah & mengedit jadwal/data robot (hapus robot & master server/license/SFTP tetap `ADMIN`). |
| **REVIEWER** | **4 menu**: `Executive Dashboard` (`/`), `Manage Usecase` (`/projects`), `Manage Robots` (`/infrastructure`), `Reports` (`/reports`) | `/sync` & `/settings` otomatis redirect ke `/` | **Full CRUD + Export di seluruh 4 menu**: bebas Create/Edit/Delete seluruh use case (tanpa batas `leadPicId`, termasuk Business Impact, Interconnection, Task), Server/Robot/License/SFTP & jadwal bot, serta Export Excel/PDF. Mutasi khusus admin (`/sync` & `/settings`) tetap ditolak. |

---

## 5. Panduan Modul & Fitur Utama

- **Executive Dashboard (`/`):** Menampilkan ringkasan eksekutif bergaya *PLAN RPA 2027* (komposisi portofolio, breakdown per unit pemilik proyek seperti CTG/DBO/FCG, *Top Use Cases*) dan beban kerja khusus **4 PIC utama**.
- **Manage Usecase (`/projects` & `/projects/[id]`):**
  - Daftar proyek mendukung **checkbox/checklist** untuk **Review Terpadu** (PDF cetak maksimal **4 usecase per halaman** dengan *page break* rapi) serta **Export Excel** langsung mengikuti filter aktif / item tercentang.
  - Halaman detail `/projects/[id]` menegakkan aturan **1 Project — 1 PIC — Banyak Task** dengan 3 tab: **PIC Workspace** (tanpa slider progres), **PIC Timeline** (otomatis tersinkronisasi saat task dibuat/diubah), dan **Overview & Bots** (termasuk **Business Impact Before & After**, **Multi-Interconnection Nama + IP**, dan **Multi-Reference Folder + Link**).
- **Manage Robots (`/infrastructure`):**
  - Mengelola **Server Nodes**, **Timeline Bot Runner** (`1 Server → 1 Bot → Banyak Jobs`), **Licenses**, dan **SFTP Reference** (bebas kredensial).
  - Kartu bot server tampil *collapsed* secara default dengan **Expand All / Collapse All**, matriks jam `00`–`23` interaktif yang bisa diklik untuk membuka **drill-down per 1 menit**, serta pemetaan **Idle / Free Time Slots (1.440 menit/hari)**.
- **Reports (`/reports`):**
  - Tab **Utilisasi RPA**: 4 kartu KPI armada (`Robots in Inventory`, `Project with Active Schedule`, `Project No Active Schedule`, `Unused Robot`) + grid 2 kolom per server (`USED %` vs `UNUSED %`).
  - Tab **Robot Automation Schedule**: matriks 24 jam per server dengan *group-header* server, `Time Scheduler`, dan sorotan jam eksekusi, lengkap dengan **Export PDF (Landscape)** & **Export Excel**.
- **Sync & Governance (`/sync` & `/settings`):** Impor/ekspor `.xlsx` 6 sheet, **Conflict Review**, **SyncAuditLog** (otomatis mencatat nama & role user yang login), serta pengelolaan **PIC Directory**, bobot fase SDLC, tier RAM, dan kamus alias.

---

## 6. Build Standalone & Deployment Linux

Proyek telah dikonfigurasi untuk deployment **server internal Linux (Ubuntu/RHEL)** dengan mode Next.js `output: "standalone"` dan Prisma `binaryTargets` untuk Linux (`debian-openssl-3.0.x` dan `rhel-openssl-3.0.x`), sehingga proses update di server cukup **mengganti folder build** tanpa menyentuh `.env` produksi.

```powershell
# Hasilkan paket rilis mandiri di .next/standalone/ (menyalin .next/static, public, prisma, & Linux engines)
npm run build:release
```

Untuk panduan lengkap setup server Linux (`systemd`, `NGINX`, PostgreSQL, update folder build, rollback < 1 menit, dan troubleshooting), lihat dokumen `DEPLOY.md` di root proyek *(bersifat internal dan tidak di-track di Git)*.

---

## 7. Panduan Monitoring & Troubleshooting

### 7.1 Menjalankan Suite Pemeriksaan Kualitas Kode

```powershell
# 1. Jalankan seluruh unit & integration test (terisolasi per skema sementara PostgreSQL)
npm run test

# 2. Generate route types Next.js 16 & periksa tipe TypeScript ketat
npx next typegen
npx tsc --noEmit

# 3. Periksa aturan linter ESLint
npm run lint

# 4. Buka antarmuka visual tabel PostgreSQL secara langsung
npx prisma studio
```

### 7.2 Troubleshooting Umum

| Gejala / Masalah | Penyebab | Solusi |
|---|---|---|
| **Garis merah `@prisma/client` has no exported member `UserRole` di IDE** | Cache `tsserver` editor belum memuat ulang tipe hasil `prisma generate`. | Jalankan **`Ctrl + Shift + P` → `TypeScript: Restart TS Server`** di editor. |
| **`EPERM: operation not permitted` pada `query_engine-windows.dll.node` saat `prisma generate`** | `npm run dev` sedang berjalan di Windows dan mengunci file DLL engine Prisma. | Hentikan `npm run dev` sementara, jalankan `npx prisma generate` atau `npm run build:release`, lalu jalankan ulang `npm run dev`. |
| **Proyek berlabel `Unregistered` di `/projects`** | Task di `To Do List RPA` atau bar di `Ongoing Timeline` belum memiliki entri induk di `Manage RPA`. | Buka detail proyek → klik **Confirm in Master RPA** (atau tambahkan padanannya di `/settings` → *Project Alias Dictionary*). |
| **Lisensi UiPath berstatus `Unknown (Set Date)`** | Sheet `IP RPA` sumber tidak mencantumkan tanggal kedaluwarsa. | Buka `/infrastructure` → tab **Licenses**, lalu isi kolom **Expiry Date (Editable)** secara langsung (terlindungi saat re-import Excel). |
| **Error TypeScript `Cannot find name 'LayoutProps'` setelah clean clone** | File tipe rute `.next/types` belum di-generate oleh Next.js 16. | Jalankan `npx next typegen` sebelum `npx tsc --noEmit`. |
