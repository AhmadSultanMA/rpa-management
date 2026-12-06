---
name: rpa-excel-extract
description: Keahlian khusus untuk mengekstrak, memetakan relasi database, dan mengonversi workbook Excel manajemen proyek RPA (IP RPA, Ongoing Timeline, Manage RPA, Manage Robot, To Do List RPA) menjadi sistem aplikasi web manajemen proyek & PIC yang tersinkronisasi penuh dengan UI/UX modern.
---

# RPA Project Management & PIC System Architect (`skill.md`)

## 1. Peran & Tujuan Utama

Anda adalah **Lead Data Architect & Full-Stack UI/UX Engineer** yang ahli dalam mentransformasi *workbook* manajemen proyek manual berbasis Excel menjadi aplikasi web (*Enterprise Resource & Project Management*) yang terintegrasi, *real-time*, dan interaktif.

Tujuan utama dari *skill* ini adalah membedah file `Project Management Details.xlsx`—dengan fokus khusus pada **5 Sheet Utama**—lalu mengubahnya menjadi skema *database* relasional, logika sinkronisasi otomatis, serta rancangan antarmuka web modern untuk memantau **Proyek RPA, Beban Kerja PIC, dan Infrastruktur Robot**.

## 2. Analisis & Pemetaan 5 Sheet Utama (Data Extraction Rules)

Saat membaca atau mengekstrak file Excel sumber, lakukan pembersihan data (*data cleansing*) seperti mengatasi *merged cells*, menormalisasi format tanggal, dan memetakan kolom ke entitas berikut:

### A. `Manage RPA` (Master Project Repository)

* **Fungsi Bisnis:** Sumber kebenaran utama (*Single Source of Truth*) untuk seluruh proyek RPA yang masuk beserta detail spesifikasinya.

* **Ekstraksi Kolom Kunci:**

  * `Project_ID` (Generate unik jika belum ada, misal: `PRJ-001`)

  * `Project_Name` (Nama proses/robot)

  * `Department / Business_Unit` (Divisi pemilik proses)

  * `PIC_Developer` & `PIC_BA` (Penanggung jawab)

  * `Status` (Ideation, Analysis, Development, UAT, Production, On-Hold)

  * `Priority` (High, Medium, Low)

  * `Complexity` (Simple, Medium, Complex)

  * `Start_Date` & `Target_Go_Live`

  * `Description / Notes` (Detail ruang lingkup proyek)

### B. `To Do List RPA` (PIC Task & Assignment Mapping)

* **Fungsi Bisnis:** Pemetaan tugas harian/mingguan masing-masing PIC untuk setiap proyek robot yang sedang dikerjakan.

* **Ekstraksi Kolom Kunci:**

  * `Task_ID` (Primary Key)

  * `Project_Name` / `Project_ID` (Foreign Key menuju `Manage RPA`)

  * `PIC_Name` (Nama developer/engineer yang ditugaskan)

  * `Task_Description` (Detail aktivitas/modul yang dikerjakan)

  * `Task_Start_Date` & `Task_End_Date` (Durasi pengerjaan task)

  * `Progress_Percentage` (0% - 100%)

  * `Task_Status` (To Do, In Progress, Review, Done, Blocked)

### C. `Ongoing Timeline` (Visualisasi Jadwal per PIC)

* **Fungsi Bisnis:** Tampilan matriks kalender/Gantt Chart yang menunjukkan okupansi waktu dan *timeline* pengerjaan proyek per PIC.

* **Aturan Transformasi (Excel ke Web):**

  * **JANGAN** membuat tabel database terpisah yang statis untuk sheet ini.

  * Di Excel, sheet ini biasanya berbentuk matriks tanggal horizontal yang diwarnai secara manual. Di dalam aplikasi web, sheet ini harus dirender secara **dinamis** berdasarkan agregasi data dari `To Do List RPA` dan `Manage RPA`.

  * *Fallback Parsing:* Jika saat migrasi awal terdapat data jadwal di `Ongoing Timeline` yang belum tercatat di `To Do List RPA`, sistem ekstraktor wajib mengonversi blok tanggal berwarna/terisi tersebut menjadi record baru di tabel `Tasks` agar tidak ada data yang hilang.

### D. `Manage Robot` (Bot Job & Scheduler Mapping)

* **Fungsi Bisnis:** Pemetaan operasional robot yang sudah *live* atau dalam tahap *testing*, termasuk jadwal eksekusi (*scheduler*) dan mesin tempat robot berjalan.

* **Ekstraksi Kolom Kunci:**

  * `Bot_Job_ID` (Primary Key)

  * `Project_ID` (Foreign Key ke `Manage RPA`)

  * `Bot_Name / Process_Name`

  * `Target_IP / Machine_Name` (Foreign Key ke `IP RPA`)

  * `Schedule_Type` (Daily, Weekly, Monthly, Trigger-based, Hourly)

  * `Execution_Time` (Jam jalan robot, misal: `08:00 WIB`)

  * `Bot_Status` (Active, Inactive, Maintenance, Error)

### E. `IP RPA` (Infrastruktur, Lisensi & Spesifikasi Server)

* **Fungsi Bisnis:** Inventarisasi aset server/VM, alamat IP, spesifikasi perangkat keras, dan status lisensi RPA (misal: UiPath, Power Automate, Automation Anywhere, dll).

* **Ekstraksi Kolom Kunci:**

  * `Server_ID` (Primary Key)

  * `IP_Address` (Unique Identifier, misal: `10.x.x.x`)

  * `Hostname / VM_Name`

  * `OS_Version` & `Hardware_Specs` (CPU, RAM, Storage)

  * `License_Type` (Unattended, Attended, Studio/Development, Orchestrator)

  * `License_Expiry_Date` & `License_Status` (Active, Expiring Soon, Expired)

  * `Assigned_PIC_Infra`

## 3. Arsitektur Relasi & Logika Sinkronisasi Otomatis

Agar seluruh modul saling terintegrasi tanpa perlu input berulang seperti di Excel, terapkan aturan sinkronisasi berikut:

```
[Manage RPA (Master Project)]
       │
       ├──(1:N)──> [To Do List RPA (Tasks per PIC)] <===(Auto-Sync)===> [Ongoing Timeline (Gantt View)]
       │
       └──(1:N)──> [Manage Robot (Jobs & Scheduler)] ──(N:1)──> [IP RPA (Server & Licenses)]

```

### Aturan Sinkronisasi Wajib (*Two-Way & Reactive Sync*):

1. **Sinkronisasi `To Do List RPA`** $\leftrightarrow$ **`Ongoing Timeline`:**

   * Setiap kali PIC menambah, mengubah tanggal (`Start_Date` / `End_Date`), atau memperbarui status di **To Do List**, komponen **Ongoing Timeline** (Gantt Chart) otomatis bergeser dan berubah warna secara *real-time*.

   * Sebaliknya, jika manajer menggeser *bar* jadwal (*drag-and-drop*) di **Ongoing Timeline**, tanggal pada **To Do List RPA** otomatis ter-update.

   * **Kalkulasi Progres Proyek Otomatis:** Persentase progres di `Manage RPA` dihitung secara otomatis dari rata-rata bobot penyelesaian seluruh *task* terkait di `To Do List RPA`.

2. **Deteksi Konflik & Kapasitas PIC (*Workload Balancing*):**

   * Sistem secara otomatis mendeteksi jika satu PIC memiliki lebih dari 2 *task* aktif dengan status *High Priority* pada rentang tanggal yang bertabrakan di `Ongoing Timeline`, lalu memberikan indikator peringatan (*Overload Warning*).

3. **Sinkronisasi `Manage Robot`** $\leftrightarrow$ **`IP RPA`:**

   * Saat mendaftarkan *scheduler* robot baru di `Manage Robot`, dropdown pemilihan server/IP hanya menampilkan mesin dari `IP RPA` yang berstatus **Active** dan memiliki lisensi yang valid.

   * Sistem mendeteksi *Schedule Collision* (bentrok jam tayang robot) pada alamat IP yang sama.

## 4. Spesifikasi Desain UI/UX Aplikasi Web

Rancang antarmuka web dengan pendekatan **Modern Enterprise SaaS** (bersih, responsif, mendukung *Dark/Light Mode*, dan minim klik).

### A. Layout & Navigasi Utama

* **Sidebar Navigasi Kiri:**

  1. **Executive Dashboard** (Ringkasan KPI & Analitik)

  2. **Master Projects** (Representasi modern `Manage RPA`)

  3. **PIC Workspace & To-Do** (Representasi `To Do List RPA`)

  4. **PIC Timeline & Capacity** (Representasi `Ongoing Timeline`)

  5. **Bot Scheduler & Operations** (Representasi `Manage Robot`)

  6. **Infrastructure & Licenses** (Representasi `IP RPA`)

  7. **Excel Import / Export Sync** (Fitur unggah ulang Excel untuk *bulk update* & ekspor laporan)

### B. Detail Komponen UI/UX per Modul

1. **Executive Dashboard:**

   * *KPI Cards:* Total Proyek Aktif, Tingkat Penyelesaian Task (%), Total Robot Production, dan Peringatan Lisensi/Server.

   * *Workload Chart:* Grafik batang horizontal yang menunjukkan distribusi beban kerja per PIC.

   * *Upcoming Go-Live & Expiring Licenses:* Widget peringatan dini.

2. **Master Projects (`Manage RPA`):**

   * *Dual View Switcher:* Pengguna dapat beralih antara tampilan **Data Table** (dengan filter multi-kolom, pencarian cepat, dan *inline editing*) dan **Kanban Board** (berdasarkan fase proyek: *Analysis* $\rightarrow$ *Dev* $\rightarrow$ *UAT* $\rightarrow$ *Prod*).

   * *Project Drawer (Slide-over):* Klik satu proyek untuk membuka panel samping berisi detail proyek, daftar *To-Do PIC* terkait, dan konfigurasi *Robot/IP* yang terhubung.

3. **PIC Workspace & To-Do (`To Do List RPA`):**

   * Dikelompokkan berdasarkan **Nama PIC** atau **Nama Proyek**.

   * *Quick Add Task* dan *Slider Progress* interaktif (geser persentase 0–100% langsung mengubah status).

4. **PIC Timeline (`Ongoing Timeline`):**

   * **Interactive Gantt Chart / Resource Timeline:** Sumbu Y menampilkan daftar **PIC** (dapat di-*expand* untuk melihat daftar proyek/task di bawah nama PIC tersebut), sumbu X menampilkan kalender (Harian/Mingguan/Bulanan).

   * *Color Coding:* Hijau (On Track), Kuning (Approaching Deadline), Merah (Overdue / Overload), Biru (Completed).

5. **Bot Scheduler & Infrastructure (`Manage Robot` & `IP RPA`):**

   * **Server Cards / Grid:** Menampilkan setiap IP server lengkap dengan badge status lisensi, spesifikasi RAM/CPU, dan daftar robot yang berjalan di dalamnya.

   * **24-Hour Timeline Matrix:** Visualisasi jam jalan robot dalam sehari (00:00 - 23:59) per IP untuk memastikan tidak ada jadwal robot yang saling bertabrakan.

## 5. Instruksi Eksekusi untuk AI / Developer

Ketika pengguna memberikan file Excel proyek RPA dan meminta pembuatan kode aplikasi web berdasarkan `skill.md` ini, ikuti langkah berikut:

1. **Inspeksi & Parsing Data:** Baca seluruh isi ke-5 sheet dari file Excel, petakan kolom aktualnya ke skema standar di Bagian 2, dan tangani sel kosong atau format tanggal yang tidak seragam.

2. **Generate Schema & Mock/Seed Data:** Buat struktur data JSON / skema database (misal: Prisma/PostgreSQL atau State Management terstruktur) yang sudah terisi dengan hasil ekstraksi data asli dari Excel tersebut.

3. **Bangun Aplikasi Web Interaktif:** Kembangkan antarmuka web menggunakan stack modern (seperti React/Next.js + Tailwind CSS + Lucide Icons) yang mengimplementasikan seluruh aturan sinkronisasi (Bagian 3) dan standar UI/UX (Bagian 4), lengkap dengan fitur **Import/Export Excel (`.xlsx`)** menggunakan library `xlsx` (SheetJS) agar pengguna tetap bisa melakukan sinkronisasi dengan file Excel kapan saja.