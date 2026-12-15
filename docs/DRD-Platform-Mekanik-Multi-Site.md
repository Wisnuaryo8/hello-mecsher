# Design Requirement Document — Prototype Website Dukungan Breakdown Alat Berat Komatsu (Remote-First, Multi-Site)

**Nama kerja:** Project MEKA *(placeholder — ganti dengan nama produk final)*

| Atribut | Keterangan |
|---|---|
| Jenis dokumen | Design Requirement Document (DRD) |
| Versi | 0.3 — Draf untuk review |
| Tanggal | 15 Desember 2026 |
| Tahap | **Prototype website** |
| Pemilik | [Product Owner] |
| Reviewer | [Tech Lead], [Service Operations Manager], [Technical Manager / Kepala Mekanik], [K3 / HSE] |
| Status | Draf |

**Riwayat revisi**

| Versi | Tanggal | Perubahan |
|---|---|---|
| 0.1 | 15-12-2026 | Draf awal (model reservasi bengkel umum) |
| 0.2 | 15-12-2026 | Fokus ke alat berat B2B, mekanik in-house bersertifikat, dukungan remote-first (chat & video call), dispatch on-site bila perlu |
| 0.3 | 15-12-2026 | Cakupan menjadi **prototype website**; **khusus unit Komatsu**; layanan **gratis untuk unit dengan Garansi Plus** (alur komersial, rate card, PO, dan penagihan dihapus); level sertifikasi dan jam layanan 24/7 dibuat sebagai placeholder yang dapat dikonfigurasi |

> **Cara membaca dokumen ini.** Nilai di dalam `[kurung siku]` adalah placeholder. Angka SLA dan batas waktu adalah **nilai awal** yang dapat diubah di pengaturan (lihat [Bagian 20](#20-parameter-yang-dapat-dikonfigurasi)). Prioritas kebutuhan: **M** = wajib ada di prototype, **S** = dikerjakan bila waktu cukup, **C** = setelah prototype.

---

## Daftar Isi

1. [Ringkasan Eksekutif](#1-ringkasan-eksekutif)
2. [Latar Belakang dan Tujuan Prototype](#2-latar-belakang-dan-tujuan-prototype)
3. [Ruang Lingkup Prototype](#3-ruang-lingkup-prototype)
4. [Asumsi dan Batasan](#4-asumsi-dan-batasan)
5. [Glosarium](#5-glosarium)
6. [Peran Pengguna dan Struktur Multi-Site](#6-peran-pengguna-dan-struktur-multi-site)
7. [Model Layanan Bertingkat](#7-model-layanan-bertingkat)
8. [Aturan Bisnis Inti](#8-aturan-bisnis-inti)
9. [Alur Approval](#9-alur-approval)
10. [Interface 1: Portal Klien](#10-interface-1-portal-klien)
11. [Interface 2: Portal Mekanik Spesialis](#11-interface-2-portal-mekanik-spesialis)
12. [Interface 3: Dashboard Admin](#12-interface-3-dashboard-admin)
13. [Chat dan Video Call (Meet Mechanic)](#13-chat-dan-video-call-meet-mechanic)
14. [Notifikasi](#14-notifikasi)
15. [Matriks Hak Akses (RBAC)](#15-matriks-hak-akses-rbac)
16. [Kebutuhan Non-Fungsional](#16-kebutuhan-non-fungsional)
17. [Arsitektur dan Teknologi](#17-arsitektur-dan-teknologi)
18. [Model Data](#18-model-data)
19. [Desain API](#19-desain-api)
20. [Parameter yang Dapat Dikonfigurasi](#20-parameter-yang-dapat-dikonfigurasi)
21. [Kriteria Keberhasilan Prototype dan KPI](#21-kriteria-keberhasilan-prototype-dan-kpi)
22. [Roadmap](#22-roadmap)
23. [Risiko dan Mitigasi](#23-risiko-dan-mitigasi)
24. [Keputusan dan Pertanyaan Terbuka](#24-keputusan-dan-pertanyaan-terbuka)
- [Lampiran A: Skrip Demo End-to-End](#lampiran-a-skrip-demo-end-to-end)
- [Lampiran B: Data Demo](#lampiran-b-data-demo)
- [Lampiran C: Contoh Acceptance Criteria](#lampiran-c-contoh-acceptance-criteria)
- [Lampiran D: Struktur Repository](#lampiran-d-struktur-repository)

---

## 1. Ringkasan Eksekutif

Saat alat berat Komatsu milik klien (excavator PC, dump truck HD/HM, dozer D, wheel loader WA, motor grader GD) bermasalah di lokasi tambang atau proyek, setiap jam unit berhenti berarti produksi hilang. Banyak masalah sebenarnya bisa diselesaikan oleh **mekanik klien/mitra sendiri** bila mendapat arahan yang tepat, tanpa menunggu spesialis datang.

Project MEKA adalah platform **dukungan breakdown remote-first** yang menghubungkan mekanik klien/mitra di lapangan dengan **mekanik spesialis in-house** kita yang bersertifikat standar perusahaan, tersebar di beberapa **service site** (mis. Balikpapan, Samarinda, Jakarta). Layanan **gratis untuk unit yang dibeli dengan Garansi Plus**.

Dokumen ini mendefinisikan **prototype website**: tujuannya memvalidasi alur layanan, menguji video call dari lapangan, dan mendemokannya ke stakeholder sebelum membangun versi produksi.

**Prinsip layanan:** *bantu secepat mungkin dari jarak jauh; datang ke lokasi hanya bila memang perlu.*

| Tier | Bentuk bantuan | Kapan |
|---|---|---|
| **L0** | Panduan swalayan (knowledge base, kode error) | Saat menunggu spesialis merespons |
| **L1** | Chat dengan spesialis (teks, foto, video, voice note) | Triase awal, instruksi sederhana |
| **L2** | **Meet Mechanic** — video call live dengan langkah terpandu | Spesialis perlu melihat langsung dan memandu perbaikan |
| **L3** | Dispatch spesialis on-site | Kerusakan berat, tidak aman dipandu remote, atau butuh tools/komponen khusus |

**Tiga interface (semuanya website responsif):**

| # | Interface | Pengguna | Perangkat utama |
|---|---|---|---|
| 1 | **Portal Klien** | Mekanik klien/mitra, PIC/Supervisor klien | HP di lapangan (browser) + desktop untuk PIC |
| 2 | **Portal Mekanik Spesialis** | Mekanik spesialis in-house | Desktop/laptop untuk remote, HP saat on-site |
| 3 | **Dashboard Admin** | Service Coordinator, Site Manager, Technical Lead, Super Admin | Desktop |

**Keputusan desain utama**

1. **Bantuan tidak pernah tertahan approval.** Melapor, chat, dan video call tidak butuh persetujuan; karena layanan Garansi Plus gratis, tidak ada approval biaya.
2. **Prioritas berbasis dampak (P1–P4) dengan timer SLA**, jam layanan dapat diatur per service site (jam kerja atau 24/7).
3. **Remote memakai pool spesialis nasional berbasis kompetensi**; on-site memakai service site terdekat.
4. **Gerbang keselamatan** sebelum arahan kerja fisik, dan daftar pekerjaan yang **wajib on-site**.
5. **Kompetensi sebagai gerbang sistem:** spesialis hanya ditawari kasus sesuai model family Komatsu dan sistem yang sertifikatnya aktif.
6. **Setiap kasus menjadi pengetahuan** melalui diagnosis terstruktur dan artikel knowledge base yang direview.
7. **Stack prototype:** Next.js + TypeScript (frontend), **NestJS** (backend, TypeScript), PostgreSQL, WebRTC untuk video. Pilihan backend untuk produksi dievaluasi ulang setelah prototype (lihat [17.3](#173-backend-untuk-prototype-dan-produksi)).

---

## 2. Latar Belakang dan Tujuan Prototype

### 2.1 Masalah

- Unit yang breakdown menunggu lama karena spesialis harus menempuh perjalanan jauh ke lokasi tambang/proyek.
- Banyak kunjungan ternyata untuk masalah yang bisa ditangani mekanik klien dengan arahan yang tepat (konektor, sensor, filter, setelan, prosedur reset, pembacaan kode error).
- Komunikasi via telepon/WhatsApp pribadi tidak tercatat: tidak ada riwayat diagnosis per unit dan SLA tidak terukur.
- Service site tidak punya visibilitas real-time spesialis mana yang tersedia dan kompeten.

### 2.2 Tujuan prototype

| ID | Tujuan | Cara membuktikan |
|---|---|---|
| T1 | Membuktikan alur end-to-end dapat dipakai | Skrip demo Lampiran A berjalan tanpa bantuan developer |
| T2 | Membuktikan pelaporan cepat di lapangan | Mekanik klien melapor ≤ 60 detik lewat scan QR di HP |
| T3 | Menguji video call dari lokasi unit | Uji di minimal satu site klien dengan koneksi nyata; hasil kualitas dicatat |
| T4 | Mendapat masukan pengguna nyata | Spesialis, coordinator, dan mekanik klien mencoba dan memberi skor kegunaan |
| T5 | Menjawab keputusan untuk produksi | Level sertifikasi, jam layanan 24/7, vendor video, dan backend produksi diputuskan dengan data dari prototype |

### 2.3 Nilai bisnis (untuk produksi)

Setiap kasus yang **selesai remote** menghindari waktu tunggu kedatangan spesialis dan biaya mobilisasi:

```text
Nilai per kasus ≈ (Jam tunggu kedatangan yang dihindari × Biaya downtime unit per jam)
                + Biaya mobilisasi yang dihindari (transport, akomodasi, jam perjalanan spesialis)
```

Bagi perusahaan, nilai ini memperkuat produk **Garansi Plus**: klien mendapat respons lebih cepat, dan biaya layanan garansi turun karena kunjungan berkurang.

---

## 3. Ruang Lingkup Prototype

| Area | Masuk prototype | Setelah prototype |
|---|---|---|
| Interface | 3 website responsif (Portal Klien, Portal Mekanik, Dashboard Admin), dapat dipasang sebagai PWA | Aplikasi mobile native bila diperlukan |
| Unit | Komatsu saja; master unit + Garansi Plus + stiker QR | Brand lain (model data sudah disiapkan) |
| Pelaporan kasus | Scan QR via kamera browser, wizard lapor, foto/video | Kasus otomatis dari alarm KOMTRAX |
| Prioritas & SLA | Prioritas otomatis, timer SLA, jam layanan per service site (jam kerja/24/7) | Kalender libur, SLA per klien |
| Matching | Berdasarkan kompetensi, ketersediaan, beban | Optimasi lanjutan |
| Chat | Teks, foto, video rekaman, dokumen, kartu terstruktur | Voice note, terjemahan otomatis |
| Video call | 1:1 sampai 4 peserta, mode hemat data (audio + snapshot), snapshot & anotasi | Rekaman sesi, berbagi layar, ringkasan otomatis |
| Keselamatan | Checklist keselamatan, tingkat risiko langkah, daftar wajib on-site, stop work | — |
| On-site | Rekomendasi, approval internal, konfirmasi akses klien, status dispatch, berita acara | Standby dispatch otomatis, logistik lengkap |
| Knowledge base | Draf dari kasus, review, publish, pencarian sederhana | Pustaka kode error lengkap, saran otomatis |
| Notifikasi | In-app (dengan bunyi), Web Push, email | SMS, panggilan otomatis, WhatsApp |
| Laporan | Papan kasus live, laporan dasar, laporan layanan per kasus | Analitik keandalan, laporan bulanan klien |
| Komersial | **Tidak ada** — layanan gratis untuk unit Garansi Plus | Aturan untuk unit tanpa Garansi Plus |
| Mode demo | Data demo, reset data, timer SLA dipercepat, akun demo per peran | — |

---

## 4. Asumsi dan Batasan

| ID | Asumsi | Catatan |
|---|---|---|
| A1 | Layanan **khusus alat berat Komatsu**. Model family awal: PC (excavator), HD (rigid dump truck), HM (articulated dump truck), D (dozer), WA (wheel loader), GD (motor grader). | Unit electric drive (mis. 830E/930E) ditandai khusus karena tegangan tinggi |
| A2 | Mekanik spesialis adalah **karyawan in-house** bersertifikat standar perusahaan. | Level sertifikasi memakai placeholder L1–L4 sampai standar ditetapkan |
| A3 | Klien adalah **perusahaan** pemilik/kontraktor unit. Pengguna klien didaftarkan, tidak ada pendaftaran publik. | — |
| A4 | Layanan **gratis untuk unit dengan Garansi Plus aktif**. | Aturan untuk unit di luar Garansi Plus belum ditentukan (8.6) |
| A5 | Jam layanan (jam kerja atau 24/7) **belum diputuskan**; prototype mendukung keduanya lewat pengaturan per service site. | — |
| A6 | Prototype memakai **data demo**. Bila diuji dengan data nyata di pilot, terapkan dasar pelindungan data pribadi (NFR). | — |
| A7 | Konektivitas di lokasi unit bervariasi dan bisa sangat lemah. | Video wajib punya mode hemat data |
| A8 | Site bisa berada di zona waktu berbeda (WIB/WITA/WIT). Balikpapan = WITA (UTC+8, `Asia/Makassar`). | — |
| A9 | Bahasa prototype: Bahasa Indonesia. | English setelah prototype |

---

## 5. Glosarium

| Istilah | Definisi |
|---|---|
| **Service Site** | Cabang layanan perusahaan kita yang memiliki mekanik spesialis dan coordinator. |
| **Klien (tenant)** | Perusahaan pemilik/kontraktor unit Komatsu. |
| **Site Klien** | Lokasi operasi klien (tambang, pit, proyek, workshop) tempat unit berada. |
| **Unit** | Satu alat berat, diidentifikasi dengan kode unit klien (mis. `EX-05`), model Komatsu, dan nomor seri. |
| **Model family** | Kelompok model Komatsu: PC, HD, HM, D, WA, GD, electric drive. |
| **Garansi Plus** | Produk garansi tambahan dari perusahaan yang menyertai pembelian unit; unit dengan Garansi Plus aktif mendapat layanan platform tanpa biaya. |
| **HM (Hour Meter)** | Jam operasi unit. |
| **Kasus** | Laporan masalah pada satu unit, dari dilaporkan sampai ditutup. |
| **Prioritas P1–P4** | Tingkat urgensi kasus berdasarkan status unit, kekritisan unit, dan risiko keselamatan. |
| **Meet Mechanic** | Fitur video call antara spesialis dan klien. |
| **Langkah terpandu** | Instruksi terstruktur dari spesialis (mis. "ukur tegangan di titik X, nilai acuan …") yang dikonfirmasi klien beserta hasilnya. |
| **Dispatch** | Penugasan spesialis untuk datang ke lokasi unit. |
| **RFU (Ready For Use)** | Konfirmasi bahwa unit siap beroperasi kembali. |
| **MTTR** | Mean Time To Repair — rata-rata waktu dari lapor sampai unit siap operasi. |
| **LOTO** | Lock Out Tag Out — prosedur isolasi energi sebelum pekerjaan perawatan. |
| **JSA / PTW** | Job Safety Analysis / Permit To Work sesuai prosedur K3 site klien. |
| **On-call** | Jadwal siaga spesialis untuk kasus mendesak. |
| **Matriks kompetensi** | Data sertifikasi spesialis per model family × sistem × level, dengan masa berlaku. |
| **KOMTRAX** | Sistem telematika Komatsu; kandidat integrasi setelah prototype. |

---

## 6. Peran Pengguna dan Struktur Multi-Site

### 6.1 Struktur organisasi

```mermaid
flowchart LR
    subgraph Internal["Perusahaan kita"]
        HQ["HQ"] --> SS1["Service Site Balikpapan"]
        HQ --> SS2["Service Site Samarinda"]
        HQ --> SS3["Service Site Jakarta"]
        SS1 --> SP1["Spesialis dan coordinator"]
    end
    subgraph Klien["Klien (tenant)"]
        C1["PT Klien A"] --> CS1["Site Tambang A1"]
        C1 --> CS2["Site Tambang A2"]
        CS1 --> U1["Unit Komatsu: EX-05 PC2000, DT-101 HD785, DZ-03 D375A"]
    end
    SS1 -.->|"Service site utama (on-site)"| CS1
    SS2 -.->|"Service site cadangan"| CS1
    SP1 ==>|"Remote: pool nasional berbasis kompetensi"| U1
```

### 6.2 Peran di prototype

| Peran | Interface | Tanggung jawab | Cakupan data |
|---|---|---|---|
| **Mekanik Klien / Mitra** | Portal Klien | Melapor kasus, chat & video call, menjalankan langkah terpandu, konfirmasi RFU | Unit di site yang ditugaskan |
| **PIC / Supervisor Klien** | Portal Klien | Memantau kasus & unit, konfirmasi jadwal dan akses kunjungan, konfirmasi RFU, mengelola akun mekanik klien/mitra | Site klien yang ditugaskan |
| **Mekanik Spesialis** | Portal Mekanik | Menangani kasus remote, merekomendasikan on-site, mengerjakan on-site, menyusun draf KB | Kasus yang ditugaskan + KB |
| **Technical Lead** | Portal Mekanik + Dashboard Admin | Second opinion, review KB, mengelola daftar wajib on-site & checklist keselamatan | Teknis (nasional) |
| **Service Coordinator** | Dashboard Admin | Triase, penugasan, roster on-call, persiapan dispatch | Site klien yang di-cover service site-nya |
| **Site Manager** | Dashboard Admin | Approval dispatch lintas site atau berat sumber daya, eskalasi SLA | Service site sendiri |
| **Super Admin** | Dashboard Admin | Master data (site, klien, unit, Garansi Plus, mekanik, kompetensi), pengguna, pengaturan, mode demo | Semua |

> Peran Admin Klien, Operator, Commercial, dan Finance dari v0.2 **tidak dipakai di prototype**. Fungsi Admin Klien dijalankan oleh PIC Klien.

### 6.3 Aturan multi-site

| ID | Aturan |
|---|---|
| MS-01 | Setiap spesialis memiliki tepat **satu home service site**. |
| MS-02 | **Remote** memakai **pool spesialis nasional** — spesialis dari service site mana pun dapat menangani kasus remote; preferensi ke spesialis dari service site yang meng-cover site klien. |
| MS-03 | **On-site** diambil dari service site utama site klien; bila tidak tersedia → service site cadangan → service site lain (approval Site Manager, AP-08). |
| MS-04 | Setiap site klien memiliki: service site utama & cadangan, zona perjalanan (A/B/C), persyaratan akses (induksi, MCU, APD, izin masuk), kebijakan kamera, kontak ERT, zona waktu. |
| MS-05 | Data klien terisolasi per tenant; klien tidak pernah melihat data klien lain. |
| MS-06 | Service Coordinator melihat kasus dari site klien yang di-cover service site-nya, serta kasus yang ditangani spesialis dari service site-nya. |
| MS-07 | Waktu disimpan dalam UTC dan ditampilkan dalam zona waktu site klien. |

---

## 7. Model Layanan Bertingkat

### 7.1 Tier layanan

| Tier | Nama | Cara | Ditangani oleh | Hasil yang diharapkan |
|---|---|---|---|---|
| **L0** | Swalayan | Saran artikel KB berdasarkan model, gejala, dan kode error | Mekanik klien | Masalah sederhana selesai tanpa menunggu |
| **L1** | Chat triase | Chat teks, foto, video rekaman, dokumen | Spesialis | Klarifikasi cepat, instruksi sederhana, keputusan langkah berikutnya |
| **L2** | Remote guidance (Meet Mechanic) | Video call live, snapshot beranotasi, langkah terpandu dengan nilai acuan | Spesialis (+ second opinion) | Mekanik klien memperbaiki di bawah arahan spesialis |
| **L3** | On-site dispatch | Spesialis datang ke lokasi unit | Tim spesialis | Perbaikan berat atau pekerjaan yang tidak aman dipandu remote |

### 7.2 Alur penanganan kasus

```mermaid
flowchart TD
    A["Unit Komatsu bermasalah di lokasi klien"] --> S{"Ada cedera, api, atau bahaya langsung?"}
    S -->|Ya| ER["Jalankan prosedur darurat site klien / ERT. Aplikasi hanya menampilkan kontak dan mencatat"]
    S -->|Tidak| B["Lapor kasus: scan QR unit, gejala, kode error, HM, foto/video"]
    B --> G["Cek Garansi Plus + prioritas otomatis P1-P4 + timer SLA"]
    G --> L0["L0: saran knowledge base"]
    G --> M["Matching spesialis bersertifikat sesuai model family dan sistem"]
    L0 -->|Teratasi| RFU["Unit siap operasi (RFU) - konfirmasi klien"]
    M --> L1["L1: chat triase dengan spesialis"]
    L1 -->|Teratasi| RFU
    L1 -->|"Perlu melihat langsung"| L2["L2: Meet Mechanic + langkah terpandu"]
    L1 -->|"Jelas butuh on-site"| L3["L3: dispatch spesialis on-site"]
    L2 -->|Teratasi| RFU
    L2 -->|"Tidak aman remote / tools khusus / komponen mayor / tidak ada progres"| L3
    L3 --> RFU
    RFU --> KB["Diagnosis terstruktur + kandidat artikel knowledge base"]
```

### 7.3 Kriteria eskalasi ke on-site

| ID | Kriteria | Contoh |
|---|---|---|
| E1 | Pekerjaan termasuk **daftar wajib on-site** (7.4) | Pekerjaan pada suspension cylinder, ban |
| E2 | Butuh tools atau alat diagnostik khusus yang tidak dimiliki klien | Laptop diagnostik, alat ukur khusus |
| E3 | Penggantian/overhaul komponen mayor | Engine, transmisi, final drive, pompa hidrolik utama |
| E4 | Kompetensi atau jumlah mekanik klien tidak memadai | Butuh kalibrasi atau setting lanjut |
| E5 | Tidak ada progres remote dalam batas waktu | P1: 45 menit; P2: 2 jam |
| E6 | Koneksi tidak memungkinkan remote yang efektif | Video dan audio tidak stabil berulang |
| E7 | Permintaan PIC klien | — |

**Standby dispatch P1** *(setelah prototype)*: bila kasus P1 belum menunjukkan progres pada menit ke-30, Coordinator menyiapkan dispatch secara paralel. Di prototype, sistem cukup menampilkan **pengingat** ke Coordinator.

### 7.4 Pekerjaan yang tidak boleh dipandu remote

Daftar default (final ditetapkan Technical Manager bersama tim K3, dapat diubah di Dashboard Admin):

- Pekerjaan di bawah komponen yang terangkat (boom, arm, bucket, dump body) tanpa penyangga mekanis.
- Sistem dengan energi tersimpan bertekanan tinggi (accumulator, suspension cylinder, sistem pegas rem).
- Ban dan pelek (pengisian, pelepasan, perbaikan).
- Sistem kelistrikan tegangan tinggi pada unit electric drive.
- Pekerjaan di ketinggian tanpa fasilitas akses yang memadai.
- Pengelasan/pemotongan pada komponen struktural atau dekat tangki bahan bakar/oli.

Bila spesialis menandai langkah yang diperlukan termasuk daftar ini, sistem **mengunci** pengiriman langkah fisik terkait dan membuka formulir rekomendasi on-site.

---

## 8. Aturan Bisnis Inti

### 8.1 Prioritas otomatis

Prioritas dihitung dari **status unit** yang dilaporkan dan **kekritisan unit** (A/B/C, ditetapkan per unit oleh PIC Klien atau admin).

| Status unit \ Kekritisan | A (kritis produksi) | B (penting) | C (pendukung) |
|---|---|---|---|
| **STOP** — tidak bisa beroperasi | P1 | P2 | P2 |
| **DERATE** — beroperasi terbatas | P2 | P3 | P3 |
| **RUNNING** — beroperasi dengan gejala | P3 | P3 | P4 |
| **Konsultasi** / pertanyaan teknis | P4 | P4 | P4 |

- **Bendera keselamatan/lingkungan** (kebocoran besar, overheat ekstrem, rem/kemudi tidak berfungsi) → minimal **P1**, dan aplikasi menampilkan instruksi untuk menghentikan & mengamankan unit.
- Service Coordinator dapat **menaikkan** prioritas kapan saja; **menurunkan** wajib alasan dan PIC klien diberi tahu.

### 8.2 Target SLA default

| Target | P1 Kritis | P2 Tinggi | P3 Sedang | P4 Rendah |
|---|---|---|---|---|
| Penerimaan oleh spesialis | 5 menit | 15 menit | 1 jam | 4 jam |
| Respons pertama di chat | 10 menit | 30 menit | 2 jam | 1 hari kerja |
| Video call dapat dimulai | 15 menit | 1 jam | Sesuai jadwal | Sesuai jadwal |
| Keputusan perlu on-site atau tidak | 60 menit | 4 jam | 1 hari kerja | — |
| Tiba di lokasi — Zona A (≤ 2 jam perjalanan) | 4 jam | 24 jam | Terjadwal | Terjadwal |
| Tiba di lokasi — Zona B (2–6 jam) | 10 jam | 36 jam | Terjadwal | Terjadwal |
| Tiba di lokasi — Zona C (> 6 jam / pesawat atau kapal) | 36 jam | 72 jam | Terjadwal | Terjadwal |

**Jam layanan belum diputuskan.** Prototype menyediakan pengaturan per service site:

- **Jam kerja** (default prototype, mis. 07:00–19:00 waktu site): timer SLA hanya berjalan di jam kerja; kasus di luar jam tetap bisa dilaporkan dan muncul di papan kasus dengan label "di luar jam layanan".
- **24/7**: timer SLA berjalan terus untuk P1/P2; P3/P4 tetap mengikuti jam kerja.

### 8.3 Matching spesialis

| Langkah | Aturan |
|---|---|
| 1. Syarat wajib | Kompetensi **aktif** untuk model family + sistem yang diduga (dari gejala/kode error) dengan level minimum: P1/P2 → L3; P3/P4 → L2. |
| 2. Syarat wajib | Status tersedia/on-call, dan beban di bawah batas (maks. 3 kasus chat aktif, 1 video aktif). |
| 3. Skor | Dari service site yang meng-cover site klien → pernah menangani unit ini → beban saat ini → waktu respons historis. |
| 4. Penawaran | **P1: paralel** ke 2 kandidat teratas (yang pertama menerima mendapat kasus). P2–P4: berurutan, maks. 3 kandidat. Setelah itu → antrean Service Coordinator. |
| 5. Second opinion | Spesialis dapat mengundang spesialis lain atau Technical Lead ke kasus/video kapan saja. |

### 8.4 Kompetensi dan sertifikasi

Standar level perusahaan **belum ditetapkan**. Prototype memakai **placeholder** berikut; nama dan jumlah level dapat diubah di pengaturan tanpa mengubah kode.

| Level *(placeholder)* | Sebutan | Wewenang di platform |
|---|---|---|
| L1 | Mekanik | Anggota tim on-site; tidak menangani kasus remote |
| L2 | Mekanik Senior | Kasus remote P3/P4; anggota tim on-site |
| L3 | Spesialis | Kasus remote semua prioritas pada sistem bersertifikat; memimpin tim on-site |
| L4 | Technical Expert | Second opinion, eskalasi teknis, reviewer KB |

- Dimensi matriks kompetensi: **model family Komatsu** (PC, HD, HM, D, WA, GD, electric drive) × **sistem** (engine, hidrolik, kelistrikan & elektronik, powertrain, undercarriage, brake & steering, AC/kabin) × **level**, dengan nomor sertifikat dan masa berlaku.
- Kompetensi yang kedaluwarsa otomatis nonaktif; spesialis tidak lagi ditawari kasus terkait.
- Profil kompetensi spesialis (tanpa data pribadi) tampil ke klien saat kasus ditangani.

### 8.5 Keselamatan arahan remote

| ID | Aturan |
|---|---|
| SF-01 | Sebelum langkah terpandu yang melibatkan kerja fisik, mekanik klien wajib menyelesaikan **checklist keselamatan**: unit di area aman dan rata, attachment diturunkan ke tanah, engine mati dan kunci dicabut, LOTO terpasang sesuai prosedur klien, energi tersimpan dilepas (bila relevan), roda diganjal, APD lengkap, izin kerja (PTW) berlaku. |
| SF-02 | Setiap langkah terpandu memiliki **tingkat risiko**: Inspeksi visual / Pengukuran / Kerja fisik. Langkah "Kerja fisik" tidak bisa dikirim sebelum SF-01 selesai. |
| SF-03 | Langkah fisik hanya diberikan ke **Mekanik Klien/Mitra terdaftar**. |
| SF-04 | Spesialis dan mekanik klien sama-sama memiliki **hak menghentikan pekerjaan** (*stop work*) — tombol tersedia di layar kasus dan video, tercatat. |
| SF-05 | Arahan remote bersifat **advisory**; pelaksanaan tetap di bawah izin kerja dan supervisi K3 site klien. Ketentuan ditampilkan dan disetujui saat login pertama *(teks final oleh Legal sebelum pilot)*. |
| SF-06 | Kebijakan kamera per site klien (**video diizinkan / foto saja / tanpa kamera**) dihormati otomatis. |

### 8.6 Cakupan Garansi Plus

| ID | Aturan |
|---|---|
| GP-01 | Layanan remote dan on-site **gratis** untuk unit dengan Garansi Plus aktif. Prototype tidak memiliki fitur biaya, penagihan, atau PO. |
| GP-02 | Status Garansi Plus dihitung otomatis dari tanggal berlaku (dan batas HM bila diisi). |
| GP-03 | Status ditampilkan di form lapor, ruang kerja spesialis, dan papan kasus (mis. "Garansi Plus aktif s.d. 31-03-2028"). |
| GP-04 | Unit tanpa Garansi Plus aktif tetap bisa dilaporkan, diberi label **"Di luar cakupan Garansi Plus"**, dan Coordinator menentukan tindak lanjut di luar sistem. *Aturan bisnisnya ditentukan setelah prototype.* |
| GP-05 | Data Garansi Plus diinput atau diimpor oleh Super Admin dari data penjualan. |

### 8.7 Penutupan dan reopen kasus

| ID | Aturan |
|---|---|
| CL-01 | Spesialis menutup sisi teknis dengan **diagnosis terstruktur**: sistem, komponen, akar masalah, tindakan, part (direkomendasikan/terpakai), dan tipe penyelesaian (`REMOTE_FIX`, `TEMP_FIX`, `ONSITE_FIX`, `NO_FAULT_FOUND`, `CLIENT_SELF_HANDLED`). |
| CL-02 | Mekanik atau PIC klien mengonfirmasi **RFU**. Tanpa respons dalam 48 jam → ditutup otomatis. |
| CL-03 | `TEMP_FIX` otomatis membuat kasus tindak lanjut P3 agar perbaikan permanen tidak terlupakan. |
| CL-04 | Klien dapat **reopen** dalam 7 hari bila gejala sama muncul; diutamakan ke spesialis yang sama. |
| CL-05 | Klien memberi rating 1–5 dan komentar (internal). |
| CL-06 | Setiap kasus selesai memiliki **laporan layanan** (halaman siap cetak/PDF): kronologi, diagnosis, langkah, foto, part, waktu downtime. |

### 8.8 Layanan terjadwal *(setelah prototype)*

Konsultasi video terjadwal dan layanan on-site terjadwal (inspeksi, preventive maintenance, pemeriksaan sebelum Garansi Plus berakhir) dirancang setelah alur breakdown tervalidasi.

---

## 9. Alur Approval

### 9.1 Prinsip desain approval

1. **Bantuan tidak pernah tertahan approval.** Melapor kasus, chat, dan video call tidak butuh persetujuan siapa pun.
2. **Tidak ada approval biaya** karena layanan Garansi Plus gratis. Approval yang tersisa hanya untuk **sumber daya internal** dan **akses ke site klien**.
3. **Keputusan teknis oleh yang kompeten.** Spesialis memutuskan *perlu on-site atau tidak*; Coordinator memutuskan *siapa dan kapan*; Site Manager memutuskan *sumber daya di luar kebiasaan*; PIC klien memastikan *akses ke site*.
4. **Emergency override dengan post-approval.** Untuk P1, dispatch boleh berangkat lebih dulu dan disetujui Site Manager maksimal 24 jam kemudian.
5. **Maker-checker** untuk artikel knowledge base (penulis ≠ reviewer).
6. **Setiap approval punya SLA dan eskalasi**; semua keputusan tercatat.

### 9.2 Matriks approval

| ID | Objek | Pengaju | Approver | Kondisi | SLA | Jika SLA terlewat | Di prototype |
|---|---|---|---|---|---|---|---|
| AP-01 | **Pembuatan kasus & dukungan remote** | Pengguna klien | **Tanpa approval** | Semua kasus | — | — | ✅ |
| AP-02 | Akun mekanik klien/mitra | PIC Klien | — (self-service) | PIC menyatakan peran mekanik | — | — | ✅ |
| AP-03 | Penurunan prioritas | Service Coordinator | — (wajib alasan, PIC diberi tahu) | Hanya penurunan | — | — | ✅ |
| AP-04 | Penerimaan kasus | Sistem / Coordinator | Spesialis yang ditawari | Semua kasus | P1 5 mnt, P2 15 mnt, P3 1 jam, P4 4 jam | Kandidat berikutnya → antrean Coordinator | ✅ |
| AP-05 | Dispatch on-site — internal | Spesialis (rekomendasi) | Service Coordinator (tim & jadwal) | Semua dispatch | P1 15 mnt, P2 1 jam | Eskalasi ke Site Manager | ✅ |
| AP-06 | Dispatch on-site — Site Manager | Service Coordinator | Site Manager | Spesialis lintas service site, zona C, atau tim > 2 orang | P1: post-approval ≤ 24 jam; lainnya 2 jam | Eskalasi ke Super Admin | ✅ |
| AP-07 | Konfirmasi jadwal & akses site | Sistem | PIC Klien | Semua dispatch | P1 30 mnt, P2 2 jam | Coordinator menghubungi PIC dan mencatat konfirmasi manual | ✅ |
| AP-08 | Peminjaman spesialis lintas site | Coordinator site peminjam | Site Manager site asal | On-site oleh spesialis site lain | P1 15 mnt | Eskalasi ke Super Admin | Disederhanakan (digabung AP-06) |
| AP-09 | Pekerjaan tambahan on-site | Spesialis | Service Coordinator (part & waktu); PIC diberi tahu perkiraan downtime tambahan | Temuan di luar rencana | P1 30 mnt | Eskalasi Site Manager | ✅ |
| AP-10 | RFU & berita acara | Spesialis | Mekanik/PIC Klien | Semua kasus | 48 jam | Ditutup otomatis | ✅ |
| AP-11 | Artikel knowledge base | Spesialis | Technical Lead (bukan penulis) | Publikasi & revisi | 5 hari kerja | Reminder | S |
| AP-12 | Kompetensi & sertifikasi | Technical Lead | Super Admin | Penambahan & perpanjangan | 3 hari kerja | Reminder | Disederhanakan (Super Admin input langsung) |
| AP-13 | Tukar jadwal on-call | Spesialis | Service Coordinator | Wajib ada pengganti setara | 1 hari kerja | Eskalasi Site Manager | C |
| AP-14 | Perubahan role & hak akses | Super Admin | — di prototype; four-eyes di produksi | — | — | — | Disederhanakan |

### 9.3 Siklus hidup kasus

```mermaid
stateDiagram-v2
    [*] --> NEW: Klien melapor
    NEW --> AWAITING_SPECIALIST: Prioritas otomatis, penawaran ke spesialis
    NEW --> CANCELLED: Duplikat atau dibatalkan klien
    AWAITING_SPECIALIST --> REMOTE_ACTIVE: Spesialis menerima
    AWAITING_SPECIALIST --> COORDINATOR_QUEUE: Semua kandidat menolak atau timeout
    COORDINATOR_QUEUE --> REMOTE_ACTIVE: Coordinator assign manual
    REMOTE_ACTIVE --> WAITING_CLIENT: Menunggu info atau tindakan klien
    WAITING_CLIENT --> REMOTE_ACTIVE: Klien merespons
    REMOTE_ACTIVE --> AWAITING_CONFIRMATION: Selesai remote, perbaikan sementara, atau tidak ada kerusakan
    REMOTE_ACTIVE --> ONSITE_PROPOSED: Spesialis merekomendasikan on-site
    ONSITE_PROPOSED --> ONSITE_APPROVAL: Coordinator menetapkan tim dan jadwal
    ONSITE_APPROVAL --> ONSITE_SCHEDULED: Disetujui internal dan akses dikonfirmasi PIC
    ONSITE_APPROVAL --> REMOTE_ACTIVE: Kunjungan dibatalkan, lanjut remote
    ONSITE_SCHEDULED --> ONSITE_ACTIVE: Spesialis tiba di lokasi
    ONSITE_ACTIVE --> AWAITING_CONFIRMATION: Perbaikan selesai dan test run lolos
    AWAITING_CONFIRMATION --> CLOSED: Klien konfirmasi RFU atau auto-close 48 jam
    AWAITING_CONFIRMATION --> REMOTE_ACTIVE: Klien menyatakan belum beres
    CLOSED --> REOPENED: Gejala sama muncul dalam 7 hari
    REOPENED --> REMOTE_ACTIVE: Diutamakan ke spesialis yang sama
    CLOSED --> [*]
    CANCELLED --> [*]
```

| Status | Label di Portal Klien |
|---|---|
| `NEW` | Laporan diterima |
| `AWAITING_SPECIALIST` | Mencarikan spesialis — respons dalam {SLA} |
| `COORDINATOR_QUEUE` | Coordinator sedang menugaskan spesialis |
| `REMOTE_ACTIVE` | Ditangani oleh {nama spesialis} |
| `WAITING_CLIENT` | Menunggu tindakan Anda |
| `ONSITE_PROPOSED` | Spesialis merekomendasikan kunjungan |
| `ONSITE_APPROVAL` | Kunjungan sedang dijadwalkan — mohon konfirmasi akses site |
| `ONSITE_SCHEDULED` | Spesialis dijadwalkan — ETA {waktu} |
| `ONSITE_ACTIVE` | Spesialis di lokasi |
| `AWAITING_CONFIRMATION` | Mohon konfirmasi unit siap operasi |
| `CLOSED` | Selesai |
| `REOPENED` | Dibuka kembali |
| `CANCELLED` | Dibatalkan |

Catatan: timer SLA dijeda saat `WAITING_CLIENT`; semua transisi divalidasi server dan dicatat di riwayat status.

### 9.4 Approval dispatch on-site

```mermaid
sequenceDiagram
    autonumber
    participant SP as Spesialis
    participant SC as Service Coordinator
    participant SYS as Sistem
    participant SM as Site Manager
    actor PIC as PIC Klien
    SP->>SYS: Rekomendasi on-site (diagnosis, kriteria E1-E7, skill, tools, part, durasi)
    SYS->>SC: Tugas penjadwalan dispatch
    SC->>SYS: Tetapkan tim, jadwal, dan checklist kesiapan
    opt Lintas service site, zona C, atau tim lebih dari 2 orang
        SYS->>SM: Minta approval internal
        SM-->>SYS: Setuju
        Note over SM,SYS: P1 boleh berangkat dulu, approval Site Manager maksimal 24 jam setelahnya
    end
    SYS->>PIC: Minta konfirmasi jadwal dan akses site (induksi, pendamping, izin masuk)
    alt PIC mengonfirmasi
        PIC-->>SYS: Konfirmasi + info akses
    else PIC tidak merespons dalam SLA
        SC->>SYS: Catat konfirmasi manual setelah menghubungi PIC
    end
    SYS->>SP: Dispatch dikonfirmasi
    SYS-->>PIC: Info tim, kompetensi, dan ETA
```

### 9.5 Siklus hidup dispatch

```mermaid
stateDiagram-v2
    [*] --> PROPOSED: Rekomendasi spesialis
    PROPOSED --> PENDING_APPROVAL: Tim dan jadwal ditetapkan
    PENDING_APPROVAL --> APPROVED: Internal setuju dan akses dikonfirmasi
    PENDING_APPROVAL --> CANCELLED: Dibatalkan
    APPROVED --> PREPARING: Izin akses, tools, part
    PREPARING --> CANCELLED: Masalah selesai remote sebelum berangkat
    PREPARING --> EN_ROUTE: Berangkat
    EN_ROUTE --> ON_SITE: Check-in di lokasi unit
    ON_SITE --> WORKING: JSA, izin kerja, dan LOTO terkonfirmasi
    WORKING --> WAITING: Menunggu part atau persetujuan pekerjaan tambahan
    WAITING --> WORKING: Part tiba atau disetujui
    WORKING --> TEST_RUN: Perbaikan selesai
    TEST_RUN --> WORKING: Test gagal
    TEST_RUN --> COMPLETED: Test lolos, berita acara ditandatangani klien
    COMPLETED --> [*]
    CANCELLED --> [*]
```

**Checklist kesiapan dispatch** (diisi Coordinator): anggota tim & kompetensi, kendaraan/tiket perjalanan, status induksi & izin masuk site klien per anggota, APD khusus, tools & alat diagnostik, part yang dibawa, kontak pendamping di site klien.

### 9.6 Eskalasi dan audit

- Reminder ke approver pada 50% SLA; pada 100% eskalasi ke level berikutnya dan pengaju diberi tahu.
- **P1 tanpa respons spesialis:** di prototype, bunyi peringatan berulang di browser + Web Push + email, lalu masuk antrean Coordinator. SMS dan panggilan telepon otomatis ditambahkan setelah prototype.
- Sistem menolak approval oleh pengaju yang sama (untuk KB).
- Alasan wajib untuk "Tolak", penurunan prioritas, dan emergency override.

---

## 10. Interface 1: Portal Klien

### 10.1 Prinsip UX

- **Mobile-first di browser HP:** mekanik membuka website (atau PWA yang dipasang di home screen), tanpa perlu instal aplikasi dari store.
- **Lapor breakdown ≤ 60 detik:** scan QR di unit → data unit terisi otomatis → pilih status unit & gejala → kirim. Detail lain bisa menyusul di chat.
- **Dipakai di lapangan:** tombol besar, kontras tinggi, kamera belakang sebagai default.
- **Selalu jelas siapa yang bertindak:** status kasus, nama & kompetensi spesialis, dan hitung mundur SLA selalu terlihat.
- **Keselamatan didahulukan:** info darurat (kontak ERT site) selalu terlihat di layar lapor.

### 10.2 Peta halaman

```text
Portal Klien (website responsif)
├── Login + persetujuan ketentuan arahan remote (login pertama)
├── Beranda
│   ├── Tombol besar "LAPOR KERUSAKAN" + "Scan QR Unit"
│   ├── Kasus aktif (status + timer SLA)
│   └── Info darurat site (kontak ERT)
├── Lapor Kerusakan (wizard singkat)
├── Detail Kasus
│   ├── Timeline status & SLA, status Garansi Plus
│   ├── Chat + tombol "Meet Mechanic"
│   ├── Langkah terpandu & checklist keselamatan
│   ├── Saran knowledge base
│   ├── Kunjungan: konfirmasi jadwal & akses (PIC), tim, ETA
│   └── Konfirmasi RFU, berita acara, laporan layanan, rating
├── Unit Saya (unit Komatsu per site, status Garansi Plus, riwayat kasus per unit)
├── Dashboard (PIC): kasus terbuka, downtime per unit, MTTR
├── Pengguna (PIC): akun mekanik klien & mitra
└── Notifikasi
```

### 10.3 Wizard lapor kerusakan

| Langkah | Isi | Catatan |
|---|---|---|
| 1. Unit | Scan QR stiker unit dengan kamera HP, atau pilih dari daftar | Kode unit, model Komatsu, S/N, site, status Garansi Plus terisi otomatis |
| 2. Keselamatan | "Ada cedera, api, atau bahaya langsung?" | Ya → tampilkan kontak ERT & prosedur darurat; laporan tetap bisa dikirim |
| 3. Status unit | STOP / DERATE / RUNNING / Konsultasi + bendera keselamatan/lingkungan | Menentukan prioritas (8.1) |
| 4. Gejala | Kategori gejala (pilihan) + deskripsi + kode error dari monitor + HM | Kode error memicu saran KB |
| 5. Bukti | Foto, video, rekaman suara mesin (maks. 10 file) | Dikompresi di browser sebelum upload |
| 6. Kirim | Ringkasan + prioritas + target SLA + status Garansi Plus | Di luar Garansi Plus → label GP-04 |

### 10.4 Daftar kebutuhan

| ID | Kebutuhan | Prioritas | Catatan |
|---|---|---|---|
| FR-K-01 | Login akun undangan (email + password); persetujuan ketentuan arahan remote saat login pertama | M | |
| FR-K-02 | Daftar unit Komatsu per site: kode unit, model, S/N, HM, kekritisan, status Garansi Plus, riwayat kasus | M | |
| FR-K-03 | Scan QR stiker unit via kamera browser untuk membuka form lapor yang terisi otomatis | M | Butuh HTTPS |
| FR-K-04 | Wizard lapor kerusakan (10.3) | M | |
| FR-K-05 | Info darurat site (kontak ERT) selalu terlihat | M | Tidak menggantikan prosedur darurat |
| FR-K-06 | Saran artikel KB berdasarkan model, gejala, dan kode error | S | |
| FR-K-07 | Status kasus real-time, nama & kompetensi spesialis, hitung mundur SLA | M | |
| FR-K-08 | Chat kasus (13.1) | M | |
| FR-K-09 | Video call Meet Mechanic (13.2) | M | |
| FR-K-10 | Checklist keselamatan; menjalankan dan melaporkan hasil langkah terpandu | M | SF-01 s.d. SF-03 |
| FR-K-11 | Tombol stop work | M | SF-04 |
| FR-K-12 | PIC: konfirmasi jadwal & akses kunjungan | M | AP-07 |
| FR-K-13 | Pantau kunjungan: tim, kompetensi, ETA | M | |
| FR-K-14 | Konfirmasi RFU, tanda tangan berita acara digital, rating | M | AP-10 |
| FR-K-15 | Laporan layanan per kasus (halaman siap cetak/PDF) | S | CL-06 |
| FR-K-16 | Dashboard PIC: kasus terbuka, downtime per unit, MTTR | S | |
| FR-K-17 | PIC: kelola akun mekanik klien/mitra (cakupan site) | S | |
| FR-K-18 | Reopen kasus dalam 7 hari | S | CL-04 |
| FR-K-19 | PWA (pasang di home screen) + Web Push | S | Di iOS, Web Push hanya untuk PWA yang dipasang di home screen |
| FR-K-20 | Draf laporan tersimpan di browser bila sinyal hilang, dikirim saat online | S | Antrean offline penuh: C |
| FR-K-21 | Jadwalkan layanan/konsultasi | C | 8.8 |
| FR-K-22 | Kasus otomatis dari alarm KOMTRAX | C | |

---

## 11. Interface 2: Portal Mekanik Spesialis

### 11.1 Prinsip UX

- **Dua tampilan dari satu website:** *Remote Console* (desktop/laptop — video berdampingan dengan data unit, KB, dan langkah terpandu) dan *Mode Lapangan* (HP saat on-site).
- **Semua konteks di satu layar kasus:** data unit, status Garansi Plus, riwayat kasus unit, kode error, artikel KB terkait.
- **Diagnosis terstruktur, bukan sekadar catatan bebas** — supaya data bisa dianalisis dan menjadi KB.
- **Penawaran P1 tidak boleh terlewat:** bunyi berulang di browser sampai dibuka, plus Web Push dan email.

### 11.2 Peta halaman

```text
Portal Mekanik Spesialis (website responsif)
├── Login
├── Beranda
│   ├── Status: Tersedia / Sibuk / On-call / Offline
│   ├── Penawaran kasus (hitung mundur SLA)
│   └── Kasus aktif saya (remote & on-site)
├── Ruang Kerja Kasus (Remote Console)
│   ├── Unit, Garansi Plus, riwayat kasus unit, kode error
│   ├── Chat (klien) + catatan internal
│   ├── Meet Mechanic: video, snapshot & anotasi, undang second opinion
│   ├── Langkah terpandu (kirim, pantau hasil)
│   ├── KB terkait
│   ├── Diagnosis & penyelesaian
│   └── Rekomendasi on-site
├── Mode Lapangan (dispatch)
│   ├── Checklist kesiapan & navigasi (tautan peta)
│   ├── Check-in lokasi, konfirmasi JSA/PTW & LOTO
│   ├── Foto sebelum/sesudah, part, pekerjaan tambahan
│   └── Test run, berita acara, laporan layanan
├── Kompetensi Saya
└── Draf Artikel KB
```

### 11.3 Daftar kebutuhan

| ID | Kebutuhan | Prioritas | Catatan |
|---|---|---|---|
| FR-M-01 | Login (akun dibuat Super Admin) | M | SSO internal: C |
| FR-M-02 | Status ketersediaan & on-call | M | |
| FR-M-03 | Penawaran kasus real-time dengan hitung mundur SLA; bunyi berulang untuk P1 | M | |
| FR-M-04 | Terima/tolak kasus (alasan wajib); batas kasus bersamaan | M | 8.3 |
| FR-M-05 | Ruang kerja kasus: unit, Garansi Plus, riwayat, kode error, data dari klien | M | |
| FR-M-06 | Chat dengan klien | M | 13.1 |
| FR-M-07 | Catatan internal (tidak terlihat klien) | S | |
| FR-M-08 | Memulai/menerima video call | M | 13.2 |
| FR-M-09 | Snapshot & anotasi saat video | S | |
| FR-M-10 | Undang spesialis lain / Technical Lead sebagai second opinion | S | |
| FR-M-11 | Langkah terpandu: instruksi, nilai acuan, tingkat risiko; klien mengisi hasil | M | SF-02 |
| FR-M-12 | Penanda "wajib on-site" yang mengunci langkah fisik terkait | M | 7.4 |
| FR-M-13 | Pencarian KB | S | |
| FR-M-14 | Form diagnosis & penyelesaian terstruktur | M | CL-01 |
| FR-M-15 | Rekomendasi on-site (kriteria E1–E7, skill, tools, part, durasi) | M | 9.4 |
| FR-M-16 | Mode lapangan: check-in dengan lokasi browser, konfirmasi JSA/PTW & LOTO, foto, pekerjaan tambahan, test run | M | 9.5 |
| FR-M-17 | Berita acara digital & laporan layanan | M | CL-06 |
| FR-M-18 | Draf artikel KB dari kasus | S | AP-11 |
| FR-M-19 | Kompetensi & masa berlaku sertifikat saya | S | |
| FR-M-20 | Berbagi layar saat video | C | |
| FR-M-21 | Rekaman sesi & ringkasan otomatis | C | |
| FR-M-22 | Performa pribadi & tukar jadwal on-call | C | |

---

## 12. Interface 3: Dashboard Admin

### 12.1 Prinsip UX

- **Satu layar untuk yang mendesak:** papan kasus live diurutkan prioritas dan sisa SLA; warna berubah saat mendekati/melewati SLA.
- **Real-time** tanpa refresh; desktop-first dengan filter dan pencarian.
- **Menu dan data menyesuaikan peran dan service site.**

### 12.2 Menu dan visibilitas per peran

Legenda: ✅ kelola · 👁 lihat saja · — tidak ada akses

| Menu | Service Coordinator | Site Manager | Technical Lead | Super Admin |
|---|---|---|---|---|
| Papan Kasus Live | ✅ | ✅ | 👁 | ✅ |
| Ketersediaan & Roster Spesialis | ✅ | ✅ | 👁 | ✅ |
| Dispatch | ✅ | ✅ | 👁 | ✅ |
| Approval Inbox | ✅ | ✅ | ✅ KB | ✅ |
| Service Site, Klien & Site Klien | 👁 | 👁 | — | ✅ |
| Unit Komatsu & Garansi Plus | 👁 | 👁 | 👁 | ✅ |
| Mekanik & Kompetensi | 👁 | 👁 | ✅ | ✅ |
| Knowledge Base | 👁 | 👁 | ✅ | ✅ |
| Daftar Wajib On-site & Checklist Keselamatan | 👁 | 👁 | ✅ | ✅ |
| Laporan | ✅ site | ✅ site | ✅ teknis | ✅ |
| Pengaturan (SLA, jam layanan, parameter) | — | ✅ site sendiri | — | ✅ |
| Pengguna & Role | — | — | — | ✅ |
| Audit Log | 👁 site | 👁 site | — | ✅ |
| Mode Demo | — | — | — | ✅ |

### 12.3 Daftar kebutuhan

| ID | Kebutuhan | Prioritas | Catatan |
|---|---|---|---|
| FR-A-01 | Papan kasus live: prioritas, status, sisa SLA, spesialis, klien/site, Garansi Plus | M | |
| FR-A-02 | Triase manual: ubah prioritas (dengan alasan), assign/reassign | M | AP-03 |
| FR-A-03 | Papan ketersediaan spesialis: status, beban, kompetensi | M | |
| FR-A-04 | Roster on-call sederhana (kalender mingguan per service site) | M | |
| FR-A-05 | Deteksi celah roster (tidak ada spesialis kompeten on-call untuk model family/sistem tertentu) | S | |
| FR-A-06 | Dispatch: tim, jadwal, checklist kesiapan, status | M | 9.5 |
| FR-A-07 | Approval Inbox dengan SLA dan riwayat | M | 9.2 |
| FR-A-08 | Master service site (zona waktu, jam layanan) | M | |
| FR-A-09 | Master klien & site klien (zona perjalanan, persyaratan akses, kebijakan kamera, ERT, service site utama/cadangan) | M | MS-04 |
| FR-A-10 | Master unit Komatsu (impor CSV, kekritisan) + data Garansi Plus + cetak stiker QR | M | GP-05 |
| FR-A-11 | Master mekanik & matriks kompetensi | M | 8.4 |
| FR-A-12 | Daftar wajib on-site & template checklist keselamatan | M | 7.4, SF-01 |
| FR-A-13 | Knowledge base: review, publish, versi | S | AP-11 |
| FR-A-14 | Laporan dasar: jumlah kasus per prioritas, tingkat selesai remote, waktu respons, MTTR, kepatuhan SLA | S | |
| FR-A-15 | Buat kasus atas nama klien (mis. via telepon) | S | |
| FR-A-16 | Pengguna & role | M | |
| FR-A-17 | Audit log (lihat & filter) | S | |
| FR-A-18 | **Mode demo:** reset data demo, percepat timer SLA (mis. 10×), pindah cepat antar akun demo per peran | M | Hanya untuk lingkungan prototype |
| FR-A-19 | Peta operasional & pustaka dokumen teknis | C | |

---

## 13. Chat dan Video Call (Meet Mechanic)

### 13.1 Chat

| Jenis percakapan | Peserta | Dibuka | Ditutup |
|---|---|---|---|
| **Chat kasus** | Pelapor, mekanik klien/mitra terkait, PIC (opsional), spesialis, second opinion, Coordinator | Saat kasus dibuat (pesan otomatis berisi ringkasan laporan) | Read-only 7 hari setelah `CLOSED` |
| **Catatan internal** | Spesialis, Technical Lead, Coordinator | Bersama kasus | Bersama kasus |

| Fitur | Prioritas |
|---|---|
| Teks, foto, video rekaman, dokumen (PDF) | M |
| Kartu terstruktur: langkah terpandu, checklist keselamatan, rekomendasi kunjungan, RFU | M |
| Indikator terkirim/dibaca dan jumlah belum dibaca | M |
| Sedang mengetik | S |
| Quick replies untuk spesialis | S |
| Voice note, terjemahan otomatis | C |

Keandalan: pesan memakai `client_msg_id` agar pengiriman ulang tidak menggandakan pesan, nomor urut per percakapan, dan sinkronisasi pesan terlewat saat tersambung kembali.

### 13.2 Video call (Meet Mechanic)

Video berjalan langsung di browser (WebRTC) — di HP mekanik klien maupun laptop spesialis.

| Fitur | Prioritas | Catatan |
|---|---|---|
| Mulai video satu ketuk dari kasus (klien atau spesialis) | M | |
| Kamera belakang default, ganti kamera | M | Senter/zoom bergantung dukungan browser |
| Hingga 4 peserta (mekanik klien, spesialis, second opinion, PIC) | M | |
| **Mode hemat data:** audio + snapshot foto resolusi tinggi | M | Prototype: tombol manual + saran otomatis saat kualitas buruk |
| Indikator kualitas koneksi; ringkasan kualitas sesi tersimpan | M | Data untuk keputusan vendor |
| Tombol stop work | M | SF-04 |
| Snapshot & anotasi (panah/lingkaran) dikirim ke klien | S | Tersimpan di kasus |
| Langkah terpandu tampil di samping video | S | |
| Berbagi layar dari Remote Console | C | |
| Rekaman sesi dengan consent | C | |

Aturan:

- Kebijakan kamera site klien (SF-06) dihormati: "foto saja" menonaktifkan video; "tanpa kamera" hanya mengizinkan audio dan chat.
- Setiap sesi tercatat di kasus: peserta, durasi, kualitas koneksi, snapshot.
- Data operasional klien bersifat rahasia; artikel KB dianonimkan (tanpa nama klien/site).

---

## 14. Notifikasi

### 14.1 Kanal di prototype

| Kanal | Penggunaan | Setelah prototype |
|---|---|---|
| In-app (real-time) + bunyi | Semua event; bunyi berulang untuk penawaran P1 | — |
| Web Push (service worker) | Event penting saat tab tidak aktif | Push aplikasi mobile |
| Email | Penawaran P1/P2 tanpa respons, permintaan approval, laporan layanan | — |
| — | — | SMS, panggilan telepon otomatis, WhatsApp |

### 14.2 Matriks event

| Event | Mekanik Klien | PIC Klien | Spesialis | Coordinator / Site Manager |
|---|---|---|---|---|
| Kasus dibuat | ✅ | ✅ (P1/P2) | — | ✅ (P1/P2) |
| Penawaran kasus | — | — | ✅ | — |
| Kasus diterima spesialis | ✅ | ✅ (P1/P2) | — | — |
| Pesan chat / permintaan video | ✅ | — | ✅ | — |
| SLA hampir/terlewat | — | ✅ (terlewat) | ✅ | ✅ |
| Kasus masuk antrean coordinator | — | — | — | ✅ |
| Rekomendasi kunjungan | ✅ | ✅ | — | ✅ |
| Permintaan konfirmasi akses site | — | ✅ | — | — |
| Permintaan approval internal | — | — | — | ✅ |
| Kunjungan berangkat / tiba | ✅ | ✅ | ✅ | ✅ |
| Minta konfirmasi RFU | ✅ | ✅ | — | — |
| Kasus ditutup + laporan layanan | ✅ | ✅ | ✅ | — |

---

## 15. Matriks Hak Akses (RBAC)

Model akses = **peran + atribut** (tenant klien, site klien, service site, kepemilikan kasus). Contoh: spesialis hanya membuka kasus yang ditugaskan kepadanya atau yang ia diundang sebagai second opinion.

| Kapabilitas | Mekanik Klien/Mitra | PIC Klien | Spesialis | Coordinator | Site Manager | Technical Lead | Super Admin |
|---|---|---|---|---|---|---|---|
| Melapor kasus | ✅ | ✅ | — | ✅ atas nama klien | — | — | ✅ |
| Chat & video kasus | ✅ peserta | ✅ peserta | ✅ ditugaskan | ✅ | 👁 | ✅ bila diundang | 👁 |
| Menerima langkah fisik | ✅ | — | — | — | — | — | — |
| Ubah prioritas | — | — | Usul | ✅ | ✅ | — | ✅ |
| Assign / reassign kasus | — | — | — | ✅ | ✅ | — | ✅ |
| Rekomendasi on-site | — | Minta | ✅ | — | — | ✅ | — |
| Menjadwalkan dispatch | — | — | — | ✅ | ✅ | — | ✅ |
| Approval internal dispatch | — | — | — | — | ✅ | — | ✅ |
| Konfirmasi akses site | — | ✅ | — | ✅ manual | — | — | — |
| Konfirmasi RFU | ✅ | ✅ | — | — | — | — | — |
| Kelola akun mekanik klien | — | ✅ | — | — | — | — | ✅ |
| Kelola unit & Garansi Plus | — | 👁 | 👁 kasus | 👁 | 👁 | 👁 | ✅ |
| Kelola roster on-call | — | — | 👁 | ✅ | ✅ | — | ✅ |
| Kelola kompetensi | — | — | 👁 milik sendiri | 👁 | 👁 | ✅ usul | ✅ |
| Publish artikel KB | — | — | Draf | — | — | ✅ review | ✅ |
| Laporan | — | ✅ armada sendiri | — | ✅ site | ✅ site | ✅ teknis | ✅ |
| Pengaturan & mode demo | — | — | — | — | ✅ site sendiri | — | ✅ |

> Akses ke data tenant atau service site lain mengembalikan **404** (bukan 403) agar keberadaan data tidak bocor — diterapkan sejak prototype karena isolasi data adalah hal yang ikut didemokan.

---

## 16. Kebutuhan Non-Fungsional

| Kategori | Prototype | Produksi (target nanti) |
|---|---|---|
| Browser | Chrome & Edge terbaru, Safari terbaru, Chrome Android, Safari iOS | + aplikasi mobile native bila diputuskan |
| HTTPS | Wajib (kamera, QR, WebRTC, Web Push hanya jalan di HTTPS) | Sama |
| Performa | Halaman utama tampil < 3 detik di 4G; pesan chat sampai < 2 detik | API p95 < 300 ms; chat p95 < 1 detik |
| Video | Tersambung di jaringan kantor dan 4G; mode audio + snapshot; **uji di minimal satu site klien** dan catat hasilnya | Adaptif; target 360p di sekitar 500 kbps, audio + snapshot di sekitar 64 kbps; TURN via TCP/TLS 443 |
| Ketersediaan | Best effort (lingkungan demo/pilot) | 99,9% untuk pelaporan, chat, dan notifikasi P1 |
| Data | Data demo; bila pilot memakai data nyata, terapkan dasar UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi (persetujuan, minimisasi data, hapus atas permintaan) | Kepatuhan penuh; data di region cloud Indonesia |
| Keamanan | HTTPS, hash password, sesi aman, RBAC, isolasi tenant di layer service | + MFA, SSO internal, Row Level Security, acuan OWASP ASVS Level 2, uji penetrasi |
| Audit | Log aksi penting (approval, ubah prioritas, assign, stop work) | Audit append-only lengkap |
| Zona waktu | UTC di penyimpanan; tampilan sesuai zona waktu site klien | Sama |
| Sinyal lemah | Draf laporan tersimpan di browser; kompresi foto/video di browser | Antrean offline penuh, upload dapat dilanjutkan |
| Usability lapangan | Target sentuh ≥ 48 px, kontras tinggi di tampilan HP | + WCAG 2.1 AA untuk Dashboard Admin |
| Observability | Log error terpusat (mis. Sentry), log server | + tracing, metrik SLA real-time, alerting |
| Bahasa | Bahasa Indonesia | + English |

---

## 17. Arsitektur dan Teknologi

### 17.1 Gambaran arsitektur prototype

```mermaid
flowchart LR
    subgraph Browser["Browser (HP dan laptop)"]
        WEB["Next.js web app<br/>Portal Klien / Portal Mekanik / Dashboard Admin"]
    end
    subgraph Server["Server prototype"]
        API["NestJS<br/>REST API + WebSocket (Socket.IO)"]
        JOB["Timer SLA dan notifikasi (pg-boss)"]
    end
    WEB -->|"HTTPS + WebSocket"| API
    API --> PG[("PostgreSQL")]
    JOB --> PG
    API --> OS[("Object storage: foto, video, laporan")]
    API -->|"Token sesi"| VID["Layanan video WebRTC"]
    WEB -.->|"Audio/video"| VID
    JOB --> NTF["Email + Web Push"]
```

Prinsip yang tetap dipegang meski masih prototype:

1. **Contract-first API (OpenAPI)** dengan client TypeScript hasil generate — supaya backend produksi nanti bisa diganti tanpa mengubah frontend.
2. **State machine kasus & dispatch di server** sebagai satu-satunya sumber kebenaran.
3. **Media video tidak lewat backend** — backend hanya menerbitkan token sesi ke layanan video.
4. **Abstraksi penyedia** untuk video dan notifikasi, agar vendor dapat diganti.
5. **Modul domain terpisah** di backend (Identity, Master Data, Case, Matching, SLA, Chat, Remote Session, Dispatch, Approval, Knowledge Base, Notification, Audit) agar mudah dikembangkan ke produksi.

### 17.2 Stack prototype

| Lapisan | Pilihan prototype | Alasan | Untuk produksi |
|---|---|---|---|
| Frontend | Next.js (App Router) + TypeScript; **satu aplikasi** dengan tiga area: `/klien`, `/mekanik`, `/admin` | Komponen bersama, satu deploy, cepat dibangun | Dapat dipecah per interface; aplikasi mobile native bila butuh notifikasi/offline lebih andal |
| UI | Tailwind CSS + shadcn/ui | UI konsisten dengan cepat | Design system resmi |
| Data & form | TanStack Query, React Hook Form + Zod | Skema validasi dibagi FE–BE | Sama |
| PWA | Manifest + service worker | Bisa dipasang di home screen HP, Web Push | — |
| QR | Generate QR di server; pemindaian via kamera browser (mis. @zxing/browser) | Tanpa aplikasi native | — |
| Backend | **NestJS (TypeScript)** — REST + WebSocket (Socket.IO) | Satu bahasa dengan frontend | Evaluasi ulang (17.3) |
| Database | PostgreSQL + Prisma | Relasi & transaksi | + PostGIS, Row Level Security, replika |
| Timer SLA & job | pg-boss (antrean job di PostgreSQL) | Tidak perlu Redis di prototype | Redis/BullMQ atau setara saat multi-instance |
| Video | Layanan WebRTC terkelola (akun pengembangan) atau LiveKit self-host via Docker | Lihat 17.4 | Diputuskan setelah uji lapangan |
| File | Object storage kompatibel S3 (MinIO atau bucket cloud) | Foto/video kasus & laporan | + lifecycle & enkripsi |
| Notifikasi | In-app (Socket.IO) + Web Push (VAPID) + email | Tanpa biaya SMS | + SMS, panggilan otomatis, WhatsApp |
| Auth | Email + password, sesi di cookie httpOnly; akun demo per peran | Sederhana | SSO internal + MFA |
| Laporan layanan | Halaman siap cetak (CSS print), opsional render PDF di server | — | — |
| Error tracking | Sentry atau setara | — | + OpenTelemetry |

### 17.3 Backend untuk prototype dan produksi

**Prototype: NestJS.** Frontend sudah TypeScript, sehingga satu bahasa di seluruh stack mempercepat pengerjaan; skema validasi (Zod) dan tipe dapat dibagi; Socket.IO untuk chat real-time tersedia bawaan.

**Produksi: dievaluasi ulang setelah prototype.** Untuk sistem produksi B2B, penilaian berbobot di v0.2 menunjukkan keduanya seimbang:

| Skenario tim | NestJS | Spring Boot | Pilihan |
|---|---|---|---|
| Netral | 4,20 | 4,20 | Seri |
| Tim kuat TypeScript/JS | 4,40 | 3,80 | NestJS |
| Tim kuat Java | 3,80 | 4,40 | Spring Boot |

Penentunya adalah keahlian tim, standar IT perusahaan, dan kebutuhan integrasi (mis. ERP, KOMTRAX). Karena API dibuat contract-first, bila nanti dipilih Spring Boot **frontend prototype tetap dipakai**; hanya backend yang ditulis ulang dengan prototype sebagai spesifikasi hidup.

### 17.4 Video call (WebRTC)

| Opsi | Contoh | Kelebihan | Pertimbangan |
|---|---|---|---|
| Layanan WebRTC terkelola | LiveKit Cloud, Agora | Paling cepat diintegrasikan; TURN dan infrastruktur tersedia; SDK web tersedia | Biaya per menit-peserta; media melewati pihak ketiga → cek lokasi server dan perjanjian pemrosesan data sebelum pilot |
| Self-hosted open source | LiveKit (self-host), Jitsi | Kendali penuh atas data & lokasi server | Perlu mengoperasikan media server dan TURN |

**Rekomendasi prototype:** mulai dengan layanan terkelola di balik abstraksi `RemoteSessionProvider`. Selama prototype, **uji minimal dua vendor** di site klien dengan koneksi nyata dan catat waktu tersambung, kualitas, dan frekuensi putus. LiveKit tersedia dalam versi cloud maupun self-host dengan SDK yang sama, sehingga perpindahan ke self-host lebih ringan bila dibutuhkan.

Catatan browser: akses kamera dan mikrofon membutuhkan HTTPS dan izin pengguna; uji di Safari iOS dan Chrome Android pada perangkat nyata.

### 17.5 Timer SLA

- Setiap kasus membuat timer SLA (penerimaan, respons pertama, keputusan on-site, kedatangan) sebagai job terjadwal di pg-boss; dibatalkan saat target tercapai.
- Perhitungan memakai jam layanan service site (jam kerja atau 24/7) dan zona waktu site klien; timer dijeda saat `WAITING_CLIENT`.
- Event `SlaWarning` (50% dan 80%) dan `SlaBreached` memicu notifikasi dan eskalasi.
- **Faktor waktu demo** (mis. 10×) mempercepat semua timer di lingkungan demo agar breach & eskalasi bisa didemokan dalam hitungan menit.
- Handler idempoten (aman bila dijalankan ulang).

### 17.6 Deployment prototype

- Docker Compose: `web` (Next.js), `api` (NestJS), `postgres`, `minio`.
- Satu VM cloud di region Jakarta, atau server lokal untuk demo internal.
- Domain + sertifikat HTTPS (wajib untuk kamera, WebRTC, dan Web Push).
- Dua lingkungan: **demo** (data demo, bisa di-reset kapan saja) dan **pilot** (data nyata terbatas, backup database harian).

---

## 18. Model Data

### 18.1 Diagram relasi entitas

```mermaid
erDiagram
    CLIENT_COMPANY ||--o{ CLIENT_SITE : memiliki
    CLIENT_SITE ||--o{ UNIT : menampung
    UNIT ||--o{ WARRANTY : "Garansi Plus"
    SERVICE_SITE ||--o{ CLIENT_SITE : "meng-cover"
    SERVICE_SITE ||--o{ MECHANIC_PROFILE : "home site"
    MECHANIC_PROFILE ||--o{ COMPETENCY : memiliki
    MECHANIC_PROFILE ||--o{ ON_CALL_SHIFT : dijadwalkan
    UNIT ||--o{ CASE : mengalami
    CASE ||--o{ CASE_ASSIGNMENT : ditangani
    MECHANIC_PROFILE ||--o{ CASE_ASSIGNMENT : menerima
    CASE ||--|| CONVERSATION : memiliki
    CONVERSATION ||--o{ MESSAGE : berisi
    CASE ||--o{ REMOTE_SESSION : "video call"
    CASE ||--o{ GUIDED_STEP : berisi
    CASE ||--o{ SAFETY_CHECKLIST : memerlukan
    CASE ||--o{ DISPATCH : memicu
    DISPATCH ||--o{ ADDITIONAL_WORK : memiliki
    CASE ||--o| SERVICE_REPORT : menghasilkan
    CASE ||--o{ CASE_STATUS_HISTORY : mencatat
    CASE ||--o{ SLA_TIMER : diukur
    CASE }o--o{ KB_ARTICLE : merujuk
    APPROVAL_REQUEST ||--o{ APPROVAL_ACTION : langkah
```

### 18.2 Entitas utama

| Entitas | Atribut kunci |
|---|---|
| `service_sites` | id, code (`BPN`), name, timezone, service_calendar (`BUSINESS_HOURS`/`24x7`), business_hours (JSON) |
| `client_companies` | id, name, status |
| `client_sites` | id, client_id, name, lat, lng, timezone, primary_service_site_id, backup_service_site_id, travel_zone (`A`/`B`/`C`), access_requirements (JSON), camera_policy (`VIDEO`/`PHOTO_ONLY`/`NO_CAMERA`), ert_contact |
| `units` | id, client_site_id, unit_code (`EX-05`), brand (default `KOMATSU`), model_family (`PC`/`HD`/`HM`/`D`/`WA`/`GD`/`ELECTRIC_DRIVE`), model (`PC2000`), serial_no, year, hour_meter, criticality (`A`/`B`/`C`), qr_token |
| `warranties` | id, unit_id, type (`GARANSI_PLUS`), warranty_no, start_date, end_date, hm_limit (opsional), source (`SALES_IMPORT`/`MANUAL`); status aktif dihitung (GP-02) |
| `users` / `user_roles` | id, name, email, status; role, tenant_id (klien, opsional), service_site_id (opsional), scope (JSON site klien untuk mekanik mitra) |
| `mechanic_profiles` | user_id, home_service_site_id, employee_no, level, availability_status |
| `competencies` | mechanic_id, model_family, system, level, certificate_no, valid_until, status |
| `on_call_shifts` | mechanic_id, service_site_id, start_at, end_at |
| `cases` | id, case_no (`BPN-C-20261215-0007`), client_id, client_site_id, unit_id, warranty_covered (snapshot saat lapor), reported_by, unit_status (`STOP`/`DERATE`/`RUNNING`/`CONSULT`), safety_flag, priority, priority_reason, symptom_category, symptom_text, fault_codes, hour_meter, status, resolution_type, root_cause_system, root_cause_component, breakdown_started_at, rfu_at, version |
| `case_assignments` | case_id, mechanic_id, role (`PRIMARY`/`SECOND_OPINION`), offered_at, accepted_at, declined_reason |
| `case_status_history` | case_id, from_status, to_status, actor_id, reason, created_at |
| `sla_timers` | case_id, target (`ACCEPT`/`FIRST_RESPONSE`/`DECISION`/`ARRIVAL`), due_at, paused_ms, met_at, breached_at |
| `remote_sessions` | id, case_id, provider, room_id, started_at, ended_at, participants (JSON), quality_summary (JSON) |
| `session_snapshots` | session_id, image_key, annotation (JSON), created_by |
| `guided_steps` | case_id, seq, instruction, reference_value, risk_level (`VISUAL`/`MEASURE`/`PHYSICAL`), client_result, completed_by, completed_at |
| `safety_checklists` | case_id, template_version, items (JSON), confirmed_by, confirmed_at |
| `dispatches` | id, case_id, status, team, scheduled_at, readiness_checklist (JSON), access_confirmed_by, access_confirmed_at, confirmation_mode (`APP`/`MANUAL`), departed_at, arrived_at, completed_at |
| `additional_work` | dispatch_id, description, parts (JSON), extra_downtime_estimate, status, approved_by |
| `service_reports` | case_id, dispatch_id, content (JSON), signed_by, signed_at, pdf_key |
| `kb_articles` | id, title, model_family, system, fault_codes, symptoms, steps, safety_notes, version, status (`DRAFT`/`IN_REVIEW`/`PUBLISHED`/`RETIRED`), author_id, reviewer_id, source_case_ids |
| `conversations` / `messages` | type (`CASE`/`CASE_INTERNAL`), case_id; seq, sender_id, client_msg_id, type, body, attachment_key |
| `approval_requests` / `approval_actions` | type, reference_id, status, due_at, snapshot; actor_id, action, comment |
| `audit_logs` | actor_id, action, entity_type, entity_id, before, after, reason, created_at |
| `system_settings` | key, value (termasuk `demo_time_scale`, daftar wajib on-site, template checklist, nama level sertifikasi) |

---

## 19. Desain API

### 19.1 Konvensi

- REST + JSON, versi di path (`/api/v1`), kontrak **OpenAPI 3.1**.
- Transisi status sebagai **perintah** (`POST /cases/{id}/actions/accept`), bukan `PATCH status` bebas.
- `Idempotency-Key` untuk POST yang membuat data (lapor kasus, pesan, langkah terpandu).
- Format error **RFC 9457 (Problem Details)**; pagination berbasis cursor untuk pesan dan riwayat.
- Waktu dalam ISO 8601 dengan offset; data site klien selalu menyertakan `timezone`.

### 19.2 Endpoint utama

| Domain | Endpoint | Pengguna |
|---|---|---|
| Auth | `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` | Semua |
| Unit | `GET /units?clientSiteId=`, `GET /units/by-qr/{qrToken}`, `GET /units/{id}/cases` | Klien, Spesialis |
| Kasus (klien) | `POST /cases`, `GET /cases/{id}`, `GET /me/cases`, `POST /cases/{id}/actions/cancel`, `.../confirm-rfu`, `.../reopen` | Klien |
| Kasus (spesialis) | `GET /specialist/offers`, `POST /cases/{id}/actions/accept`, `.../decline`, `.../resolve`, `.../propose-onsite`, `POST /cases/{id}/invites` | Spesialis |
| Triase | `POST /admin/cases/{id}/actions/change-priority`, `POST /admin/cases/{id}/actions/assign` | Coordinator |
| Keselamatan & langkah terpandu | `POST /cases/{id}/safety-checklists`, `POST /cases/{id}/guided-steps`, `POST /guided-steps/{id}/result`, `POST /cases/{id}/actions/stop-work` | Klien, Spesialis |
| Sesi video | `POST /cases/{id}/remote-sessions`, `POST /remote-sessions/{id}/join` (token), `POST /remote-sessions/{id}/snapshots`, `POST /remote-sessions/{id}/end` | Klien, Spesialis |
| Knowledge base | `GET /kb/search?modelFamily=&faultCode=&q=`, `POST /kb/articles`, `POST /admin/kb/articles/{id}/actions/publish` | Sesuai peran |
| Dispatch | `POST /cases/{id}/dispatches`, `POST /dispatches/{id}/actions/schedule`, `.../confirm-access`, `.../depart`, `.../check-in`, `.../start-work`, `.../test-run`, `.../complete`, `.../cancel`, `POST /dispatches/{id}/additional-work` | Spesialis, Coordinator, PIC |
| Approval | `GET /approvals`, `POST /approvals/{id}/approve`, `POST /approvals/{id}/reject` | Internal |
| Roster | `GET /admin/on-call?serviceSiteId=&from=&to=`, `POST /admin/on-call/shifts` | Coordinator |
| Master data | CRUD `/admin/service-sites`, `/admin/clients`, `/admin/client-sites`, `/admin/units` (+ impor CSV, cetak QR), `/admin/units/{id}/warranties`, `/admin/mechanics`, `/admin/competencies`, `/admin/settings` | Super Admin |
| Laporan | `GET /cases/{id}/service-report`, `GET /reports/{reportType}`, `GET /admin/audit-logs` | Sesuai peran |
| Upload | `POST /uploads/presign` (signed URL) | Semua |
| Mode demo | `POST /admin/demo/reset`, `PUT /admin/demo/time-scale`, `POST /admin/demo/switch-account` | Super Admin (hanya lingkungan demo) |

### 19.3 Event real-time (WebSocket)

| Arah | Event | Payload ringkas |
|---|---|---|
| Klien → server | `chat.send`, `chat.read`, `chat.typing` | conversationId, clientMsgId, seq |
| Server → klien | `chat.message`, `chat.receipt` | pesan + seq, status dibaca |
| Server → klien | `case.offered` | caseId, priority, expiresAt |
| Server → klien | `case.status_changed` | caseId, from, to, at |
| Server → klien | `sla.warning`, `sla.breached` | caseId, target, dueAt |
| Server → klien | `session.invite`, `session.ended` | sessionId, caseId |
| Server → klien | `guided_step.updated` | stepId, status, result |
| Server → klien | `dispatch.status_changed` | dispatchId, status, eta |
| Server → klien | `approval.updated` | jumlah tertunda |

Room: `user:{userId}`, `case:{caseId}`, `service-site:{id}:coordinators`, `tenant:{clientId}:pic`.

---

## 20. Parameter yang Dapat Dikonfigurasi

| Parameter | Default prototype | Level | Rujukan |
|---|---|---|---|
| Matriks prioritas | Tabel 8.1 | Global | 8.1 |
| Target SLA per prioritas & zona | Tabel 8.2 | Global | 8.2 |
| Jam layanan | Jam kerja 07:00–19:00 waktu site, atau 24/7 | Service site | 8.2 |
| Batas zona perjalanan A/B/C | ≤ 2 jam / 2–6 jam / > 6 jam | Global | 8.2 |
| Nama & jumlah level sertifikasi | L1–L4 (placeholder) | Global | 8.4 |
| Level minimum remote P1–P2 / P3–P4 | L3 / L2 | Global | 8.3 |
| Jumlah penawaran paralel P1 | 2 | Global | 8.3 |
| Maks. kandidat berurutan | 3 | Global | 8.3 |
| Maks. kasus chat / video bersamaan per spesialis | 3 / 1 | Global | 8.3 |
| Interval bunyi ulang penawaran P1 | 15 detik | Global | 9.6 |
| Email eskalasi bila penawaran P1 tidak direspons | 120 detik | Global | 9.6 |
| Pengingat standby dispatch P1 | Menit ke-30 tanpa progres | Global | 7.3 |
| Prompt "tidak ada progres" | P1 45 menit, P2 120 menit | Global | E5 |
| SLA konfirmasi akses oleh PIC | P1 30 menit, P2 120 menit | Global | AP-07 |
| Syarat approval Site Manager | Lintas service site, zona C, atau tim > 2 orang | Global | AP-06 |
| Jendela post-approval P1 | 24 jam | Global | 9.1 |
| Auto-close RFU / jendela reopen | 48 jam / 7 hari | Global | CL-02, CL-04 |
| Chat read-only setelah ditutup | 7 hari | Global | 13.1 |
| Maks. lampiran per laporan | 10 file | Global | 10.3 |
| Radius check-in | 300 m (prototype: hanya dicatat, tidak memblokir) | Site klien | FR-M-16 |
| Daftar wajib on-site & checklist keselamatan | Isi default 7.4 & SF-01 | Global | 7.4 |
| **Faktor waktu demo** | 1× (normal), dapat diatur hingga 60× | Lingkungan demo | 17.5 |

---

## 21. Kriteria Keberhasilan Prototype dan KPI

### 21.1 Kriteria keberhasilan prototype

| Kriteria | Target |
|---|---|
| Skrip demo Lampiran A berjalan end-to-end tanpa bantuan developer | Semua langkah berhasil |
| Waktu lapor kerusakan via scan QR (uji pengguna di HP) | Median ≤ 60 detik |
| Penawaran kasus muncul di layar spesialis | ≤ 3 detik setelah kasus dikirim |
| Video call dari HP di site klien uji | Waktu tersambung, kualitas, dan frekuensi putus tercatat; mode hemat data berfungsi |
| Skor kegunaan (System Usability Scale) dari spesialis, coordinator, dan mekanik klien | ≥ 70 |
| Isolasi data antar klien dan service site | Lolos AC-08 |
| Keputusan produksi (Bagian 24.2) | Diambil berdasarkan data dari prototype |

### 21.2 KPI produksi (mulai diukur saat pilot)

| KPI | Target awal |
|---|---|
| **Remote resolution rate** — kasus selesai tanpa kunjungan (L0–L2) | ≥ 60% |
| Waktu penerimaan kasus P1 (p90) | ≤ 5 menit |
| Waktu respons pertama P1 (p90) | ≤ 10 menit |
| MTTR kasus remote (median, lapor → RFU) | ≤ 3 jam |
| Kedatangan on-site sesuai SLA zona | ≥ 90% |
| First-time fix rate on-site | ≥ 85% |
| Repeat failure (reopen ≤ 7 hari) | ≤ 5% |
| Rating rata-rata dari klien | ≥ 4,5 |

---

## 22. Roadmap

| Tahap | Fokus | Cakupan | Indikasi |
|---|---|---|---|
| **Tahap 1 — Prototype website** (dokumen ini) | Validasi alur & demo | Semua kebutuhan **M**, kebutuhan **S** bila waktu cukup, mode demo, uji video di lapangan | ±8–10 minggu dengan 2–3 developer full-stack + 1 UI/UX paruh waktu *(indikatif)* |
| **Tahap 2 — Pilot terbatas** | Uji nyata | 1 service site (mis. Balikpapan) + 1–2 klien dengan unit Garansi Plus; data nyata terbatas; finalisasi level sertifikasi, jam layanan, dan vendor video | Ditentukan setelah prototype |
| **Tahap 3 — Produksi** | Skala & keandalan | Keputusan backend produksi; aplikasi mobile bila perlu; SMS & panggilan otomatis; on-call 24/7 bila diputuskan; rekaman sesi; KB lengkap; standby dispatch; aturan unit di luar Garansi Plus; integrasi KOMTRAX | Ditentukan setelah pilot |

**Urutan pengerjaan prototype (sprint 2 minggu):**

| Sprint | Isi |
|---|---|
| 1 | Fondasi: login & peran, master data (service site, klien, site klien, unit Komatsu, Garansi Plus, mekanik & kompetensi), data demo, QR |
| 2 | Lapor kasus, prioritas, matching, penawaran real-time, papan kasus live, timer SLA |
| 3 | Chat, video call + mode hemat data, checklist keselamatan, langkah terpandu, diagnosis, RFU |
| 4 | Rekomendasi on-site, approval, dispatch, mode lapangan, berita acara, laporan layanan |
| 5 | Knowledge base, laporan dasar, Web Push & email, mode demo, perbaikan UX, uji pengguna & uji video lapangan |

---

## 23. Risiko dan Mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Prototype dianggap siap produksi | Dipakai luas tanpa keamanan & keandalan produksi | Label "Prototype" di UI, pengguna terbatas, tabel NFR prototype vs produksi (Bagian 16) |
| Koneksi lemah di pit | Video tidak efektif | Mode hemat data, foto/video rekaman di chat, uji lapangan sejak sprint 5 |
| Keterbatasan browser HP (terutama iOS) | Push tidak muncul, izin kamera bermasalah | PWA + panduan pemasangan, email sebagai cadangan, uji di perangkat nyata |
| Penawaran P1 terlewat tanpa SMS/telepon | SLA meleset saat uji | Bunyi berulang, Web Push, email, antrean coordinator; hasil uji jadi masukan untuk produksi |
| Insiden keselamatan saat uji remote | Cedera atau kerusakan unit | Safety gate, daftar wajib on-site, stop work; uji pertama dibatasi pada langkah inspeksi dan pengukuran |
| Penambahan fitur terus-menerus | Prototype molor | Prioritas M/S/C dan tabel cakupan Bagian 3 |
| Data nyata di prototype | Risiko pelindungan data | Data demo; pilot dengan persetujuan pengguna dan data minimum |
| Kebiasaan WhatsApp pribadi | Kasus tidak masuk platform | Lapor ≤ 60 detik via QR; champion per site saat pilot |

---

## 24. Keputusan dan Pertanyaan Terbuka

### 24.1 Keputusan yang sudah diambil

| ID | Keputusan | Dampak di dokumen |
|---|---|---|
| D1 | Khusus alat berat | Seluruh dokumen |
| D2 | Mekanik spesialis in-house dengan sertifikasi standar perusahaan | 8.4 |
| D3 | Tujuan utama: respons cepat dan arahan remote ke mekanik klien/mitra; spesialis datang hanya bila rusak berat | 7 |
| D4 | Brand: **Komatsu** | 4, 8.4, Lampiran B |
| D5 | **Gratis untuk unit dengan Garansi Plus**; aspek komersial lain tidak dibahas | 8.6, 9 |
| D6 | Tahap: **prototype website** | 3, 16, 17, 22 |
| D7 | Frontend TypeScript; backend prototype **NestJS** *(usulan — mohon konfirmasi)* | 17.3 |

### 24.2 Ditunda — tidak menghambat prototype

| # | Topik | Penanganan di prototype |
|---|---|---|
| Q1 | Level sertifikasi standar perusahaan | Placeholder L1–L4, nama & jumlah level dapat dikonfigurasi |
| Q2 | Layanan 24/7 atau jam kerja | Pengaturan per service site |
| Q3 | Aturan unit tanpa Garansi Plus aktif | Label "Di luar cakupan" + keputusan Coordinator |
| Q4 | Backend produksi (NestJS atau Spring Boot) | Dievaluasi setelah prototype |
| Q5 | Vendor video produksi | Diputuskan dari hasil uji lapangan |

### 24.3 Perlu dijawab sebelum atau selama prototype

| # | Pertanyaan | Mempengaruhi |
|---|---|---|
| Q6 | Service site dan site klien mana yang dipakai untuk demo/uji? | Data demo, uji lapangan |
| Q7 | Siapa pengguna uji (jumlah spesialis, coordinator, mekanik klien)? | Uji kegunaan |
| Q8 | Kebijakan kamera di site klien uji? | SF-06 |
| Q9 | Teks ketentuan arahan remote dari Legal (sebelum pilot dengan pengguna nyata) | SF-05 |
| Q10 | Nama dan identitas brand aplikasi | Desain UI |

---

## Lampiran A: Skrip Demo End-to-End

Disarankan memakai **faktor waktu demo 10×** (Bagian 20). Semua nama dan data fiktif (Lampiran B).

**Babak 1 — Breakdown selesai remote**

| # | Akun (peran, perangkat) | Langkah | Yang ditunjukkan |
|---|---|---|---|
| 1 | Rudi (Mekanik Klien, HP) | Scan QR `EX-05` (PC2000) → STOP → gejala & kode error → foto → kirim | Lapor ≤ 60 detik, Garansi Plus aktif, **P1 otomatis** |
| 2 | Andi & Sari (Spesialis, laptop) | Penawaran muncul bersamaan dengan bunyi; Andi menerima | Matching kompetensi, **penawaran paralel**; penawaran Sari otomatis hilang |
| 3 | Dewi (Coordinator, laptop) | Buka papan kasus live | Prioritas, sisa SLA, spesialis yang menangani |
| 4 | Andi ↔ Rudi | Andi minta foto konektor di chat; Rudi mengirim | Chat kasus |
| 5 | Andi ↔ Rudi | Andi memulai Meet Mechanic; beralih ke mode hemat data; snapshot & anotasi | Video dari HP, mode hemat data |
| 6 | Andi → Rudi | Kirim langkah *Pengukuran* → Rudi mengisi hasil. Kirim langkah *Kerja fisik* → sistem meminta checklist keselamatan → Rudi mengisi → langkah terbuka | **Safety gate** |
| 7 | Andi | Isi diagnosis tipe `TEMP_FIX` | Kasus tindak lanjut P3 dibuat otomatis |
| 8 | Rudi | Konfirmasi RFU + rating | Laporan layanan tersedia |

**Babak 2 — Eskalasi ke on-site**

| # | Akun | Langkah | Yang ditunjukkan |
|---|---|---|---|
| 1 | Rudi | Lapor `DT-101` (HD785) DERATE, kebocoran oli di area suspension cylinder | P2 otomatis |
| 2 | Sari (Spesialis, Jakarta) | Menerima; menandai pekerjaan suspension cylinder | **Pool nasional**; langkah fisik terkunci (E1) → rekomendasi on-site |
| 3 | Dewi (Coordinator Balikpapan) | Menetapkan tim (Andi + Budi), jadwal, checklist kesiapan | Tim ≤ 2 dari service site utama → tanpa approval Site Manager |
| 3b | *(opsional)* Dewi → Joko (Site Manager) | Menambah anggota ke-3 | Approval Site Manager muncul di Approval Inbox |
| 4 | Hendra (PIC Klien) | Konfirmasi jadwal & akses (induksi, pendamping) | AP-07 |
| 5 | Andi (HP, mode lapangan) | Berangkat → check-in → JSA/LOTO → foto → test run | Siklus dispatch |
| 6 | Hendra | Tanda tangan berita acara | Kasus `CLOSED`, laporan layanan |

**Babak 3 — Pengetahuan dan admin**

| # | Akun | Langkah | Yang ditunjukkan |
|---|---|---|---|
| 1 | Andi | Membuat draf artikel KB dari kasus `EX-05`; mencoba publish sendiri → ditolak | Maker-checker |
| 2 | Rina (Technical Lead) | Review & publish | Artikel aktif |
| 3 | Rudi | Lapor gejala serupa di `EX-12` | **Saran KB (L0)** muncul |
| 4 | Admin Demo (Super Admin) | Lihat roster, ubah jam layanan Service Site Balikpapan ke 24/7, ubah faktor waktu, reset data | Konfigurasi tanpa ubah kode |

**Babak 4 — Garansi Plus dan isolasi data**

| # | Akun | Langkah | Yang ditunjukkan |
|---|---|---|---|
| 1 | Rudi | Lapor `GR-01` (GD825A, Garansi Plus berakhir) | Label "Di luar cakupan Garansi Plus" di Portal Klien & papan kasus |
| 2 | Maya (PIC klien lain) | Mencoba membuka kasus `EX-05` lewat tautan | 404 — isolasi data antar klien |

---

## Lampiran B: Data Demo

Semua nama perusahaan, lokasi, dan orang di bawah ini **fiktif**.

**Service site**

| Kode | Nama | Zona waktu | Jam layanan (demo) |
|---|---|---|---|
| BPN | Service Site Balikpapan | WITA (`Asia/Makassar`) | Jam kerja 07:00–19:00 |
| SMD | Service Site Samarinda | WITA (`Asia/Makassar`) | Jam kerja 07:00–19:00 |
| JKT | Service Site Jakarta | WIB (`Asia/Jakarta`) | 24/7 |

**Klien dan site klien**

| Klien | Site klien | Zona perjalanan | Service site utama / cadangan | Kebijakan kamera |
|---|---|---|---|---|
| PT Tambang Demo Nusantara | Site Demo Pit Utara | B | BPN / SMD | Video diizinkan |
| PT Tambang Demo Nusantara | Site Demo Pit Selatan | A | SMD / BPN | Foto saja |
| PT Kontraktor Demo Borneo | Site Demo Jalan Hauling | A | BPN / SMD | Video diizinkan |

**Unit Komatsu**

| Kode unit | Model family | Model | Site klien | Kekritisan | Garansi Plus |
|---|---|---|---|---|---|
| EX-05 | PC | PC2000 | Pit Utara | A | Aktif s.d. 31-03-2028 |
| EX-12 | PC | PC1250 | Pit Utara | A | Aktif s.d. 30-06-2028 |
| DT-101 | HD | HD785 | Pit Utara | A | Aktif s.d. 31-12-2027 |
| ET-01 | Electric drive | 830E | Pit Utara | A | Aktif s.d. 31-12-2028 (contoh unit tegangan tinggi) |
| DT-205 | HM | HM400 | Pit Selatan | B | Aktif s.d. 31-08-2027 |
| DZ-03 | D | D375A | Pit Selatan | B | Aktif s.d. 31-10-2027 |
| WL-02 | WA | WA600 | Jalan Hauling | B | Aktif s.d. 30-04-2028 |
| GR-01 | GD | GD825A | Jalan Hauling | C | **Berakhir 30-09-2026** |

**Pengguna demo**

| Nama | Peran | Organisasi | Catatan |
|---|---|---|---|
| Rudi | Mekanik Klien | PT Tambang Demo Nusantara (Pit Utara) | |
| Yusuf | Mekanik Mitra | Subkontraktor PT Tambang Demo Nusantara | Cakupan: Pit Selatan |
| Hendra | PIC Klien | PT Tambang Demo Nusantara | |
| Maya | PIC Klien | PT Kontraktor Demo Borneo | Untuk demo isolasi data |
| Andi | Spesialis (L3) | Service Site Balikpapan | PC & HD: kelistrikan, hidrolik |
| Sari | Spesialis (L3) | Service Site Jakarta | PC & HD: hidrolik, engine |
| Budi | Mekanik Senior (L2) | Service Site Balikpapan | HD & D: powertrain, undercarriage; sertifikat hidrolik **kedaluwarsa** (untuk AC-07) |
| Rina | Technical Expert (L4) | Service Site Balikpapan | Reviewer KB |
| Dewi | Service Coordinator | Service Site Balikpapan | |
| Joko | Site Manager | Service Site Balikpapan | |
| Admin Demo | Super Admin | HQ | |

**Knowledge base awal:** 3–5 artikel contoh untuk model family PC dan HD. Isinya **placeholder** sampai diganti konten dari Technical Lead.

---

## Lampiran C: Contoh Acceptance Criteria

```gherkin
Feature: Penanganan kasus breakdown (prototype)

  Scenario: AC-01 Kasus P1 otomatis dan penawaran paralel
    Given unit "EX-05" Komatsu PC2000 berkekritisan A dengan Garansi Plus aktif
    When mekanik klien melapor dengan status unit STOP
    Then prioritas kasus menjadi P1
    And kasus ditawarkan bersamaan ke 2 spesialis L3 dengan kompetensi PC yang aktif
    When salah satu spesialis menerima
    Then penawaran ke spesialis lain otomatis dibatalkan

  Scenario: AC-02 Status Garansi Plus ditampilkan
    Given unit "GR-01" dengan Garansi Plus yang berakhir 30-09-2026
    When mekanik klien melapor kasus untuk unit tersebut
    Then kasus tetap dibuat
    And kasus diberi label "Di luar cakupan Garansi Plus" di Portal Klien dan papan kasus

  Scenario: AC-03 Safety gate mengunci langkah fisik
    Given kasus berstatus REMOTE_ACTIVE
    And checklist keselamatan belum diselesaikan klien
    When spesialis mencoba mengirim langkah terpandu bertingkat risiko PHYSICAL
    Then sistem menolak dan meminta klien menyelesaikan checklist keselamatan

  Scenario: AC-04 Pekerjaan wajib on-site tidak dapat dipandu remote
    Given langkah yang diperlukan menyangkut suspension cylinder
    When spesialis menandai langkah tersebut sebagai pekerjaan wajib on-site
    Then pembuatan langkah fisik terkait terkunci
    And formulir rekomendasi on-site terbuka dengan kriteria E1 terisi

  Scenario: AC-05 Approval Site Manager hanya bila diperlukan
    Given rekomendasi on-site untuk site klien zona B
    When Coordinator menetapkan tim 2 orang dari service site utama
    Then dispatch tidak memerlukan approval Site Manager
    When Coordinator menambah anggota tim ketiga
    Then permintaan approval muncul di Approval Inbox Site Manager

  Scenario: AC-06 PIC tidak merespons konfirmasi akses
    Given permintaan konfirmasi akses untuk dispatch kasus P1
    When PIC tidak merespons dalam 30 menit
    Then Coordinator menerima peringatan
    And Coordinator dapat mencatat konfirmasi manual dengan mode MANUAL

  Scenario: AC-07 Sertifikat kedaluwarsa tidak ditawari kasus
    Given sertifikat hidrolik "Budi" sudah kedaluwarsa
    When kasus P2 dengan dugaan sistem hidrolik dibuat
    Then Budi tidak termasuk kandidat penawaran

  Scenario: AC-08 Isolasi data antar klien
    Given PIC PT Kontraktor Demo Borneo sudah login
    When ia membuka kasus milik PT Tambang Demo Nusantara
    Then sistem mengembalikan 404 Not Found

  Scenario: AC-09 Artikel KB tidak dapat dipublikasikan penulisnya
    Given spesialis "Andi" menulis draf artikel KB
    When Andi mencoba mempublikasikan artikel tersebut
    Then API mengembalikan 403 Forbidden

  Scenario: AC-10 Auto-close RFU dan reopen
    Given kasus berstatus AWAITING_CONFIRMATION
    When 48 jam berlalu tanpa respons klien
    Then kasus berstatus CLOSED
    When dalam 7 hari klien melaporkan gejala yang sama
    Then kasus berstatus REOPENED dan diutamakan ke spesialis yang sama

  Scenario: AC-11 Faktor waktu demo
    Given faktor waktu demo diatur 10x
    When kasus P1 dibuat dan tidak ada spesialis yang menerima
    Then target penerimaan 5 menit terlewat setelah 30 detik waktu nyata
    And kasus masuk antrean Coordinator
```

---

## Lampiran D: Struktur Repository

```text
project-meka-prototype/
├── apps/
│   ├── web/                    # Next.js — satu aplikasi, tiga area
│   │   └── app/
│   │       ├── klien/          # Portal Klien
│   │       ├── mekanik/        # Portal Mekanik Spesialis
│   │       └── admin/          # Dashboard Admin
│   └── api/                    # NestJS — REST, WebSocket, timer SLA
│       └── prisma/             # Skema database + seed data demo (Lampiran B)
├── packages/
│   ├── api-contract/           # OpenAPI spec (sumber kebenaran kontrak)
│   ├── api-client/             # Client TypeScript hasil generate
│   ├── validation/             # Skema Zod bersama
│   ├── domain/                 # Enum status, prioritas, label, aturan bersama
│   └── ui/                     # Komponen UI bersama
├── infra/
│   └── docker-compose.yml      # web, api, postgres, minio
└── docs/                       # DRD ini, ADR, skrip demo
```

*Akhir dokumen.*
