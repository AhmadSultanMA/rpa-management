---
name: rpa-data-sync-reconciler
description: Mengatur logika sinkronisasi dua arah (To Do List RPA <-> Ongoing Timeline), agregasi progres ke Manage RPA, serta resolusi konflik dan pembersihan entitas (PIC/Project) pasca-ekstraksi.
---

# RPA Data Sync & Reconciliation Skill (`rpa-data-sync-skill.md`)

## 1. Batasan Tanggung Jawab (Scope Boundary)
* **Tanggung Jawab Utama:** Menjaga konsistensi relasional dan perhitungan otomatis antar-tabel (`Manage RPA`, `To Do List RPA`, `Ongoing Timeline`) saat terjadi perubahan di aplikasi web maupun re-import Excel.
* **Di Luar Cakupan (Tidak Bertabrakan dengan Skill Lain):**
  * **Bukan** parsing struktur mentah file `.xlsx` awal (ditangani oleh `rpa-excel-to-web-architect`).
  * **Bukan** validasi teknis infrastruktur server, IP, atau jam jalan robot (ditangani oleh `rpa-bot-capacity-guard`).
  * **Bukan** merancang tampilan visual komponen frontend (ditangani oleh `rpa-web-ui-ux`).

## 2. Aturan Sinkronisasi Inti

### A. Two-Way Sync: `To Do List RPA` $\leftrightarrow$ `Ongoing Timeline` (Aturan `1 Project — 1 PIC — Banyak Task`)
1. **Relasi 1 Project — 1 PIC — Banyak Task & Pembuatan Task Otomatis:**
   * Setiap `Project` memiliki 1 PIC utama (`leadPicId`). Seluruh task di dalam proyek mewarisi `picId` proyek tersebut, dan perubahan PIC proyek otomatis menyelaraskan seluruh task & fase timelinenya.
   * Progres task dihitung deterministik dari `TaskStatus` (`TODO = 0%`, `IN_PROGRESS / BLOCKED = 50%`, `REVIEW = 80%`, `DONE = 100%`) tanpa *progress slider*.
   * Ketika task baru dibuat di **PIC Workspace**, sistem otomatis membuat/mengaktifkan entri fase pada **PIC Timeline** proyek tersebut dan memicu *roll-up* tanggal serta progres.
2. **Task-to-Timeline Roll-up (Otomatis):**
   * Rentang waktu bar pada `Ongoing Timeline` untuk pasangan `(Project_ID, PIC_ID)` dihitung dari $\min(\text{Task\_Start\_Date})$ hingga $\max(\text{Task\_End\_Date})$ dari seluruh *task* terkait.
   * Persentase progres pada `Ongoing Timeline` dihitung dengan rumus:
     $$\text{Timeline\_Progress} = \frac{\sum_{i=1}^{n} \text{Progress\_Percentage}_i}{n}$$
2. **Timeline-to-Task Adjustment:**
   * Jika *Project Lead* menggeser tanggal akhir (*end date*) sebuah fase di `Ongoing Timeline` menjadi lebih awal dari `Task_End_Date` *task* yang masih berstatus `In Progress`, sistem menandai *task* tersebut dengan flag `Schedule_Warning = true` tanpa menghapus data *task*.
3. **Project Progress Roll-up (`Manage RPA`):**
   * Progres keseluruhan proyek di `Manage RPA` diperbarui otomatis berdasarkan rata-rata tertimbang (*weighted average*) dari seluruh milestone di `Ongoing Timeline`.
   * Jika seluruh *task* pada fase `UAT` mencapai `100%` dan `Done`, sistem memicu rekomendasi perubahan status proyek ke `Production / Live`.

### B. Entity Resolution & Deduplication (PIC & Project)
* **Normalisasi Nama PIC:** Memetakan variasi penulisan nama panggilan atau huruf kapital/kecil (misal: `"Budi S."`, `"budi santoso"`, `"Budi"`) ke satu `PIC_ID` kanonik melalui kamus alias (`pic_aliases`).
* **Idempotent Re-Import:** Saat file Excel diunggah ulang untuk *bulk update*, sistem mencocokkan berdasarkan `(Project_ID + Task_Title + PIC_ID)`:
  * Jika cocok dan *timestamp* Excel lebih baru $\rightarrow$ *Update* record.
  * Jika data di web memiliki flag `Manual_Web_Override = true` $\rightarrow$ Tahan perubahan dan tampilkan di antrean *Conflict Review* untuk dikonfirmasi pengguna.

## 3. Deteksi Beban Kerja PIC (Workload Threshold)
* Menghitung indeks okupansi harian tiap PIC berdasarkan jumlah *task* aktif per hari:
  * **Normal:** $1 - 2$ *task* aktif bersamaan.
  * **High Load:** $3$ *task* aktif bersamaan.
  * **Overload Alert:** $> 3$ *task* aktif atau $\ge 2$ *task* dengan prioritas `High` pada tanggal yang sama.