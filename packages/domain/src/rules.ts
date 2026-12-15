import type {
  CaseStatus,
  Criticality,
  DispatchStatus,
  Priority,
  ServiceCalendar,
  SlaTarget,
  SystemArea,
  TravelZone,
  UnitStatus,
} from "./enums";

/* ------------------------------------------------------------------ */
/* 8.1 Prioritas otomatis                                               */
/* ------------------------------------------------------------------ */

export const PRIORITY_MATRIX: Record<UnitStatus, Record<Criticality, Priority>> = {
  STOP: { A: "P1", B: "P2", C: "P2" },
  DERATE: { A: "P2", B: "P3", C: "P3" },
  RUNNING: { A: "P3", B: "P3", C: "P4" },
  CONSULT: { A: "P4", B: "P4", C: "P4" },
};

export const PRIORITY_RANK: Record<Priority, number> = { P1: 1, P2: 2, P3: 3, P4: 4 };

export function computePriority(
  unitStatus: UnitStatus,
  criticality: Criticality,
  safetyFlag: boolean,
  matrix: Record<UnitStatus, Record<Criticality, Priority>> = PRIORITY_MATRIX,
): { priority: Priority; reason: string } {
  const base = matrix[unitStatus][criticality];
  if (safetyFlag) {
    return { priority: "P1", reason: `Bendera keselamatan/lingkungan (matriks: ${base})` };
  }
  return { priority: base, reason: `Status ${unitStatus} x kekritisan ${criticality}` };
}

export function isPriorityRaise(from: Priority, to: Priority): boolean {
  return PRIORITY_RANK[to] < PRIORITY_RANK[from];
}

/* ------------------------------------------------------------------ */
/* 8.2 Target SLA default (menit). null = sesuai jadwal / tidak ada.    */
/* ------------------------------------------------------------------ */

/** 1 hari kerja dihitung sebagai satu blok jam layanan penuh (07:00 sampai 19:00 = 720 menit). */
export const BUSINESS_DAY_MINUTES = 720;

export type SlaTable = {
  accept: Record<Priority, number>;
  firstResponse: Record<Priority, number>;
  videoStart: Record<Priority, number | null>;
  decision: Record<Priority, number | null>;
  arrival: Record<TravelZone, Record<Priority, number | null>>;
};

export const DEFAULT_SLA: SlaTable = {
  accept: { P1: 5, P2: 15, P3: 60, P4: 240 },
  firstResponse: { P1: 10, P2: 30, P3: 120, P4: BUSINESS_DAY_MINUTES },
  videoStart: { P1: 15, P2: 60, P3: null, P4: null },
  decision: { P1: 60, P2: 240, P3: BUSINESS_DAY_MINUTES, P4: null },
  arrival: {
    A: { P1: 4 * 60, P2: 24 * 60, P3: null, P4: null },
    B: { P1: 10 * 60, P2: 36 * 60, P3: null, P4: null },
    C: { P1: 36 * 60, P2: 72 * 60, P3: null, P4: null },
  },
};

export function slaMinutes(table: SlaTable, target: SlaTarget, priority: Priority, zone: TravelZone): number | null {
  switch (target) {
    case "ACCEPT":
      return table.accept[priority];
    case "FIRST_RESPONSE":
      return table.firstResponse[priority];
    case "DECISION":
      return table.decision[priority];
    case "ARRIVAL":
      return table.arrival[zone][priority];
  }
}

/**
 * Apakah timer SLA prioritas ini berjalan terus (24/7)? Di site 24/7 hanya P1/P2 yang
 * berjalan terus; P3/P4 tetap mengikuti jam kerja (DRD 8.2).
 */
export function runsAroundTheClock(calendar: ServiceCalendar, priority: Priority): boolean {
  return calendar === "H24" && (priority === "P1" || priority === "P2");
}

/* ------------------------------------------------------------------ */
/* Jam layanan                                                          */
/* ------------------------------------------------------------------ */

export type BusinessHours = { start: string; end: string };
export const DEFAULT_BUSINESS_HOURS: BusinessHours = { start: "07:00", end: "19:00" };

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
}

/** Menit sejak tengah malam pada zona waktu tertentu. */
export function minutesOfDayIn(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(date)
    .reduce<Record<string, string>>((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  return Number(parts.hour) * 60 + Number(parts.minute);
}

export function isWithinBusinessHours(date: Date, timeZone: string, hours: BusinessHours = DEFAULT_BUSINESS_HOURS): boolean {
  const m = minutesOfDayIn(date, timeZone);
  return m >= toMinutes(hours.start) && m < toMinutes(hours.end);
}

/**
 * Menambah `minutes` menit waktu layanan ke `start`. Di luar jam kerja jam tidak berjalan.
 * `scale` mempercepat waktu (faktor waktu demo): 10 berarti 1 menit SLA = 6 detik nyata.
 * Percepatan hanya berlaku untuk durasi SLA; batas jam kerja tetap mengikuti jam dinding.
 */
export function addServiceMinutes(
  start: Date,
  minutes: number,
  opts: { timeZone: string; aroundTheClock: boolean; hours?: BusinessHours; scale?: number },
): Date {
  const scale = Math.max(1, opts.scale ?? 1);
  let remainingMs = (minutes * 60_000) / scale;
  if (opts.aroundTheClock) return new Date(start.getTime() + remainingMs);

  const hours = opts.hours ?? DEFAULT_BUSINESS_HOURS;
  const open = toMinutes(hours.start);
  const close = toMinutes(hours.end);
  let cursor = new Date(start.getTime());
  // Batas iterasi: cukup untuk SLA terpanjang (beberapa hari kerja).
  for (let guard = 0; guard < 60 && remainingMs > 0; guard++) {
    const m = minutesOfDayIn(cursor, opts.timeZone);
    if (m < open) {
      cursor = new Date(cursor.getTime() + (open - m) * 60_000);
      continue;
    }
    if (m >= close) {
      cursor = new Date(cursor.getTime() + (24 * 60 - m + open) * 60_000);
      continue;
    }
    const untilClose = (close - m) * 60_000;
    if (remainingMs <= untilClose) return new Date(cursor.getTime() + remainingMs);
    remainingMs -= untilClose;
    cursor = new Date(cursor.getTime() + untilClose);
  }
  return cursor;
}

/* ------------------------------------------------------------------ */
/* 8.3 Matching spesialis                                               */
/* ------------------------------------------------------------------ */

export type MatchingParams = {
  minLevel: Record<Priority, number>;
  parallelOffersP1: number;
  maxSequentialCandidates: number;
  maxActiveChats: number;
  maxActiveVideos: number;
};

export const DEFAULT_MATCHING: MatchingParams = {
  minLevel: { P1: 3, P2: 3, P3: 2, P4: 2 },
  parallelOffersP1: 2,
  maxSequentialCandidates: 3,
  maxActiveChats: 3,
  maxActiveVideos: 1,
};

/** Kategori gejala di wizard lapor dipetakan ke sistem yang diduga. */
export const SYMPTOM_TO_SYSTEM: Record<string, SystemArea> = {
  ENGINE: "ENGINE",
  HYDRAULIC: "HYDRAULIC",
  ELECTRICAL: "ELECTRICAL",
  POWERTRAIN: "POWERTRAIN",
  UNDERCARRIAGE: "UNDERCARRIAGE",
  BRAKE_STEERING: "BRAKE_STEERING",
  AC_CABIN: "AC_CABIN",
};

/* ------------------------------------------------------------------ */
/* 9.3 Siklus hidup kasus                                               */
/* ------------------------------------------------------------------ */

export const CASE_TRANSITIONS: Record<CaseStatus, readonly CaseStatus[]> = {
  NEW: ["AWAITING_SPECIALIST", "CANCELLED"],
  AWAITING_SPECIALIST: ["REMOTE_ACTIVE", "COORDINATOR_QUEUE", "CANCELLED"],
  COORDINATOR_QUEUE: ["REMOTE_ACTIVE", "CANCELLED"],
  REMOTE_ACTIVE: ["WAITING_CLIENT", "AWAITING_CONFIRMATION", "ONSITE_PROPOSED"],
  WAITING_CLIENT: ["REMOTE_ACTIVE"],
  ONSITE_PROPOSED: ["ONSITE_APPROVAL", "REMOTE_ACTIVE"],
  ONSITE_APPROVAL: ["ONSITE_SCHEDULED", "REMOTE_ACTIVE"],
  ONSITE_SCHEDULED: ["ONSITE_ACTIVE", "REMOTE_ACTIVE"],
  ONSITE_ACTIVE: ["AWAITING_CONFIRMATION"],
  AWAITING_CONFIRMATION: ["CLOSED", "REMOTE_ACTIVE"],
  CLOSED: ["REOPENED"],
  REOPENED: ["REMOTE_ACTIVE", "AWAITING_SPECIALIST"],
  CANCELLED: [],
};

export function canTransition(from: CaseStatus, to: CaseStatus): boolean {
  return CASE_TRANSITIONS[from].includes(to);
}

/* ------------------------------------------------------------------ */
/* 9.5 Siklus hidup dispatch                                            */
/* ------------------------------------------------------------------ */

export const DISPATCH_TRANSITIONS: Record<DispatchStatus, readonly DispatchStatus[]> = {
  PROPOSED: ["PENDING_APPROVAL", "CANCELLED"],
  PENDING_APPROVAL: ["APPROVED", "CANCELLED"],
  APPROVED: ["PREPARING", "CANCELLED"],
  PREPARING: ["EN_ROUTE", "CANCELLED"],
  EN_ROUTE: ["ON_SITE"],
  ON_SITE: ["WORKING"],
  WORKING: ["WAITING", "TEST_RUN"],
  WAITING: ["WORKING"],
  TEST_RUN: ["WORKING", "COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
};

export function canDispatchTransition(from: DispatchStatus, to: DispatchStatus): boolean {
  return DISPATCH_TRANSITIONS[from].includes(to);
}

/* ------------------------------------------------------------------ */
/* 8.5 Keselamatan dan 7.4 daftar wajib on-site (isi default)          */
/* ------------------------------------------------------------------ */

export const DEFAULT_SAFETY_CHECKLIST: readonly { id: string; label: string }[] = [
  { id: "area", label: "Unit di area aman dan rata" },
  { id: "attachment", label: "Attachment diturunkan ke tanah" },
  { id: "engine", label: "Engine mati dan kunci dicabut" },
  { id: "loto", label: "LOTO terpasang sesuai prosedur klien" },
  { id: "energy", label: "Energi tersimpan dilepas (bila relevan)" },
  { id: "wheel", label: "Roda diganjal" },
  { id: "ppe", label: "APD lengkap" },
  { id: "ptw", label: "Izin kerja (PTW) berlaku" },
];

export const DEFAULT_MUST_ONSITE: readonly { id: string; label: string }[] = [
  { id: "raised", label: "Pekerjaan di bawah komponen yang terangkat (boom, arm, bucket, dump body) tanpa penyangga mekanis" },
  { id: "stored-energy", label: "Sistem dengan energi tersimpan bertekanan tinggi (accumulator, suspension cylinder, sistem pegas rem)" },
  { id: "tyre", label: "Ban dan pelek (pengisian, pelepasan, perbaikan)" },
  { id: "high-voltage", label: "Sistem kelistrikan tegangan tinggi pada unit electric drive" },
  { id: "height", label: "Pekerjaan di ketinggian tanpa fasilitas akses yang memadai" },
  { id: "welding", label: "Pengelasan/pemotongan pada komponen struktural atau dekat tangki bahan bakar/oli" },
];

/* ------------------------------------------------------------------ */
/* 8.6 Garansi Plus                                                     */
/* ------------------------------------------------------------------ */

export type WarrantyLike = { startDate: Date | string; endDate: Date | string; hmLimit?: number | null };

/** Status Garansi Plus dihitung dari tanggal berlaku dan batas HM bila diisi (GP-02). */
export function warrantyActive(w: WarrantyLike | null | undefined, hourMeter: number, at: Date = new Date()): boolean {
  if (!w) return false;
  const start = new Date(w.startDate).getTime();
  const end = new Date(w.endDate).getTime();
  // Berlaku sampai akhir hari tanggal berakhir.
  const endOfDay = end + 24 * 60 * 60 * 1000 - 1;
  if (at.getTime() < start || at.getTime() > endOfDay) return false;
  if (w.hmLimit != null && hourMeter > w.hmLimit) return false;
  return true;
}

/* ------------------------------------------------------------------ */
/* 20. Parameter lain                                                   */
/* ------------------------------------------------------------------ */

export const DEFAULT_PARAMS = {
  p1RepeatSoundSeconds: 15,
  p1EmailEscalationSeconds: 120,
  standbyReminderMinutes: 30,
  noProgressMinutes: { P1: 45, P2: 120 } as Partial<Record<Priority, number>>,
  accessConfirmMinutes: { P1: 30, P2: 120 } as Partial<Record<Priority, number>>,
  siteManagerTeamThreshold: 2,
  postApprovalHours: 24,
  rfuAutoCloseHours: 48,
  reopenDays: 7,
  chatReadOnlyDays: 7,
  maxAttachments: 10,
  checkinRadiusMeters: 300,
};

export const TIME_SCALE_MAX = 60;
