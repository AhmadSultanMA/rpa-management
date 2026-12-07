---
name: rpa-bot-capacity-guard
description: Memvalidasi pemetaan robot, deteksi tabrakan jadwal eksekusi (scheduler collision) pada IP server yang sama, serta pemantauan kapasitas hardware dan masa berlaku lisensi pada sheet Manage Robot dan IP RPA.
---

# RPA Bot Scheduler & Capacity Guard (`rpa-bot-capacity-guard.md`)

## 1. Batasan Tanggung Jawab (Scope Boundary)
* **Tanggung Jawab Utama:** Menegakkan aturan integritas operasional antara modul `Manage Robot` dan `IP RPA` (jadwal robot, alokasi IP/mesin, spesifikasi server, dan lisensi).
* **Di Luar Cakupan (Tidak Bertabrakan dengan Skill Lain):**
  * **Bukan** manajemen tugas harian PIC atau *timeline* SDLC proyek (ditangani oleh `rpa-data-sync-reconciler`).
  * **Bukan** desain komponen antarmuka tabel atau grafik (ditangani oleh `rpa-web-ui-ux`).

## 2. Aturan Validasi Scheduler & Collision Detection

### A. Normalisasi Jadwal Eksekusi (`Manage Robot`)
Setiap jadwal dari Excel harus dikonversi ke format standar terstruktur:
* `schedule_frequency`: `DAILY` | `WEEKLY` | `MONTHLY` | `INTERVAL` | `EVENT_TRIGGERED`
* `start_time` (format `HH:mm`, zona waktu standar `WIB / UTC+7`)
* `estimated_duration_minutes` (default `30` menit jika kosong di Excel)
* `active_days` (misal: `["MON", "TUE", "WED", "THU", "FRI"]` atau `["ALL"]`)

### B. Mesin Tunggal Timeline Robot 24 Jam & Aturan FIFO (`1 Server → 1 Bot → Banyak Jobs`)
Penempatan blok eksekusi pada seluruh halaman (`/robots`, `/infrastructure`, Dashboard, dan Ekspor) menggunakan satu fungsi domain murni (`buildServerBotTimeline`):
1. **Struktur:** Setiap `Server` menjalankan `1 Bot Runner` yang mengeksekusi banyak `Project Job` dalam jendela **24 jam / `1.440` menit** (`00:00–24:00 WIB`).
2. **Acuan Utama & Prioritas:** Blok diurutkan berdasarkan `requestedStart` (menaik). Jika `requestedStart` sama persis, diurutkan berdasarkan `Project.priority` (`CRITICAL` → `HIGH` → `MEDIUM` → `LOW` → `NON_ACTIVE`), kemudian status `ACTIVE` sebelum `PLANNED`.
3. **Aturan FIFO:** Tumpang tindih waktu mulai tidak diperlakukan sebagai error awal; blok berikutnya otomatis digeser berurutan:
   $$\text{effectiveStart} = \max(\text{requestedStart}, \text{prevEnd}), \quad \text{effectiveEnd} = \text{effectiveStart} + \text{durationMinutes}$$
4. **Status Visual & Forced Collision:**
   * `ACTIVE` → Hijau Tosca BSI (`#00A39D`)
   * `PLANNED` → **Abu-abu** (mengikuti urutan prioritas dan pergeseran FIFO yang sama)
   * `FORCED_COLLISION` → **Merah** **hanya** apabila blok tidak dapat ditempatkan berurutan pada batas 24 jam (`effectiveEnd > 1440` menit) atau durasinya menabrak jadwal eksekusi berikutnya pada job yang sama (`windowEndMin` hanya menjadi batas jendela pemicu start, bukan batas selesai eksekusi).
5. **Pemetaan Slot Kosong 24 Jam:** Menghitung `usedMinutes`, `freeMinutes = 1440 - usedMinutes`, serta daftar celah waktu kosong (`freeSlots` dalam format jam & menit).

## 3. Tata Kelola Infrastruktur & Lisensi (`IP RPA`)
1. **Environment Isolation Rule:**
   * Robot dengan status proyek `Live / Production` di `Manage RPA` **wajib** dipetakan ke server dengan `environment = Production` di `IP RPA`. Sistem menolak pemetaan robot produksi ke server berlabel `Development` atau `UAT`.
2. **License Binding & Expiration Alert:**
   * Satu lisensi tipe `Unattended` tidak boleh dialokasikan ke dua mesin berbeda secara bersamaan kecuali bertipe `Concurrent/Floating`.
   * Menghitung sisa hari berlaku lisensi ($\Delta d = \text{Expiry\_Date} - \text{Current\_Date}$):
     * $\Delta d > 30$ hari $\rightarrow$ `Healthy`
     * $8 \le \Delta d \le 30$ hari $\rightarrow$ `Warning (H-30)`
     * $1 \le \Delta d \le 7$ hari $\rightarrow$ `Critical (H-7)`
     * $\Delta d \le 0$ hari $\rightarrow$ `Expired` (otomatis memicu peringatan pada robot yang terikat ke lisensi tersebut).
3. **Server Capacity Scoring:**
   * Menghitung rasio kepadatan robot per mesin berdasarkan spesifikasi RAM & CPU dari `IP RPA` (misal: server dengan RAM $\le 8\text{ GB}$ dibatasi maksimal $3$ robot terjadwal aktif per hari).