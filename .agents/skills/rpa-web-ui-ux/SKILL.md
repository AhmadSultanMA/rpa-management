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

## 2. Sistem Desain & Warna Semantik (Semantic Tokens)
Gunakan palet warna konsisten di seluruh modul agar status mudah dipindai secara visual:
* **Lifecycle Status (`Manage RPA`):**
  * `Live / Production`: Emerald (`#10B981`)
  * `SIT & UAT`: Amber (`#F59E0B`)
  * `Development`: Blue (`#3B82F6`)
  * `Ideation`: Slate (`#64748B`)
  * `On-Hold`: Rose (`#F43F5E`)
* **Alert & Capacity Badges:**
  * `Normal / On Track`: Hijau lembut
  * `Warning / Expiring H-30 / High Load`: Kuning/Oranye lembut
  * `Critical / Collision / Overload / Blocked`: Merah tegas dengan ikon peringatan

## 3. Pola Interaksi & UX Utama (Zero-Friction Workflows)
1. **Global Cross-Filtering Bar:**
   * Di bagian atas ruang kerja utama, sediakan filter cepat (`Project`, `PIC`, `Environment`, `Status`) yang langsung menyaring tampilan secara konsisten.
2. **Contextual Slide-Over Drawer (Detail Tanpa Pindah Halaman):**
   * Klik baris proyek di `Manage RPA` membuka panel samping kanan dengan 4 tab terintegrasi: **Overview**, **PIC Tasks**, **Timeline**, dan **Assigned Robots & IP**.
   * Klik kartu IP di `IP RPA` membuka daftar robot yang berjalan beserta grafik slot waktu 24 jam pada mesin tersebut.
3. **Interactive Gantt Chart (`Ongoing Timeline`):**
   * Sumbu Y dikelompokkan per **PIC** dengan indikator kapasitas harian di samping nama PIC.
   * Mendukung *zoom level* (`Harian`, `Mingguan`, `Bulanan`) dan *drag-to-reschedule* pada ujung bar jadwal.
4. **Inline Editing & Keyboard Navigation (`To Do List RPA`):**
   * Mendukung mode **Kanban Board** (drag-and-drop antar kolom status) dan **Spreadsheet Grid** (klik sel untuk mengubah status, tanggal, atau progres secara instan layaknya Excel).