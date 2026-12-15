import type {
  Availability,
  CameraPolicy,
  CaseStatus,
  Criticality,
  DispatchStatus,
  EscalationCriterion,
  KbStatus,
  ModelFamily,
  Priority,
  ResolutionType,
  RiskLevel,
  Role,
  ServiceCalendar,
  SlaTarget,
  SystemArea,
  TravelZone,
  UnitStatus,
} from "./enums";

/** Label tampilan. Kalimat diambil dari DRD v0.3; tanda pisah panjang diganti titik dua. */

export const ROLE_LABEL: Record<Role, string> = {
  CLIENT_MECHANIC: "Mekanik Klien",
  CLIENT_PIC: "PIC Klien",
  SPECIALIST: "Mekanik Spesialis",
  TECH_LEAD: "Technical Lead",
  COORDINATOR: "Service Coordinator",
  SITE_MANAGER: "Site Manager",
  SUPER_ADMIN: "Super Admin",
};

export const MODEL_FAMILY_LABEL: Record<ModelFamily, string> = {
  PC: "PC (excavator)",
  HD: "HD (rigid dump truck)",
  HM: "HM (articulated dump truck)",
  D: "D (dozer)",
  WA: "WA (wheel loader)",
  GD: "GD (motor grader)",
  ELECTRIC_DRIVE: "Electric drive",
};

export const SYSTEM_LABEL: Record<SystemArea, string> = {
  ENGINE: "Engine",
  HYDRAULIC: "Hidrolik",
  ELECTRICAL: "Kelistrikan & elektronik",
  POWERTRAIN: "Powertrain",
  UNDERCARRIAGE: "Undercarriage",
  BRAKE_STEERING: "Brake & steering",
  AC_CABIN: "AC/kabin",
};

export const UNIT_STATUS_LABEL: Record<UnitStatus, string> = {
  STOP: "STOP",
  DERATE: "DERATE",
  RUNNING: "RUNNING",
  CONSULT: "Konsultasi",
};

export const UNIT_STATUS_HINT: Record<UnitStatus, string> = {
  STOP: "Tidak bisa beroperasi",
  DERATE: "Beroperasi terbatas",
  RUNNING: "Beroperasi dengan gejala",
  CONSULT: "Pertanyaan teknis",
};

export const CRITICALITY_LABEL: Record<Criticality, string> = {
  A: "A (kritis produksi)",
  B: "B (penting)",
  C: "C (pendukung)",
};

export const PRIORITY_LABEL: Record<Priority, string> = {
  P1: "P1 Kritis",
  P2: "P2 Tinggi",
  P3: "P3 Sedang",
  P4: "P4 Rendah",
};

/** Label status di Portal Klien (DRD 9.3). {sla}, {specialist}, {eta} diisi saat render. */
export const CLIENT_STATUS_LABEL: Record<CaseStatus, string> = {
  NEW: "Laporan diterima",
  AWAITING_SPECIALIST: "Mencarikan spesialis, respons dalam {sla}",
  COORDINATOR_QUEUE: "Coordinator sedang menugaskan spesialis",
  REMOTE_ACTIVE: "Ditangani oleh {specialist}",
  WAITING_CLIENT: "Menunggu tindakan Anda",
  ONSITE_PROPOSED: "Spesialis merekomendasikan kunjungan",
  ONSITE_APPROVAL: "Kunjungan sedang dijadwalkan, mohon konfirmasi akses site",
  ONSITE_SCHEDULED: "Spesialis dijadwalkan, ETA {eta}",
  ONSITE_ACTIVE: "Spesialis di lokasi",
  AWAITING_CONFIRMATION: "Mohon konfirmasi unit siap operasi",
  CLOSED: "Selesai",
  REOPENED: "Dibuka kembali",
  CANCELLED: "Dibatalkan",
};

/** Label status singkat untuk tampilan internal (papan kasus, ruang kerja spesialis). */
export const STATUS_LABEL: Record<CaseStatus, string> = {
  NEW: "Baru",
  AWAITING_SPECIALIST: "Menunggu spesialis",
  COORDINATOR_QUEUE: "Antrean coordinator",
  REMOTE_ACTIVE: "Remote aktif",
  WAITING_CLIENT: "Menunggu klien",
  ONSITE_PROPOSED: "Usulan on-site",
  ONSITE_APPROVAL: "Persetujuan on-site",
  ONSITE_SCHEDULED: "On-site terjadwal",
  ONSITE_ACTIVE: "On-site aktif",
  AWAITING_CONFIRMATION: "Menunggu konfirmasi RFU",
  CLOSED: "Selesai",
  REOPENED: "Dibuka kembali",
  CANCELLED: "Dibatalkan",
};

export const RESOLUTION_LABEL: Record<ResolutionType, string> = {
  REMOTE_FIX: "Selesai remote",
  TEMP_FIX: "Perbaikan sementara",
  ONSITE_FIX: "Selesai on-site",
  NO_FAULT_FOUND: "Tidak ada kerusakan",
  CLIENT_SELF_HANDLED: "Ditangani klien sendiri",
};

export const DISPATCH_STATUS_LABEL: Record<DispatchStatus, string> = {
  PROPOSED: "Diusulkan",
  PENDING_APPROVAL: "Menunggu persetujuan",
  APPROVED: "Disetujui",
  PREPARING: "Persiapan",
  EN_ROUTE: "Dalam perjalanan",
  ON_SITE: "Tiba di lokasi",
  WORKING: "Pengerjaan",
  WAITING: "Menunggu part atau persetujuan",
  TEST_RUN: "Test run",
  COMPLETED: "Selesai",
  CANCELLED: "Dibatalkan",
};

export const RISK_LABEL: Record<RiskLevel, string> = {
  VISUAL: "Inspeksi visual",
  MEASURE: "Pengukuran",
  PHYSICAL: "Kerja fisik",
};

export const AVAILABILITY_LABEL: Record<Availability, string> = {
  AVAILABLE: "Tersedia",
  BUSY: "Sibuk",
  ON_CALL: "On-call",
  OFFLINE: "Offline",
};

export const CAMERA_POLICY_LABEL: Record<CameraPolicy, string> = {
  VIDEO: "Video diizinkan",
  PHOTO_ONLY: "Foto saja",
  NO_CAMERA: "Tanpa kamera",
};

export const TRAVEL_ZONE_LABEL: Record<TravelZone, string> = {
  A: "Zona A (maks. 2 jam perjalanan)",
  B: "Zona B (2 sampai 6 jam)",
  C: "Zona C (lebih dari 6 jam, pesawat atau kapal)",
};

export const SERVICE_CALENDAR_LABEL: Record<ServiceCalendar, string> = {
  BUSINESS_HOURS: "Jam kerja",
  H24: "24/7",
};

export const SLA_TARGET_LABEL: Record<SlaTarget, string> = {
  ACCEPT: "Penerimaan oleh spesialis",
  FIRST_RESPONSE: "Respons pertama di chat",
  DECISION: "Keputusan perlu on-site atau tidak",
  ARRIVAL: "Tiba di lokasi",
};

export const KB_STATUS_LABEL: Record<KbStatus, string> = {
  DRAFT: "Draf",
  IN_REVIEW: "Menunggu review",
  PUBLISHED: "Terbit",
  RETIRED: "Ditarik",
};

/** Kriteria eskalasi ke on-site (DRD 7.3). */
export const ESCALATION_LABEL: Record<EscalationCriterion, string> = {
  E1: "Pekerjaan termasuk daftar wajib on-site",
  E2: "Butuh tools atau alat diagnostik khusus",
  E3: "Penggantian atau overhaul komponen mayor",
  E4: "Kompetensi atau jumlah mekanik klien tidak memadai",
  E5: "Tidak ada progres remote dalam batas waktu",
  E6: "Koneksi tidak memungkinkan remote yang efektif",
  E7: "Permintaan PIC klien",
};

export const CERT_LEVEL_LABEL_DEFAULT: Record<number, string> = {
  1: "Mekanik",
  2: "Mekanik Senior",
  3: "Spesialis",
  4: "Technical Expert",
};

/** Mengisi placeholder {nama} pada label. */
export function fillLabel(template: string, values: Record<string, string | undefined>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");
}
