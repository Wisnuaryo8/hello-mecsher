import type {
  Availability,
  CameraPolicy,
  CaseStatus,
  Criticality,
  DispatchStatus,
  ModelFamily,
  Priority,
  ResolutionType,
  RiskLevel,
  Role,
  SlaTarget,
  SystemArea,
  TravelZone,
  UnitStatus,
} from "@mecsher/domain";

/** Bentuk respons API yang dipakai halaman. Sumber kebenaran ada di apps/api. */

export type Me = {
  id: string;
  name: string;
  email: string;
  role: Role;
  organization: string | null;
  isPartner: boolean;
  client: { id: string; name: string } | null;
  serviceSite: { id: string; code: string; name: string; timezone: string } | null;
  sites: { id: string; name: string; timezone: string; cameraPolicy: CameraPolicy; ertContact: string }[];
  mechanic: { level: number; availability: Availability; employeeNo: string; homeServiceSite: string } | null;
  needsTerms: boolean;
  demoBy: string | null;
  demoMode: boolean;
};

export type Warranty = { active: boolean; label: string; endDate: string | null };

export type CaseSummary = {
  id: string;
  caseNo: string;
  status: CaseStatus;
  statusText?: string;
  priority: Priority;
  unitStatus: UnitStatus;
  symptomCategory: SystemArea;
  symptomText: string;
  warrantyCovered: boolean;
  warrantyLabel: string;
  outsideServiceHours: boolean;
  createdAt: string;
  updatedAt: string;
  unit: { id: string; unitCode: string; model: string; modelFamily: ModelFamily };
  clientSite: { id: string; name: string; timezone: string; serviceSite: string };
  client: { id: string; name: string };
  specialist: { id: string; name: string } | null;
  offers?: { name: string; expiresAt: string | null }[];
  sla: { target: SlaTarget; dueAt: string; breachedAt: string | null; pausedAt: string | null } | null;
  breached: boolean;
  dispatchStatus: DispatchStatus | null;
  stopWorkActive: boolean;
};

export type SpecialistProfile = {
  id: string;
  name: string;
  level: number;
  levelLabel: string;
  homeSite: string;
  competencies: { system: SystemArea; level: number; validUntil: string }[];
};

export type Timer = { id: string; target: SlaTarget; startedAt: string; dueAt: string; minutes: number; metAt: string | null; breachedAt: string | null; pausedAt: string | null };

export type Step = {
  id: string;
  seq: number;
  instruction: string;
  referenceValue: string | null;
  riskLevel: RiskLevel;
  status: "SENT" | "DONE";
  clientResult: string | null;
  completedAt: string | null;
  completedBy: string | null;
  createdAt: string;
};

export type DispatchInfo = {
  id: string;
  status: DispatchStatus;
  recommendation: { criteria: string[]; skills: SystemArea[]; tools: string; parts: string; durationHours: number; notes: string; by: string };
  scheduledAt: string | null;
  readiness?: Record<string, boolean> | null;
  notes?: string | null;
  needsSiteManager: boolean;
  siteManagerReason?: string | null;
  siteManagerApprovedAt: string | null;
  emergencyOverride: boolean;
  accessRequestedAt: string | null;
  accessDueAt: string | null;
  accessConfirmedAt: string | null;
  accessInfo: Record<string, string> | null;
  confirmationMode: string | null;
  departedAt: string | null;
  arrivedAt: string | null;
  checkInDistanceM?: number | null;
  workStartedAt: string | null;
  testRunAt: string | null;
  testRunPassed: boolean | null;
  testRunNotes: string | null;
  completedAt: string | null;
  members: { id: string; name: string; isLead: boolean; level: number; levelLabel: string; homeSite: string }[];
  additionalWork: { id: string; description: string; parts: string; extraDowntimeHours: number; status: string; createdAt: string }[];
  photos: { id: string; kind: string; url: string; createdAt: string }[];
};

export type CaseDetail = {
  id: string;
  caseNo: string;
  status: CaseStatus;
  statusText: string;
  priority: Priority;
  priorityReason: string;
  unitStatus: UnitStatus;
  safetyFlag: boolean;
  emergency: boolean;
  symptomCategory: SystemArea;
  symptomText: string;
  faultCodes: string[];
  hourMeter: number;
  outsideServiceHours: boolean;
  warrantyCovered: boolean;
  warrantyLabel: string;
  createdAt: string;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  rfuAt: string | null;
  closedAt: string | null;
  reopenCount: number;
  mustOnsite: boolean;
  mustOnsiteItemId: string | null;
  stopWorkActive: boolean;
  stopWorks: { id: string; reason: string; createdAt: string; resolvedAt: string | null; actor: string }[];
  rating: number | null;
  ratingComment?: string | null;
  diagnosis: {
    resolutionType: ResolutionType;
    resolutionLabel: string;
    rootCauseSystem: SystemArea | null;
    rootCauseComponent: string | null;
    rootCause: string | null;
    action: string | null;
    partsRecommended: string | null;
    partsUsed: string | null;
  } | null;
  reporter: { id: string; name: string } | null;
  unit: { id: string; unitCode: string; model: string; modelFamily: ModelFamily; serialNo: string; hourMeter: number; criticality: Criticality; brand: string };
  warranty: Warranty;
  client: { id: string; name: string };
  clientSite: {
    id: string;
    name: string;
    timezone: string;
    travelZone: TravelZone;
    cameraPolicy: CameraPolicy;
    ertContact: string;
    accessRequirements: Record<string, string>;
    lat?: number;
    lng?: number;
  };
  serviceSite: { id: string; code: string; name: string; calendar: "BUSINESS_HOURS" | "H24" };
  specialist: SpecialistProfile | null;
  secondOpinions: SpecialistProfile[];
  offers?: { id: string; name: string; status: string; offeredAt: string; expiresAt: string | null; declinedReason: string | null; round: number }[];
  myOffer: { expiresAt: string | null } | null;
  timers: Timer[];
  history: { id: string; from: CaseStatus | null; to: CaseStatus; at: string; reason: string | null; actor: string }[];
  steps: Step[];
  safetyChecklist: { confirmedAt: string; confirmedBy: string; items: { id: string; label: string }[] } | null;
  activeSession: { id: string; startedAt: string; dataSaverUsed: boolean } | null;
  sessions: {
    id: string;
    startedAt: string;
    endedAt: string | null;
    participants: { id: string; name: string; role: string }[];
    quality?: { durationSec?: number; avgRttMs?: number | null; avgLossPct?: number | null; poorShare?: number | null; reconnects?: number } | null;
    dataSaverUsed: boolean;
    snapshots: { id: string; url: string; createdAt: string }[];
  }[];
  dispatch: DispatchInfo | null;
  report: { signedAt: string | null; signerName: string | null } | null;
  evidence: { id: string; url: string; fileName: string; mime: string }[];
  unitHistory: { id: string; caseNo: string; status: CaseStatus; priority: Priority; symptomCategory: SystemArea; resolutionType: ResolutionType | null; rootCause: string | null; createdAt: string }[];
  kbSuggestions: { id: string; title: string; modelFamily: ModelFamily; system: SystemArea; faultCodes: string[]; isPlaceholder: boolean }[];
  parent: { id: string; caseNo: string } | null;
  followUps: { id: string; caseNo: string; status: CaseStatus }[];
  chatReadOnly: boolean;
  permissions: {
    chat: boolean;
    internalNotes: boolean;
    video: "video" | "audio" | null;
    accept: boolean;
    cancel: boolean;
    changePriority: boolean;
    assign: boolean;
    invite: boolean;
    requestClient: boolean;
    resumeRemote: boolean;
    resolve: boolean;
    proposeOnsite: boolean;
    markMustOnsite: boolean;
    sendSteps: boolean;
    physicalBlockedReason: string | null;
    physicalAllowed: boolean;
    doSteps: boolean;
    safetyChecklist: boolean;
    confirmRfu: boolean;
    reopen: boolean;
    stopWork: boolean;
    resumeWork: boolean;
    confirmAccess: boolean;
    manualAccess: boolean;
    scheduleDispatch: boolean;
    cancelDispatch: boolean;
    fieldMode: boolean;
    signReport: boolean;
    viewReport: boolean;
    createKb: boolean;
  };
};

export type Message = {
  id: string;
  seq: number;
  type: "TEXT" | "IMAGE" | "VIDEO" | "DOCUMENT" | "SYSTEM" | "CARD";
  body: string;
  card: Record<string, unknown> | null;
  createdAt: string;
  clientMsgId: string | null;
  sender: { id: string; name: string; role: Role | null } | null;
  attachment: { id: string; url: string; fileName: string; mime: string; size: number } | null;
  pending?: boolean;
  failed?: boolean;
};

export type Unit = {
  id: string;
  unitCode: string;
  brand: string;
  model: string;
  modelFamily: ModelFamily;
  serialNo: string;
  year: number;
  hourMeter: number;
  criticality: Criticality;
  clientSite: { id: string; name: string; timezone: string };
  warranty: Warranty;
  openCases: number;
  qrToken?: string;
};

export type Offer = {
  caseId: string;
  caseNo: string;
  priority: Priority;
  expiresAt: string | null;
  offeredAt: string;
  unit: string;
  modelFamily: ModelFamily;
  unitStatus: UnitStatus;
  symptom: string;
  symptomText: string;
  site: string;
  client: string;
  warrantyLabel: string;
  faultCodes: string[];
};

export type Notification = { id: string; type: string; title: string; body: string; link: string | null; urgent: boolean; readAt: string | null; createdAt: string };

export type MechanicRow = {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: string;
  employeeNo: string;
  level: number;
  levelLabel: string;
  availability: Availability;
  onCallNow: boolean;
  homeSite: { id: string; code: string; name: string };
  activeCases: number;
  activeVideo: number;
  competencies: { id: string; modelFamily: ModelFamily; system: SystemArea; level: number; certificateNo: string; validUntil: string; active: boolean }[];
};
