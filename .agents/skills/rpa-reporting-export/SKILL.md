---
name: rpa-reporting-export
description: Mengatur format penyusunan laporan periodik, ringkasan eksekutif, dan ekspor data terstruktur dari platform web kembali ke format Excel (.xlsx) atau PDF siap presentasi.
---

# RPA Reporting & Snapshot Export (`rpa-reporting-export.md`)

## 1. Batasan Tanggung Jawab (Scope Boundary)
* **Tanggung Jawab Utama:** Mengonversi *state* data aktif di aplikasi web menjadi laporan manajemen dan file unduhan terstruktur (`.xlsx` multi-sheet maupun ringkasan eksekutif).
* **Di Luar Cakupan (Tidak Bertabrakan dengan Skill Lain):**
  * **Bukan** mekanisme impor awal Excel ke database (ditangani oleh `rpa-excel-to-web-architect` dan `excel-to-relational-db`).
  * **Bukan** manipulasi data langsung di UI (ditangani oleh `rpa-web-ui-ux`).

## 2. Template Laporan Standar
1. **Full Workbook Snapshot (`.xlsx` Round-Trip Export):**
   * Menghasilkan kembali 5 *sheet* standar (`Manage RPA`, `Ongoing Timeline`, `To Do List RPA`, `Manage Robot`, `IP RPA`) ditambah *sheet* ke-6 (`Executive Summary & Alerts`) yang berisi daftar *blocker*, PIC *overload*, tabrakan jadwal robot, dan lisensi yang akan kedaluwarsa.
   * Menyertakan kolom tersembunyi/metadata `System_Record_ID` agar file hasil ekspor dapat diimpor kembali dengan aman tanpa duplikasi.
2. **Weekly PIC & Project Status Digest (PDF / Markdown Summary):**
   * Ringkasan otomatis per pekan berisi:
     * Proyek yang berpindah fase (misal: *SIT & UAT* $\rightarrow$ *Live*).
     * Daftar *task* berstatus `Blocked` beserta PIC penanggung jawab.
     * Jadwal *Go-Live* dalam 14 hari ke depan.
3. **Infrastructure & License Compliance Report:**
   * Tabel inventaris `1 Server → 1 Bot` per *environment*, utilisasi waktu **24 jam (`usedMinutes / 1.440` menit)** beserta rentang **slot kosong (idle/free slots)** dari mesin timeline FIFO, daftar `Forced Collisions`, serta jadwal perpanjangan lisensi dalam 30/60/90 hari ke depan.
4. **Usecase Review & Filtered Export (`/reports/print/usecase-review` & `/api/export/usecase-review`):**
   * Tabel review terpadu dari checklist use case terpilih atau filter aktif (`Usecase / Project`, `Robot`, `Deskripsi Robot`, `Status`, `Business Impact` Before & After, dan `Timeline Robot` dari mesin FIFO 24 jam).
   * Tata letak cetak PDF A4 *landscape* dibatasi **maksimal 4 use case per halaman** (`chunkUsecasePages(rows, 4)`), mengulang *header* tabel di tiap halaman, serta dilengkapi tombol **Export PDF** dan **Export Excel (.xlsx)**.