import { z } from "zod";
import {
  AVAILABILITIES,
  CAMERA_POLICIES,
  CRITICALITIES,
  ESCALATION_CRITERIA,
  MODEL_FAMILIES,
  PRIORITIES,
  RESOLUTION_TYPES,
  RISK_LEVELS,
  SERVICE_CALENDARS,
  SYSTEMS,
  TRAVEL_ZONES,
  UNIT_STATUSES,
} from "./enums";
import { TIME_SCALE_MAX } from "./rules";

/** Skema validasi dipakai bersama: form di web dan body request di API. */

const text = (label: string, max = 2000) =>
  z.string({ required_error: `${label} wajib diisi.` }).trim().min(1, `${label} wajib diisi.`).max(max, `${label} terlalu panjang.`);

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Format email belum benar."),
  password: z.string().min(1, "Password wajib diisi."),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const createCaseSchema = z.object({
  unitId: z.string().min(1, "Pilih unit terlebih dahulu."),
  emergency: z.boolean(),
  unitStatus: z.enum(UNIT_STATUSES, { required_error: "Pilih status unit." }),
  safetyFlag: z.boolean(),
  symptomCategory: z.enum(SYSTEMS, { required_error: "Pilih kategori gejala." }),
  symptomText: text("Deskripsi gejala", 2000),
  faultCodes: z.array(z.string().trim().min(1).max(40)).max(10),
  hourMeter: z.coerce.number({ invalid_type_error: "HM harus berupa angka." }).int().min(0, "HM tidak boleh negatif."),
  attachmentIds: z.array(z.string()).max(10, "Maksimal 10 file."),
});
export type CreateCaseInput = z.infer<typeof createCaseSchema>;

export const reasonSchema = z.object({ reason: text("Alasan", 500) });
export type ReasonInput = z.infer<typeof reasonSchema>;

export const changePrioritySchema = z.object({
  priority: z.enum(PRIORITIES),
  reason: z.string().trim().max(500).optional(),
});
export type ChangePriorityInput = z.infer<typeof changePrioritySchema>;

export const assignSchema = z.object({ mechanicId: z.string().min(1, "Pilih spesialis.") });

export const inviteSchema = z.object({ mechanicId: z.string().min(1, "Pilih spesialis.") });

export const availabilitySchema = z.object({ availability: z.enum(AVAILABILITIES) });

export const sendMessageSchema = z.object({
  clientMsgId: z.string().min(8).max(64),
  internal: z.boolean().default(false),
  body: z.string().trim().max(4000).default(""),
  attachmentId: z.string().optional(),
});
export type SendMessageInput = z.infer<typeof sendMessageSchema>;

export const guidedStepSchema = z.object({
  instruction: text("Instruksi", 1000),
  referenceValue: z.string().trim().max(200).optional(),
  riskLevel: z.enum(RISK_LEVELS),
  mustOnsiteItemId: z.string().optional(),
});
export type GuidedStepInput = z.infer<typeof guidedStepSchema>;

export const guidedStepResultSchema = z.object({ result: text("Hasil", 1000) });

export const safetyChecklistSchema = z.object({
  items: z.array(z.object({ id: z.string(), checked: z.boolean() })).min(1),
});

export const resolveSchema = z.object({
  resolutionType: z.enum(RESOLUTION_TYPES, { required_error: "Pilih tipe penyelesaian." }),
  rootCauseSystem: z.enum(SYSTEMS, { required_error: "Pilih sistem." }),
  rootCauseComponent: text("Komponen", 200),
  rootCause: text("Akar masalah", 1000),
  action: text("Tindakan", 1000),
  partsRecommended: z.string().trim().max(500).default(""),
  partsUsed: z.string().trim().max(500).default(""),
});
export type ResolveInput = z.infer<typeof resolveSchema>;

export const proposeOnsiteSchema = z.object({
  criteria: z.array(z.enum(ESCALATION_CRITERIA)).min(1, "Pilih minimal satu kriteria."),
  skills: z.array(z.enum(SYSTEMS)).min(1, "Pilih minimal satu sistem."),
  tools: z.string().trim().max(500).default(""),
  parts: z.string().trim().max(500).default(""),
  durationHours: z.coerce.number().min(0.5, "Durasi minimal 0,5 jam.").max(240),
  notes: text("Diagnosis singkat", 1000),
  mustOnsiteItemId: z.string().optional(),
});
export type ProposeOnsiteInput = z.infer<typeof proposeOnsiteSchema>;

export const readinessKeys = ["team", "transport", "access", "ppe", "tools", "parts", "escort"] as const;
export const READINESS_LABEL: Record<(typeof readinessKeys)[number], string> = {
  team: "Anggota tim & kompetensi",
  transport: "Kendaraan/tiket perjalanan",
  access: "Status induksi & izin masuk site klien per anggota",
  ppe: "APD khusus",
  tools: "Tools & alat diagnostik",
  parts: "Part yang dibawa",
  escort: "Kontak pendamping di site klien",
};

export const scheduleDispatchSchema = z.object({
  memberIds: z.array(z.string()).min(1, "Pilih minimal satu anggota tim."),
  leadId: z.string().min(1, "Pilih pemimpin tim."),
  scheduledAt: z.string().min(1, "Isi jadwal berangkat."),
  readiness: z.record(z.enum(readinessKeys), z.boolean()),
  notes: z.string().trim().max(1000).default(""),
});
export type ScheduleDispatchInput = z.infer<typeof scheduleDispatchSchema>;

export const confirmAccessSchema = z.object({
  induction: text("Info induksi", 300),
  escort: text("Pendamping", 200),
  entryPermit: z.string().trim().max(300).default(""),
  notes: z.string().trim().max(500).default(""),
});
export type ConfirmAccessInput = z.infer<typeof confirmAccessSchema>;

export const manualAccessSchema = z.object({ notes: text("Catatan konfirmasi", 500) });

export const checkInSchema = z.object({
  lat: z.number().optional(),
  lng: z.number().optional(),
  accuracy: z.number().optional(),
});

export const startWorkSchema = z.object({
  jsa: z.literal(true, { errorMap: () => ({ message: "Konfirmasi JSA terlebih dahulu." }) }),
  ptw: z.literal(true, { errorMap: () => ({ message: "Konfirmasi izin kerja terlebih dahulu." }) }),
  loto: z.literal(true, { errorMap: () => ({ message: "Konfirmasi LOTO terlebih dahulu." }) }),
});

export const additionalWorkSchema = z.object({
  description: text("Deskripsi pekerjaan tambahan", 1000),
  parts: z.string().trim().max(500).default(""),
  extraDowntimeHours: z.coerce.number().min(0).max(240),
});
export type AdditionalWorkInput = z.infer<typeof additionalWorkSchema>;

export const testRunSchema = z.object({
  passed: z.boolean(),
  notes: text("Catatan test run", 1000),
});

export const signReportSchema = z.object({
  signerName: text("Nama penanda tangan", 120),
  signature: z.string().startsWith("data:image/png;base64,", "Tanda tangan belum dibuat."),
});

export const rfuSchema = z.object({
  rating: z.coerce.number().int().min(1, "Beri rating 1 sampai 5.").max(5),
  comment: z.string().trim().max(1000).default(""),
});

export const kbArticleSchema = z.object({
  title: text("Judul", 200),
  modelFamily: z.enum(MODEL_FAMILIES),
  system: z.enum(SYSTEMS),
  faultCodes: z.array(z.string().trim().min(1).max(40)).max(20),
  symptoms: text("Gejala", 2000),
  steps: text("Langkah penanganan", 6000),
  safetyNotes: z.string().trim().max(2000).default(""),
  sourceCaseIds: z.array(z.string()).max(10).default([]),
});
export type KbArticleInput = z.infer<typeof kbArticleSchema>;

export const approvalDecisionSchema = z.object({ comment: z.string().trim().max(500).default("") });

export const timeScaleSchema = z.object({ scale: z.coerce.number().int().min(1).max(TIME_SCALE_MAX) });

export const serviceSiteSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z]{2,5}$/, "Kode 2 sampai 5 huruf."),
  name: text("Nama", 120),
  timezone: text("Zona waktu", 60),
  serviceCalendar: z.enum(SERVICE_CALENDARS),
  businessStart: z.string().regex(/^\d{2}:\d{2}$/),
  businessEnd: z.string().regex(/^\d{2}:\d{2}$/),
});

export const clientSiteSchema = z.object({
  clientId: z.string().min(1),
  name: text("Nama site", 120),
  timezone: text("Zona waktu", 60),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  primaryServiceSiteId: z.string().min(1),
  backupServiceSiteId: z.string().min(1),
  travelZone: z.enum(TRAVEL_ZONES),
  cameraPolicy: z.enum(CAMERA_POLICIES),
  ertContact: text("Kontak ERT", 200),
  accessRequirements: z.string().trim().max(1000).default(""),
});

export const unitSchema = z.object({
  clientSiteId: z.string().min(1),
  unitCode: z.string().trim().toUpperCase().min(2).max(20),
  modelFamily: z.enum(MODEL_FAMILIES),
  model: text("Model", 40),
  serialNo: text("Nomor seri", 40),
  year: z.coerce.number().int().min(1990).max(2100),
  hourMeter: z.coerce.number().int().min(0),
  criticality: z.enum(CRITICALITIES),
});

export const warrantySchema = z.object({
  warrantyNo: text("Nomor Garansi Plus", 40),
  startDate: z.string().min(1),
  endDate: z.string().min(1),
  hmLimit: z.coerce.number().int().min(0).optional().nullable(),
});

export const competencySchema = z.object({
  mechanicId: z.string().min(1),
  modelFamily: z.enum(MODEL_FAMILIES),
  system: z.enum(SYSTEMS),
  level: z.coerce.number().int().min(1).max(4),
  certificateNo: text("Nomor sertifikat", 40),
  validUntil: z.string().min(1),
});

export const onCallShiftSchema = z.object({
  mechanicId: z.string().min(1),
  serviceSiteId: z.string().min(1),
  startAt: z.string().min(1),
  endAt: z.string().min(1),
});

export const clientUserSchema = z.object({
  name: text("Nama", 120),
  email: z.string().trim().toLowerCase().email("Format email belum benar."),
  isPartner: z.boolean(),
  scopeSiteIds: z.array(z.string()).min(1, "Pilih minimal satu site."),
});
