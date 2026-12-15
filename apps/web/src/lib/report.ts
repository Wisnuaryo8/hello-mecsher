import { duration } from "./format";

export type Summary = {
  days: number;
  total: number;
  open: number;
  closed: number;
  byPriority: { priority: "P1" | "P2" | "P3" | "P4"; count: number }[];
  remoteResolutionRate: number | null;
  medianAcceptMinutes: number | null;
  medianFirstResponseMinutes: number | null;
  medianMttrMinutes: number | null;
  slaCompliance: number | null;
  slaMeasured: number;
  reopenRate: number | null;
  avgRating: number | null;
  downtimeByUnit: { unit: string; minutes: number; cases: number }[];
};

/** Angka di sini dihitung dari data kasus di sistem. Bila belum ada data, ditampilkan "belum ada data". */
export const pct = (v: number | null) => (v == null ? "belum ada data" : `${Math.round(v)}%`);
export const mins = (v: number | null) => (v == null ? "belum ada data" : duration(v));
