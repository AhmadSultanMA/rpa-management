---
name: excel-to-relational-db
description: Merancang skema database relasional (SQL/Prisma), aturan migrasi data bersih dari sheet Excel (menangani merged cells & null values), serta mekanisme audit log perubahan data.
---

# Relational Database & Migration Architect (`excel-to-relational-db.md`)

## 1. Batasan Tanggung Jawab (Scope Boundary)
* **Tanggung Jawab Utama:** Mendefinisikan struktur skema database fisik (DDL/ORM), relasi *Primary/Foreign Key*, tipe data ketat, serta skrip *seeding*/migrasi awal yang idempoten.
* **Di Luar Cakupan (Tidak Bertabrakan dengan Skill Lain):**
  * **Bukan** logika bisnis perhitungan *roll-up* progres harian (ditangani oleh `rpa-data-sync-reconciler`).
  * **Bukan** logika deteksi tabrakan *cron/scheduler* (ditangani oleh `rpa-bot-capacity-guard`).

## 2. Skema Relasional Inti (Core ERD)

```sql
-- 1. Master PIC / Users
CREATE TABLE pics (
    pic_id VARCHAR(36) PRIMARY KEY,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(120) UNIQUE,
    role VARCHAR(50) NOT NULL, -- 'RPA_LEAD', 'DEVELOPER', 'INFRA_ADMIN', 'VIEWER'
    aliases JSONB DEFAULT '[]'
);

-- 2. Master Projects (dari sheet: Manage RPA)
CREATE TABLE projects (
    project_id VARCHAR(36) PRIMARY KEY,
    project_code VARCHAR(30) UNIQUE NOT NULL,
    project_name VARCHAR(150) NOT NULL,
    business_unit VARCHAR(100),
    lifecycle_status VARCHAR(30) NOT NULL, -- 'Ideation', 'Development', 'SIT & UAT', 'Live', 'On-Hold'
    priority VARCHAR(20) DEFAULT 'Medium',
    pic_lead_id VARCHAR(36) REFERENCES pics(pic_id),
    target_golive_date DATE,
    overall_progress INT DEFAULT 0 CHECK (overall_progress BETWEEN 0 AND 100),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 3. Timelines (agregasi untuk sheet: Ongoing Timeline)
CREATE TABLE project_timelines (
    timeline_id VARCHAR(36) PRIMARY KEY,
    project_id VARCHAR(36) REFERENCES projects(project_id) ON DELETE CASCADE,
    pic_id VARCHAR(36) REFERENCES pics(pic_id),
    phase_name VARCHAR(80) NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    progress_pct INT DEFAULT 0,
    timeline_status VARCHAR(30) DEFAULT 'On Track'
);

-- 4. Tasks (dari sheet: To Do List RPA)
CREATE TABLE tasks (
    task_id VARCHAR(36) PRIMARY KEY,
    project_id VARCHAR(36) REFERENCES projects(project_id) ON DELETE CASCADE,
    timeline_id VARCHAR(36) REFERENCES project_timelines(timeline_id) ON DELETE SET NULL,
    pic_id VARCHAR(36) REFERENCES pics(pic_id),
    task_title VARCHAR(255) NOT NULL,
    priority VARCHAR(20) DEFAULT 'Medium',
    start_date DATE,
    due_date DATE,
    progress_pct INT DEFAULT 0,
    status VARCHAR(30) DEFAULT 'To Do', -- 'To Do', 'In Progress', 'Blocked', 'Done'
    blocker_notes TEXT,
    manual_web_override BOOLEAN DEFAULT FALSE
);

-- 5. Infrastructure Servers (dari sheet: IP RPA)
CREATE TABLE servers (
    server_id VARCHAR(36) PRIMARY KEY,
    ip_address VARCHAR(45) UNIQUE NOT NULL,
    hostname VARCHAR(100) NOT NULL,
    environment VARCHAR(30) NOT NULL, -- 'Production', 'SIT/UAT', 'Development'
    os_version VARCHAR(80),
    cpu_cores INT,
    ram_gb INT,
    storage_gb INT,
    status VARCHAR(20) DEFAULT 'Active'
);

-- 6. Licenses (dari sheet: IP RPA)
CREATE TABLE licenses (
    license_id VARCHAR(36) PRIMARY KEY,
    license_code VARCHAR(100) UNIQUE NOT NULL,
    vendor VARCHAR(60),
    license_type VARCHAR(40), -- 'Unattended', 'Attended', 'Studio', 'Orchestrator'
    expiry_date DATE NOT NULL,
    server_id VARCHAR(36) REFERENCES servers(server_id) ON DELETE SET NULL
);

-- 7. Robots & Schedulers (dari sheet: Manage Robot)
CREATE TABLE robots (
    robot_id VARCHAR(36) PRIMARY KEY,
    robot_name VARCHAR(120) NOT NULL,
    project_id VARCHAR(36) REFERENCES projects(project_id) ON DELETE CASCADE,
    server_id VARCHAR(36) REFERENCES servers(server_id),
    license_id VARCHAR(36) REFERENCES licenses(license_id),
    schedule_frequency VARCHAR(30),
    start_time TIME,
    duration_minutes INT DEFAULT 30,
    active_days JSONB DEFAULT '["MON","TUE","WED","THU","FRI"]',
    operational_status VARCHAR(30) DEFAULT 'Active'
);

-- 8. Audit Logs
CREATE TABLE audit_logs (
    log_id BIGSERIAL PRIMARY KEY,
    entity_type VARCHAR(50) NOT NULL,
    entity_id VARCHAR(36) NOT NULL,
    action VARCHAR(20) NOT NULL, -- 'CREATE', 'UPDATE', 'DELETE', 'EXCEL_SYNC'
    changed_by VARCHAR(36) REFERENCES pics(pic_id),
    diff_payload JSONB,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

## 3. Aturan Sanitasi Data Saat Migrasi Excel
1. **Unmerge & Forward-Fill:** Sel yang digabung (*merged cells*) pada kolom `Project Name` atau `PIC` di Excel wajib di-*unmerge* dan diisi turun (*forward-fill*) sebelum dipetakan ke `Foreign Key`.
2. **Standarisasi Tanggal:** Mengonversi seluruh variasi tanggal Excel (serial number Excel, `DD/MM/YYYY`, `DD-MMM-YY`) menjadi format ISO-8601 (`YYYY-MM-DD`).
3. **Referential Integrity Guard:** Urutan eksekusi migrasi wajib mengikuti hierarki dependensi:
   `pics` $\rightarrow$ `servers` $\rightarrow$ `licenses` $\rightarrow$ `projects` $\rightarrow$ `project_timelines` $\rightarrow$ `tasks` $\rightarrow$ `robots`.