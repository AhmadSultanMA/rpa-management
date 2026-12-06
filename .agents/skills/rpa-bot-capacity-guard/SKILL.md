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

### B. Algoritma Deteksi Tabrakan Jadwal (IP Collision Check)
Dua robot ($R_1$ dan $R_2$) dinyatakan **BENTROK (Collision)** apabila memenuhi seluruh syarat berikut:
1. Berjalan pada `Server_ID` / `IP_Address` yang sama.
2. Keduanya berstatus operasional `Active`.
3. Memiliki irisan hari eksekusi (`active_days`).
4. Rentang waktu eksekusinya saling tumpang tindih:
   $$\text{Start}(R_1) < \text{End}(R_2) \quad \text{dan} \quad \text{Start}(R_2) < \text{End}(R_1)$$
   *(di mana $\text{End}(R) = \text{Start}(R) + \text{estimated\_duration\_minutes} + \text{buffer\_5\_min}$).*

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