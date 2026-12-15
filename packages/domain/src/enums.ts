/**
 * Nilai enum bersama. Nama mengikuti DRD Bagian 18 (model data) supaya API, database,
 * dan tampilan memakai kosakata yang sama.
 */

export const ROLES = [
  "CLIENT_MECHANIC",
  "CLIENT_PIC",
  "SPECIALIST",
  "TECH_LEAD",
  "COORDINATOR",
  "SITE_MANAGER",
  "SUPER_ADMIN",
] as const;
export type Role = (typeof ROLES)[number];

export const CLIENT_ROLES: readonly Role[] = ["CLIENT_MECHANIC", "CLIENT_PIC"];
export const MECHANIC_ROLES: readonly Role[] = ["SPECIALIST", "TECH_LEAD"];
export const ADMIN_ROLES: readonly Role[] = ["COORDINATOR", "SITE_MANAGER", "TECH_LEAD", "SUPER_ADMIN"];
export const INTERNAL_ROLES: readonly Role[] = ["SPECIALIST", "TECH_LEAD", "COORDINATOR", "SITE_MANAGER", "SUPER_ADMIN"];

export const MODEL_FAMILIES = ["PC", "HD", "HM", "D", "WA", "GD", "ELECTRIC_DRIVE"] as const;
export type ModelFamily = (typeof MODEL_FAMILIES)[number];

export const SYSTEMS = [
  "ENGINE",
  "HYDRAULIC",
  "ELECTRICAL",
  "POWERTRAIN",
  "UNDERCARRIAGE",
  "BRAKE_STEERING",
  "AC_CABIN",
] as const;
export type SystemArea = (typeof SYSTEMS)[number];

export const UNIT_STATUSES = ["STOP", "DERATE", "RUNNING", "CONSULT"] as const;
export type UnitStatus = (typeof UNIT_STATUSES)[number];

export const CRITICALITIES = ["A", "B", "C"] as const;
export type Criticality = (typeof CRITICALITIES)[number];

export const PRIORITIES = ["P1", "P2", "P3", "P4"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const CASE_STATUSES = [
  "NEW",
  "AWAITING_SPECIALIST",
  "COORDINATOR_QUEUE",
  "REMOTE_ACTIVE",
  "WAITING_CLIENT",
  "ONSITE_PROPOSED",
  "ONSITE_APPROVAL",
  "ONSITE_SCHEDULED",
  "ONSITE_ACTIVE",
  "AWAITING_CONFIRMATION",
  "CLOSED",
  "REOPENED",
  "CANCELLED",
] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

/** Status yang dianggap masih berjalan (belum selesai atau batal). */
export const OPEN_CASE_STATUSES: readonly CaseStatus[] = CASE_STATUSES.filter(
  (s) => s !== "CLOSED" && s !== "CANCELLED",
);

export const RESOLUTION_TYPES = ["REMOTE_FIX", "TEMP_FIX", "ONSITE_FIX", "NO_FAULT_FOUND", "CLIENT_SELF_HANDLED"] as const;
export type ResolutionType = (typeof RESOLUTION_TYPES)[number];

export const DISPATCH_STATUSES = [
  "PROPOSED",
  "PENDING_APPROVAL",
  "APPROVED",
  "PREPARING",
  "EN_ROUTE",
  "ON_SITE",
  "WORKING",
  "WAITING",
  "TEST_RUN",
  "COMPLETED",
  "CANCELLED",
] as const;
export type DispatchStatus = (typeof DISPATCH_STATUSES)[number];

export const RISK_LEVELS = ["VISUAL", "MEASURE", "PHYSICAL"] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

export const AVAILABILITIES = ["AVAILABLE", "BUSY", "ON_CALL", "OFFLINE"] as const;
export type Availability = (typeof AVAILABILITIES)[number];

export const CAMERA_POLICIES = ["VIDEO", "PHOTO_ONLY", "NO_CAMERA"] as const;
export type CameraPolicy = (typeof CAMERA_POLICIES)[number];

export const TRAVEL_ZONES = ["A", "B", "C"] as const;
export type TravelZone = (typeof TRAVEL_ZONES)[number];

export const SERVICE_CALENDARS = ["BUSINESS_HOURS", "H24"] as const;
export type ServiceCalendar = (typeof SERVICE_CALENDARS)[number];

export const SLA_TARGETS = ["ACCEPT", "FIRST_RESPONSE", "DECISION", "ARRIVAL"] as const;
export type SlaTarget = (typeof SLA_TARGETS)[number];

export const APPROVAL_TYPES = ["DISPATCH_SITE_MANAGER", "ADDITIONAL_WORK", "KB_PUBLISH"] as const;
export type ApprovalType = (typeof APPROVAL_TYPES)[number];

export const APPROVAL_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const KB_STATUSES = ["DRAFT", "IN_REVIEW", "PUBLISHED", "RETIRED"] as const;
export type KbStatus = (typeof KB_STATUSES)[number];

export const ESCALATION_CRITERIA = ["E1", "E2", "E3", "E4", "E5", "E6", "E7"] as const;
export type EscalationCriterion = (typeof ESCALATION_CRITERIA)[number];

export const ASSIGNMENT_STATUSES = ["OFFERED", "ACCEPTED", "DECLINED", "EXPIRED", "CANCELLED", "INVITED"] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

export const MESSAGE_TYPES = ["TEXT", "IMAGE", "VIDEO", "DOCUMENT", "SYSTEM", "CARD"] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];

export const CARD_KINDS = ["REPORT_SUMMARY", "GUIDED_STEP", "SAFETY_CHECKLIST", "ONSITE_RECOMMENDATION", "RFU_REQUEST", "SNAPSHOT"] as const;
export type CardKind = (typeof CARD_KINDS)[number];
