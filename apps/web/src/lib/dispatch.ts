import type { DispatchStatus, Priority, CaseStatus, SystemArea } from "@mecsher/domain";

export type DispatchRow = {
  id: string;
  status: DispatchStatus;
  scheduledAt: string | null;
  needsSiteManager: boolean;
  siteManagerApprovedAt: string | null;
  emergencyOverride: boolean;
  accessConfirmedAt: string | null;
  accessDueAt: string | null;
  confirmationMode: string | null;
  createdAt: string;
  case: { id: string; caseNo: string; priority: Priority; status: CaseStatus };
  unit: string;
  site: string;
  travelZone: "A" | "B" | "C";
  members: { id: string; name: string; isLead: boolean }[];
};

export type DispatchField = {
  id: string;
  status: DispatchStatus;
  caseId: string;
  caseNo: string;
  caseStatus: CaseStatus;
  priority: Priority;
  unit: { code: string; model: string; serialNo: string; hourMeter: number };
  site: { name: string; lat: number; lng: number; timezone: string; ertContact: string; accessRequirements: Record<string, string>; travelZone: "A" | "B" | "C" };
  scheduledAt: string | null;
  readiness: Record<string, boolean> | null;
  notes: string | null;
  recommendation: { by: string; notes: string; parts: string; tools: string; skills: SystemArea[]; criteria: string[]; durationHours: number };
  accessInfo: Record<string, string> | null;
  confirmationMode: string | null;
  departedAt: string | null;
  arrivedAt: string | null;
  checkInDistanceM: number | null;
  workStartedAt: string | null;
  testRunAt: string | null;
  testRunPassed: boolean | null;
  testRunNotes: string | null;
  completedAt: string | null;
  isLead: boolean;
  members: { id: string; name: string; isLead: boolean; level: number; levelLabel?: string; homeSite?: string }[];
  additionalWork: { id: string; description: string; parts: string; extraDowntimeHours: number; status: string; createdAt: string }[];
  photos: { id: string; kind: "BEFORE" | "AFTER" | "PART" | "OTHER"; url: string; createdAt: string }[];
  mapsUrl: string;
  needsSiteManager?: boolean;
  siteManagerApprovedAt?: string | null;
  accessDueAt?: string | null;
  accessConfirmedAt?: string | null;
};

/** Keys stored in ClientSite.accessRequirements (seeded keys plus free-text notes from master data). */
export const ACCESS_LABEL: Record<string, string> = { induction: "Induksi", ppe: "APD", mcu: "MCU", permit: "Izin masuk", escort: "Escort", notes: "Catatan akses" };
