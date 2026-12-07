---
name: rpa-web-ui-ux
description: Panduan arsitektur antarmuka pengguna (UI/UX), sistem desain, pola interaksi lintas modul (cross-filtering), dan standar komponen visual untuk aplikasi web manajemen proyek RPA.
---

# RPA Web UI/UX & Component Architecture (`rpa-web-ui-ux.md`)

## 1. Batasan Tanggung Jawab (Scope Boundary)
* **Tanggung Jawab Utama:** Menentukan struktur navigasi, tata letak layar, hierarki visual, warna semantik, dan alur interaksi pengguna di browser.
* **Di Luar Cakupan (Tidak Bertabrakan dengan Skill Lain):**
  * **Bukan** rumus backend kalkulasi beban kerja atau deteksi bentrok jadwal (hanya menampilkan hasil state/flag dari `rpa-data-sync-reconciler` dan `rpa-bot-capacity-guard`).
  * **Bukan** struktur skema SQL fisik (ditangani oleh `excel-to-relational-db`).

## 2. Sistem Desain & Warna Semantik (Semantic Tokens — Palet BSI)
Gunakan palet warna Bank Syariah Indonesia (BSI) secara konsisten di seluruh modul:
* **Brand & Primary Accent:** BSI Tosca (`#00A39D`), Deep Teal (`#006D68`), BSI Gold (`#F7941D`).
* **Lifecycle Status (`Manage RPA`):**
  * `Live / Production`: Emerald / Tosca (`#10B981` / `#00A39D`)
  * `SIT & UAT`: Amber (`#F59E0B`)
  * `Development`: Blue (`#3B82F6`)
  * `Ideation`: Slate (`#64748B`)
  * `On-Hold`: Rose (`#F43F5E`)
* **Timeline Robot (`Manage Robot` & `Infrastructure`):**
  * `ACTIVE`: BSI Tosca (`#00A39D`)
  * `PLANNED`: Abu-abu (`Slate #64748B`)
  * `FORCED_COLLISION`: Merah (`Rose #E11D48`)
* **Alert & Capacity Badges:**
  * `Normal / On Track`: Hijau lembut
  * `Warning / Expiring H-30 / High Load`: Kuning/Oranye lembut
  * `Critical / Forced Collision / Overload / Blocked`: Merah tegas dengan ikon peringatan

## 3. Pola Interaksi & UX Utama (Zero-Friction Workflows)
1. **Global Cross-Filtering Bar:**
   * Di bagian atas ruang kerja utama, sediakan filter cepat (`Project`, `PIC`, `Environment`, `Status`) yang langsung menyaring tampilan secara konsisten.
2. **Daftar Proyek Ringkas & Halaman Detail Proyek (`/projects` → `/projects/[id]`):**
   * Daftar `/projects` menampilkan ringkasan (`Main Project / Process` dan `Status`) dan mengarahkan klik item ke halaman detail `/projects/[id]`.
   * Halaman detail `/projects/[id]` memuat tab **PIC Workspace** (tanpa *progress slider*, mengikuti aturan **1 Project — 1 PIC — Banyak Task**) dan **PIC Timeline** yang tersinkronisasi otomatis.
   * Pada `/infrastructure`, tampilkan struktur **1 Server → 1 Bot → Banyak Jobs** beserta visualisasi per jam/menit dan peta slot kosong 24 jam (`1.440` menit).
3. **Interactive Gantt Chart (`Ongoing Timeline`):**
   * Sumbu Y dikelompokkan per **PIC** dengan indikator kapasitas harian di samping nama PIC.
   * Mendukung *zoom level* (`Harian`, `Mingguan`, `Bulanan`) dan *drag-to-reschedule* pada ujung bar jadwal.
4. **Inline Editing & Keyboard Navigation (`To Do List RPA`):**
   * Mendukung mode **Kanban Board** (drag-and-drop antar kolom status) dan **Spreadsheet Grid** (klik sel untuk mengubah status atau tanggal secara instan tanpa *progress slider*).