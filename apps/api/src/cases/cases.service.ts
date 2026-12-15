import { Injectable } from "@nestjs/common";
import type { Prisma, Priority } from "@prisma/client";
import {
  CERT_LEVEL_LABEL_DEFAULT,
  CLIENT_STATUS_LABEL,
  DEFAULT_PARAMS,
  OPEN_CASE_STATUSES,
  PRIORITY_LABEL,
  PRIORITY_RANK,
  RESOLUTION_LABEL,
  SYSTEM_LABEL,
  UNIT_STATUS_LABEL,
  computePriority,
  fillLabel,
  isPriorityRaise,
  warrantyActive,
  type CreateCaseInput,
  type ResolveInput,
} from "@mecsher/domain";
import { AccessService } from "../common/access.service";
import { isClient, isCoordinatorish, type AuthUser } from "../common/auth";
import { AuditService } from "../common/audit.service";
import { NotificationsService } from "../common/notifications";
import { PrismaService } from "../common/prisma.service";
import { badRequest, conflict, forbidden, notFound } from "../common/problem";
import { SettingsService } from "../common/settings.service";
import { KbService } from "../kb/kb.service";
import { CaseStateService, SlaService } from "./case-state.service";
import { ChatService } from "./chat";
import { MatchingService } from "./matching.service";

const fmtDate = (d: Date, tz = "Asia/Makassar") =>
  new Intl.DateTimeFormat("id-ID", { timeZone: tz, day: "2-digit", month: "2-digit", year: "numeric" }).format(d).replace(/\//g, "-");

export function warrantyInfo(warranties: { startDate: Date; endDate: Date; hmLimit: number | null }[], hourMeter: number) {
  const w = [...warranties].sort((a, b) => b.endDate.getTime() - a.endDate.getTime())[0];
  const active = warrantyActive(w, hourMeter);
  if (!w) return { active: false, label: "Di luar cakupan Garansi Plus", endDate: null };
  return active
    ? { active, label: `Garansi Plus aktif s.d. ${fmtDate(w.endDate)}`, endDate: w.endDate }
    : { active, label: `Di luar cakupan Garansi Plus (berakhir ${fmtDate(w.endDate)})`, endDate: w.endDate };
}

const ACTIVE_FOR_VIDEO = ["REMOTE_ACTIVE", "WAITING_CLIENT", "ONSITE_PROPOSED", "ONSITE_APPROVAL", "ONSITE_SCHEDULED", "ONSITE_ACTIVE"];

@Injectable()
export class CasesService {
  private idempotency = new Map<string, { caseId: string; at: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly state: CaseStateService,
    private readonly sla: SlaService,
    private readonly chat: ChatService,
    private readonly matching: MatchingService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly kb: KbService,
  ) {}

  /* ------------------------------------------------------------------ */
  /* Lapor kasus                                                         */
  /* ------------------------------------------------------------------ */

  async create(user: AuthUser, input: CreateCaseInput, idempotencyKey?: string, opts: { parentCaseId?: string; reporterId?: string } = {}) {
    if (idempotencyKey) {
      const hit = this.idempotency.get(`${user.id}:${idempotencyKey}`);
      if (hit && Date.now() - hit.at < 86_400_000) return this.detail(user, hit.caseId);
    }
    const unit = await this.prisma.unit.findUnique({
      where: { id: input.unitId },
      include: { clientSite: { include: { primaryServiceSite: true, client: true } }, warranties: true },
    });
    const inScope =
      unit &&
      (user.role === "SUPER_ADMIN" ||
        isCoordinatorish(user) ||
        opts.parentCaseId ||
        (user.clientId === unit.clientSite.clientId && user.scopeSiteIds.includes(unit.clientSiteId)));
    if (!unit || !inScope) throw notFound("Unit tidak ditemukan.");

    const matrix = await this.settings.priorityMatrix();
    const { priority, reason } = computePriority(input.unitStatus, unit.criticality, input.safetyFlag || input.emergency, matrix);
    const hm = Math.max(input.hourMeter, 0);
    const warranty = warrantyInfo(unit.warranties, hm);
    if (hm > unit.hourMeter) await this.prisma.unit.update({ where: { id: unit.id }, data: { hourMeter: hm } });

    const site = unit.clientSite;
    const datePart = new Intl.DateTimeFormat("en-CA", { timeZone: site.timezone, year: "numeric", month: "2-digit", day: "2-digit" })
      .format(new Date())
      .replace(/-/g, "");
    const prefix = `${site.primaryServiceSite.code}-C-${datePart}-`;
    const outside = await this.sla.outsideServiceHours(site.id, priority);

    let created: { id: string } | null = null;
    for (let attempt = 0; attempt < 5 && !created; attempt++) {
      const count = await this.prisma.case.count({ where: { caseNo: { startsWith: prefix } } });
      try {
        created = await this.prisma.case.create({
          data: {
            caseNo: `${prefix}${String(count + 1 + attempt).padStart(4, "0")}`,
            clientId: site.clientId,
            clientSiteId: site.id,
            unitId: unit.id,
            warrantyCovered: warranty.active,
            warrantyLabel: warranty.label,
            reportedById: opts.reporterId ?? user.id,
            emergency: input.emergency,
            unitStatus: input.unitStatus,
            safetyFlag: input.safetyFlag,
            priority,
            priorityReason: input.emergency && !input.safetyFlag ? "Ada cedera, api, atau bahaya langsung" : reason,
            symptomCategory: input.symptomCategory,
            symptomText: input.symptomText,
            faultCodes: input.faultCodes,
            hourMeter: hm,
            outsideServiceHours: outside,
            parentCaseId: opts.parentCaseId,
            attachments: { create: input.attachmentIds.map((attachmentId) => ({ attachmentId })) },
            history: { create: { toStatus: "NEW", actorId: user.id, reason: "Laporan dibuat" } },
          },
        });
      } catch (e) {
        if ((e as { code?: string }).code !== "P2002") throw e;
      }
    }
    if (!created) throw conflict("Nomor kasus bentrok. Coba kirim ulang.");
    const caseId = created.id;
    if (idempotencyKey) this.idempotency.set(`${user.id}:${idempotencyKey}`, { caseId, at: Date.now() });

    await this.chat.ensureConversations(caseId);
    await this.chat.system(caseId, "Ringkasan laporan", {
      kind: "REPORT_SUMMARY",
      unit: `${unit.unitCode} ${unit.model}`,
      unitStatus: UNIT_STATUS_LABEL[input.unitStatus],
      symptom: SYSTEM_LABEL[input.symptomCategory],
      text: input.symptomText,
      faultCodes: input.faultCodes,
      hourMeter: hm,
      priority,
      warranty: warranty.label,
      safetyFlag: input.safetyFlag,
      emergency: input.emergency,
    });
    for (const target of ["ACCEPT", "FIRST_RESPONSE", "DECISION"] as const) await this.sla.start(caseId, target);
    await this.audit.log(user, "case.create", { type: "case", id: caseId }, { caseId, after: { priority, warranty: warranty.active } });

    const c = await this.prisma.case.findUniqueOrThrow({ where: { id: caseId } });
    if (priority === "P1" || priority === "P2") {
      const [pics, coords] = await Promise.all([
        this.access.clientUsersFor(site.clientId, site.id, ["CLIENT_PIC"]),
        this.access.coordinatorsFor([site.primaryServiceSiteId, site.backupServiceSiteId]),
      ]);
      const note = {
        type: "case.created",
        title: `Kasus ${PRIORITY_LABEL[priority]}: ${unit.unitCode} ${unit.model}`,
        body: `${c.caseNo}, ${site.name}. ${warranty.label}.`,
      };
      await this.notifications.notify(pics, { ...note, link: `/kasus/${caseId}` });
      await this.notifications.notify(coords, { ...note, link: `/admin/kasus/${caseId}`, urgent: priority === "P1" });
    }
    await this.notifications.notify([c.reportedById], {
      type: "case.created",
      title: `Laporan ${c.caseNo} terkirim`,
      body: `Prioritas ${PRIORITY_LABEL[priority]}. Kami sedang mencarikan spesialis.`,
      link: `/kasus/${caseId}`,
    });
    await this.matching.offerNext(caseId);
    return this.detail(user, caseId);
  }

  /* ------------------------------------------------------------------ */
  /* Daftar                                                              */
  /* ------------------------------------------------------------------ */

  private listInclude = {
    unit: true,
    clientSite: { include: { primaryServiceSite: true } },
    client: true,
    assignments: { where: { status: { in: ["ACCEPTED", "OFFERED"] as const }, endedAt: null }, include: { mechanic: { include: { user: true } } } },
    timers: { where: { metAt: null, cancelledAt: null }, orderBy: { dueAt: "asc" as const } },
    dispatches: { orderBy: { createdAt: "desc" as const }, take: 1 },
  } satisfies Prisma.CaseInclude;

  private summarize(c: Prisma.CaseGetPayload<{ include: CasesService["listInclude"] }>, viewer: AuthUser) {
    const primary = c.assignments.find((a) => a.status === "ACCEPTED" && a.role === "PRIMARY");
    const nextTimer = c.timers.find((t) => !t.breachedAt) ?? c.timers[0];
    const statusText = isClient(viewer)
      ? fillLabel(CLIENT_STATUS_LABEL[c.status], { specialist: primary?.mechanic.user.name ?? "spesialis", sla: "" }).replace(/, respons dalam $/, "")
      : undefined;
    return {
      id: c.id,
      caseNo: c.caseNo,
      status: c.status,
      statusText,
      priority: c.priority,
      unitStatus: c.unitStatus,
      symptomCategory: c.symptomCategory,
      symptomText: c.symptomText,
      warrantyCovered: c.warrantyCovered,
      warrantyLabel: c.warrantyLabel,
      outsideServiceHours: c.outsideServiceHours,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
      unit: { id: c.unit.id, unitCode: c.unit.unitCode, model: c.unit.model, modelFamily: c.unit.modelFamily },
      clientSite: { id: c.clientSite.id, name: c.clientSite.name, timezone: c.clientSite.timezone, serviceSite: c.clientSite.primaryServiceSite.code },
      client: { id: c.client.id, name: c.client.name },
      specialist: primary ? { id: primary.mechanicId, name: primary.mechanic.user.name } : null,
      offers: isClient(viewer)
        ? undefined
        : c.assignments.filter((a) => a.status === "OFFERED").map((a) => ({ name: a.mechanic.user.name, expiresAt: a.expiresAt })),
      sla: nextTimer ? { target: nextTimer.target, dueAt: nextTimer.dueAt, breachedAt: nextTimer.breachedAt, pausedAt: nextTimer.pausedAt } : null,
      breached: c.timers.some((t) => t.breachedAt),
      dispatchStatus: c.dispatches[0]?.status ?? null,
      stopWorkActive: c.stopWorkActive,
    };
  }

  async list(user: AuthUser, q: { open?: boolean; priority?: string; status?: string; search?: string; unitId?: string; take?: number }) {
    const where: Prisma.CaseWhereInput = {
      AND: [
        this.access.caseWhere(user),
        q.open === true ? { status: { in: [...OPEN_CASE_STATUSES] } } : q.open === false ? { status: { in: ["CLOSED", "CANCELLED"] } } : {},
        q.priority ? { priority: q.priority as Priority } : {},
        q.status ? { status: q.status as Prisma.EnumCaseStatusFilter["equals"] } : {},
        q.unitId ? { unitId: q.unitId } : {},
        q.search
          ? {
              OR: [
                { caseNo: { contains: q.search, mode: "insensitive" } },
                { unit: { unitCode: { contains: q.search, mode: "insensitive" } } },
                { symptomText: { contains: q.search, mode: "insensitive" } },
              ],
            }
          : {},
      ],
    };
    const rows = await this.prisma.case.findMany({ where, include: this.listInclude, orderBy: { createdAt: "desc" }, take: q.take ?? 200 });
    const items = rows.map((r) => this.summarize(r, user));
    if (q.open) {
      items.sort((a, b) => {
        const p = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
        if (p) return p;
        const da = a.sla ? new Date(a.sla.dueAt).getTime() : Infinity;
        const db = b.sla ? new Date(b.sla.dueAt).getTime() : Infinity;
        return da - db;
      });
    }
    return items;
  }

  async offers(user: AuthUser) {
    const rows = await this.prisma.caseAssignment.findMany({
      where: { mechanicId: user.id, status: "OFFERED", role: "PRIMARY" },
      include: { case: { include: { unit: true, clientSite: true, client: true } } },
      orderBy: { offeredAt: "asc" },
    });
    return rows.map((a) => ({
      caseId: a.caseId,
      caseNo: a.case.caseNo,
      priority: a.case.priority,
      expiresAt: a.expiresAt,
      offeredAt: a.offeredAt,
      unit: `${a.case.unit.unitCode} ${a.case.unit.model}`,
      modelFamily: a.case.unit.modelFamily,
      unitStatus: a.case.unitStatus,
      symptom: SYSTEM_LABEL[a.case.symptomCategory],
      symptomText: a.case.symptomText,
      site: a.case.clientSite.name,
      client: a.case.client.name,
      warrantyLabel: a.case.warrantyLabel,
      faultCodes: a.case.faultCodes,
    }));
  }

  /* ------------------------------------------------------------------ */
  /* Detail                                                              */
  /* ------------------------------------------------------------------ */

  async detail(user: AuthUser, id: string) {
    await this.access.caseOr404(user, id);
    const c = await this.prisma.case.findUniqueOrThrow({
      where: { id },
      include: {
        unit: { include: { warranties: true } },
        clientSite: { include: { primaryServiceSite: true, backupServiceSite: true } },
        client: true,
        assignments: { include: { mechanic: { include: { user: true, homeServiceSite: true, competencies: true } } }, orderBy: { offeredAt: "asc" } },
        history: { orderBy: { createdAt: "asc" } },
        timers: { orderBy: { startedAt: "asc" } },
        steps: { orderBy: { seq: "asc" } },
        checklists: { orderBy: { confirmedAt: "desc" }, take: 1 },
        sessions: { orderBy: { startedAt: "desc" }, include: { snapshots: { include: { attachment: true } } } },
        dispatches: {
          orderBy: { createdAt: "desc" },
          include: {
            members: { include: { mechanic: { include: { user: true, homeServiceSite: true } } } },
            additionalWork: { orderBy: { createdAt: "asc" } },
            photos: { include: { attachment: true } },
          },
        },
        report: true,
        attachments: { include: { attachment: true } },
        stopWorks: { orderBy: { createdAt: "desc" } },
        parent: { select: { id: true, caseNo: true } },
        followUps: { select: { id: true, caseNo: true, status: true } },
      },
    });

    const internal = this.access.isInternal(user);
    const client = isClient(user);
    const levels = (await this.settings.certLevels()) ?? CERT_LEVEL_LABEL_DEFAULT;
    const params = (await this.settings.params()) ?? DEFAULT_PARAMS;
    const actorIds = [
      ...new Set(
        [...c.history.map((h) => h.actorId), c.reportedById, ...c.steps.map((s) => s.completedById), ...c.checklists.map((k) => k.confirmedById)].filter(
          (x): x is string => !!x,
        ),
      ),
    ];
    const actors = new Map(
      (await this.prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, role: true } })).map((u) => [u.id, u]),
    );

    const primary = c.assignments.find((a) => a.role === "PRIMARY" && a.status === "ACCEPTED" && !a.endedAt);
    const isPrimary = primary?.mechanicId === user.id;
    const participant = await this.access.canParticipate(user, id);
    const myOffer = c.assignments.find((a) => a.mechanicId === user.id && a.status === "OFFERED");
    const dispatch = c.dispatches.find((d) => d.status !== "CANCELLED") ?? null;
    const isMember = !!dispatch?.members.some((m) => m.mechanicId === user.id);
    const activeSession = c.sessions.find((s) => !s.endedAt) ?? null;
    const lastChecklist = c.checklists[0] ?? null;
    const reopenWindow = c.closedAt ? Date.now() - c.closedAt.getTime() < params.reopenDays * 86_400_000 : false;
    const open = !["CLOSED", "CANCELLED"].includes(c.status);
    const chatReadOnly =
      c.status === "CANCELLED" || (c.status === "CLOSED" && !!c.closedAt && Date.now() - c.closedAt.getTime() > params.chatReadOnlyDays * 86_400_000);

    const specialistProfile = (a: (typeof c.assignments)[number]) => ({
      id: a.mechanicId,
      name: a.mechanic.user.name,
      level: a.mechanic.level,
      levelLabel: levels[a.mechanic.level] ?? `L${a.mechanic.level}`,
      homeSite: a.mechanic.homeServiceSite.name,
      competencies: a.mechanic.competencies
        .filter((k) => k.modelFamily === c.unit.modelFamily && k.validUntil > new Date())
        .map((k) => ({ system: k.system, level: k.level, validUntil: k.validUntil })),
    });

    const nextOpenTimer = c.timers.filter((t) => !t.metAt && !t.cancelledAt).sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())[0];
    const statusText = fillLabel(CLIENT_STATUS_LABEL[c.status], {
      specialist: primary?.mechanic.user.name,
      sla: nextOpenTimer && c.status === "AWAITING_SPECIALIST" ? "{countdown}" : "",
      eta: dispatch?.scheduledAt
        ? new Intl.DateTimeFormat("id-ID", { timeZone: c.clientSite.timezone, dateStyle: "medium", timeStyle: "short" }).format(dispatch.scheduledAt)
        : "-",
    });

    const unitHistory =
      client && user.role === "CLIENT_MECHANIC"
        ? []
        : await this.prisma.case.findMany({
            where: { unitId: c.unitId, id: { not: c.id } },
            orderBy: { createdAt: "desc" },
            take: 10,
            select: { id: true, caseNo: true, status: true, priority: true, symptomCategory: true, resolutionType: true, rootCause: true, createdAt: true },
          });

    const kbSuggestions = await this.kb.suggest({ modelFamily: c.unit.modelFamily, system: c.symptomCategory, faultCodes: c.faultCodes, text: c.symptomText });

    const canManage = user.role === "COORDINATOR" || user.role === "SITE_MANAGER" || user.role === "SUPER_ADMIN";
    const physicalBlocked = c.mustOnsite || !lastChecklist;

    return {
      id: c.id,
      caseNo: c.caseNo,
      status: c.status,
      statusText,
      priority: c.priority,
      priorityReason: c.priorityReason,
      unitStatus: c.unitStatus,
      safetyFlag: c.safetyFlag,
      emergency: c.emergency,
      symptomCategory: c.symptomCategory,
      symptomText: c.symptomText,
      faultCodes: c.faultCodes,
      hourMeter: c.hourMeter,
      outsideServiceHours: c.outsideServiceHours,
      warrantyCovered: c.warrantyCovered,
      warrantyLabel: c.warrantyLabel,
      createdAt: c.createdAt,
      firstResponseAt: c.firstResponseAt,
      resolvedAt: c.resolvedAt,
      rfuAt: c.rfuAt,
      closedAt: c.closedAt,
      reopenCount: c.reopenCount,
      mustOnsite: c.mustOnsite,
      mustOnsiteItemId: c.mustOnsiteItemId,
      stopWorkActive: c.stopWorkActive,
      stopWorks: c.stopWorks.map((s) => ({
        id: s.id,
        reason: s.reason,
        createdAt: s.createdAt,
        resolvedAt: s.resolvedAt,
        actor: actors.get(s.actorId)?.name ?? "Pengguna",
      })),
      rating: c.rating,
      ratingComment: internal ? c.ratingComment : undefined,
      diagnosis: c.resolutionType
        ? {
            resolutionType: c.resolutionType,
            resolutionLabel: RESOLUTION_LABEL[c.resolutionType],
            rootCauseSystem: c.rootCauseSystem,
            rootCauseComponent: c.rootCauseComponent,
            rootCause: c.rootCause,
            action: c.actionTaken,
            partsRecommended: c.partsRecommended,
            partsUsed: c.partsUsed,
          }
        : null,
      reporter: actors.get(c.reportedById) ? { id: c.reportedById, name: actors.get(c.reportedById)!.name } : null,
      unit: {
        id: c.unit.id,
        unitCode: c.unit.unitCode,
        model: c.unit.model,
        modelFamily: c.unit.modelFamily,
        serialNo: c.unit.serialNo,
        hourMeter: c.unit.hourMeter,
        criticality: c.unit.criticality,
        brand: c.unit.brand,
      },
      warranty: warrantyInfo(c.unit.warranties, c.hourMeter),
      client: { id: c.client.id, name: c.client.name },
      clientSite: {
        id: c.clientSite.id,
        name: c.clientSite.name,
        timezone: c.clientSite.timezone,
        travelZone: c.clientSite.travelZone,
        cameraPolicy: c.clientSite.cameraPolicy,
        ertContact: c.clientSite.ertContact,
        accessRequirements: c.clientSite.accessRequirements,
        lat: internal ? c.clientSite.lat : undefined,
        lng: internal ? c.clientSite.lng : undefined,
      },
      serviceSite: {
        id: c.clientSite.primaryServiceSite.id,
        code: c.clientSite.primaryServiceSite.code,
        name: c.clientSite.primaryServiceSite.name,
        calendar: c.clientSite.primaryServiceSite.serviceCalendar,
      },
      specialist: primary ? specialistProfile(primary) : null,
      secondOpinions: c.assignments.filter((a) => a.role === "SECOND_OPINION" && a.status === "INVITED" && !a.endedAt).map(specialistProfile),
      offers: internal
        ? c.assignments
            .filter((a) => a.role === "PRIMARY")
            .map((a) => ({
              id: a.id,
              name: a.mechanic.user.name,
              status: a.status,
              offeredAt: a.offeredAt,
              expiresAt: a.expiresAt,
              declinedReason: a.declinedReason,
              round: a.round,
            }))
        : undefined,
      myOffer: myOffer ? { expiresAt: myOffer.expiresAt } : null,
      timers: c.timers
        .filter((t) => !t.cancelledAt)
        .map((t) => ({
          id: t.id,
          target: t.target,
          startedAt: t.startedAt,
          dueAt: t.dueAt,
          minutes: t.minutes,
          metAt: t.metAt,
          breachedAt: t.breachedAt,
          pausedAt: t.pausedAt,
        })),
      history: c.history.map((h) => ({
        id: h.id,
        from: h.fromStatus,
        to: h.toStatus,
        at: h.createdAt,
        reason: h.reason,
        actor: h.actorId ? (actors.get(h.actorId)?.name ?? "Pengguna") : "Sistem",
      })),
      steps: c.steps.map((s) => ({
        id: s.id,
        seq: s.seq,
        instruction: s.instruction,
        referenceValue: s.referenceValue,
        riskLevel: s.riskLevel,
        status: s.status,
        clientResult: s.clientResult,
        completedAt: s.completedAt,
        completedBy: s.completedById ? actors.get(s.completedById)?.name : null,
        createdAt: s.createdAt,
      })),
      safetyChecklist: lastChecklist
        ? { confirmedAt: lastChecklist.confirmedAt, confirmedBy: actors.get(lastChecklist.confirmedById)?.name ?? "Mekanik klien", items: lastChecklist.items }
        : null,
      activeSession: activeSession ? { id: activeSession.id, startedAt: activeSession.startedAt, dataSaverUsed: activeSession.dataSaverUsed } : null,
      sessions: c.sessions.map((s) => ({
        id: s.id,
        startedAt: s.startedAt,
        endedAt: s.endedAt,
        participants: s.participants,
        quality: internal ? s.qualitySummary : undefined,
        dataSaverUsed: s.dataSaverUsed,
        snapshots: s.snapshots.map((n) => ({ id: n.id, url: `/files/${n.attachment.key}`, annotation: n.annotation, createdAt: n.createdAt })),
      })),
      dispatch: dispatch
        ? {
            id: dispatch.id,
            status: dispatch.status,
            recommendation: dispatch.recommendation,
            scheduledAt: dispatch.scheduledAt,
            readiness: internal ? dispatch.readiness : undefined,
            notes: internal ? dispatch.notes : undefined,
            needsSiteManager: dispatch.needsSiteManager,
            siteManagerReason: internal ? dispatch.siteManagerReason : undefined,
            siteManagerApprovedAt: dispatch.siteManagerApprovedAt,
            emergencyOverride: dispatch.emergencyOverride,
            accessRequestedAt: dispatch.accessRequestedAt,
            accessDueAt: dispatch.accessDueAt,
            accessConfirmedAt: dispatch.accessConfirmedAt,
            accessInfo: dispatch.accessInfo,
            confirmationMode: dispatch.confirmationMode,
            departedAt: dispatch.departedAt,
            arrivedAt: dispatch.arrivedAt,
            checkInDistanceM: internal ? dispatch.checkInDistanceM : undefined,
            workStartedAt: dispatch.workStartedAt,
            testRunAt: dispatch.testRunAt,
            testRunPassed: dispatch.testRunPassed,
            testRunNotes: dispatch.testRunNotes,
            completedAt: dispatch.completedAt,
            members: dispatch.members.map((m) => ({
              id: m.mechanicId,
              name: m.mechanic.user.name,
              isLead: m.isLead,
              level: m.mechanic.level,
              levelLabel: levels[m.mechanic.level] ?? `L${m.mechanic.level}`,
              homeSite: m.mechanic.homeServiceSite.name,
            })),
            additionalWork: dispatch.additionalWork.map((w) => ({
              id: w.id,
              description: w.description,
              parts: w.parts,
              extraDowntimeHours: w.extraDowntimeHours,
              status: w.status,
              createdAt: w.createdAt,
            })),
            photos: dispatch.photos.map((p) => ({ id: p.id, kind: p.kind, url: `/files/${p.attachment.key}`, createdAt: p.createdAt })),
          }
        : null,
      report: c.report ? { signedAt: c.report.signedAt, signerName: c.report.signerName } : null,
      evidence: c.attachments.map((a) => ({
        id: a.attachment.id,
        url: `/files/${a.attachment.key}`,
        fileName: a.attachment.fileName,
        mime: a.attachment.mime,
      })),
      unitHistory,
      kbSuggestions,
      parent: c.parent,
      followUps: c.followUps,
      chatReadOnly,
      permissions: {
        chat: participant && !chatReadOnly,
        internalNotes: internal && (participant || canManage || user.role === "TECH_LEAD"),
        video:
          participant && ACTIVE_FOR_VIDEO.includes(c.status) && c.clientSite.cameraPolicy !== "NO_CAMERA"
            ? "video"
            : participant && ACTIVE_FOR_VIDEO.includes(c.status)
              ? "audio"
              : null,
        accept: !!myOffer,
        cancel: open && ["NEW", "AWAITING_SPECIALIST", "COORDINATOR_QUEUE"].includes(c.status) && (client || canManage),
        changePriority: canManage && open,
        assign: canManage && open,
        invite: open && (isPrimary || canManage),
        requestClient: isPrimary && c.status === "REMOTE_ACTIVE",
        resumeRemote: isPrimary && c.status === "WAITING_CLIENT",
        resolve: isPrimary && (c.status === "REMOTE_ACTIVE" || (c.status === "ONSITE_ACTIVE" && dispatch?.testRunPassed === true)),
        proposeOnsite: (isPrimary || (user.role === "TECH_LEAD" && participant)) && c.status === "REMOTE_ACTIVE" && !dispatch,
        markMustOnsite: isPrimary && ["REMOTE_ACTIVE", "WAITING_CLIENT"].includes(c.status) && !c.mustOnsite,
        sendSteps: isPrimary && ["REMOTE_ACTIVE", "WAITING_CLIENT"].includes(c.status),
        physicalBlockedReason: c.mustOnsite
          ? "Pekerjaan ditandai wajib on-site. Langkah kerja fisik dikunci."
          : !lastChecklist
            ? "Mekanik klien belum menyelesaikan checklist keselamatan."
            : null,
        physicalAllowed: !physicalBlocked,
        doSteps: user.role === "CLIENT_MECHANIC" && open,
        safetyChecklist: user.role === "CLIENT_MECHANIC" && open && !c.mustOnsite,
        confirmRfu: client && c.status === "AWAITING_CONFIRMATION",
        reopen: client && c.status === "CLOSED" && reopenWindow,
        stopWork: participant && open && !c.stopWorkActive && (user.role === "CLIENT_MECHANIC" || isPrimary || isMember),
        resumeWork: participant && c.stopWorkActive && (user.role === "CLIENT_MECHANIC" || isPrimary || isMember),
        confirmAccess: user.role === "CLIENT_PIC" && dispatch?.status === "PENDING_APPROVAL" && !dispatch.accessConfirmedAt,
        manualAccess: user.role === "COORDINATOR" && dispatch?.status === "PENDING_APPROVAL" && !dispatch.accessConfirmedAt,
        scheduleDispatch: canManage && dispatch?.status === "PROPOSED",
        cancelDispatch: (canManage || isPrimary) && !!dispatch && ["PROPOSED", "PENDING_APPROVAL", "APPROVED", "PREPARING"].includes(dispatch.status),
        fieldMode: isMember,
        signReport: client && c.status === "AWAITING_CONFIRMATION" && !!dispatch && dispatch.testRunPassed === true && !c.report?.signedAt,
        viewReport: ["AWAITING_CONFIRMATION", "CLOSED"].includes(c.status),
        createKb: (user.role === "SPECIALIST" || user.role === "TECH_LEAD") && !!c.resolutionType,
      },
    };
  }

  /* ------------------------------------------------------------------ */
  /* Aksi                                                                */
  /* ------------------------------------------------------------------ */

  /** Laporan layanan per kasus (CL-06): halaman siap cetak memakai data ini. */
  async serviceReport(user: AuthUser, id: string) {
    const d = await this.detail(user, id);
    if (!["AWAITING_CONFIRMATION", "CLOSED"].includes(d.status)) throw conflict("Laporan layanan tersedia setelah perbaikan selesai.");
    const [report, c] = await Promise.all([
      this.prisma.serviceReport.findUnique({ where: { caseId: id } }),
      this.prisma.case.findUniqueOrThrow({ where: { id }, select: { breakdownStartedAt: true } }),
    ]);
    const end = d.rfuAt ?? d.resolvedAt ?? new Date();
    return {
      ...d,
      breakdownStartedAt: c.breakdownStartedAt,
      downtimeMinutes: Math.max(0, Math.round((new Date(end).getTime() - c.breakdownStartedAt.getTime()) / 60000)),
      signature: report?.signature ?? null,
      signerName: report?.signerName ?? null,
      signedAt: report?.signedAt ?? null,
      generatedAt: new Date(),
    };
  }

  async cancel(user: AuthUser, id: string, reason: string) {
    const c = await this.access.caseOr404(user, id);
    if (!(isClient(user) || isCoordinatorish(user) || user.role === "SUPER_ADMIN")) throw forbidden();
    await this.state.transition(id, "CANCELLED", user, reason, { closedAt: new Date() });
    const offers = await this.prisma.caseAssignment.findMany({ where: { caseId: id, status: "OFFERED" } });
    await this.prisma.caseAssignment.updateMany({ where: { caseId: id, status: "OFFERED" }, data: { status: "CANCELLED", endedAt: new Date() } });
    await this.chat.system(id, `${user.name} membatalkan kasus: ${reason}`);
    await this.audit.log(user, "case.cancel", { type: "case", id }, { reason, caseId: id });
    if (offers.length) await this.state.broadcast(id);
    return { ok: true, caseNo: c.caseNo };
  }

  /** Coordinator boleh menaikkan kapan saja; menurunkan wajib alasan dan PIC diberi tahu (AP-03). */
  async changePriority(user: AuthUser, id: string, priority: Priority, reason?: string) {
    const c = await this.access.caseOr404(user, id);
    if (c.priority === priority) throw badRequest("Prioritas sama dengan sebelumnya.");
    const raise = isPriorityRaise(c.priority, priority);
    if (!raise && !reason?.trim()) throw badRequest("Alasan wajib diisi untuk menurunkan prioritas.", { reason: "Alasan wajib diisi." });
    await this.prisma.case.update({
      where: { id },
      data: { priority, priorityReason: `${raise ? "Dinaikkan" : "Diturunkan"} oleh ${user.name}${reason ? `: ${reason}` : ""}` },
    });
    const open = await this.prisma.slaTimer.findMany({ where: { caseId: id, metAt: null, breachedAt: null, cancelledAt: null } });
    for (const t of open) await this.sla.start(id, t.target, t.startedAt);
    await this.chat.system(id, `Prioritas diubah dari ${c.priority} ke ${priority} oleh ${user.name}${reason ? `. Alasan: ${reason}` : ""}.`);
    await this.audit.log(user, "case.change_priority", { type: "case", id }, { before: c.priority, after: priority, reason, caseId: id });
    if (!raise) {
      const pics = await this.access.clientUsersFor(c.clientId, c.clientSiteId, ["CLIENT_PIC"]);
      await this.notifications.notify(pics, {
        type: "priority",
        title: `Prioritas ${c.caseNo} diturunkan ke ${priority}`,
        body: `Alasan: ${reason}`,
        link: `/kasus/${id}`,
      });
    }
    await this.state.broadcast(id);
    return { ok: true };
  }

  private async requirePrimary(user: AuthUser, id: string) {
    const c = await this.access.caseOr404(user, id);
    if (!(await this.access.isPrimary(user, id))) throw forbidden("Hanya spesialis utama kasus ini yang bisa melakukannya.");
    return c;
  }

  async requestClient(user: AuthUser, id: string, note: string) {
    await this.requirePrimary(user, id);
    await this.state.transition(id, "WAITING_CLIENT", user, note);
    await this.chat.system(id, `${user.name} menunggu tindakan klien: ${note}`);
    const c = await this.prisma.case.findUniqueOrThrow({ where: { id } });
    const mechanics = await this.access.clientUsersFor(c.clientId, c.clientSiteId, ["CLIENT_MECHANIC"]);
    await this.notifications.notify(mechanics, { type: "waiting", title: `Spesialis menunggu tindakan Anda (${c.caseNo})`, body: note, link: `/kasus/${id}` });
    return { ok: true };
  }

  async resumeRemote(user: AuthUser, id: string) {
    await this.requirePrimary(user, id);
    await this.state.transition(id, "REMOTE_ACTIVE", user, "Dilanjutkan spesialis");
    return { ok: true };
  }

  async resolve(user: AuthUser, id: string, input: ResolveInput) {
    const c = await this.requirePrimary(user, id);
    if (c.status === "ONSITE_ACTIVE") {
      const d = await this.prisma.dispatch.findFirst({ where: { caseId: id, status: { not: "CANCELLED" } }, orderBy: { createdAt: "desc" } });
      if (!d?.testRunPassed) throw conflict("Test run harus lolos sebelum kasus diselesaikan.");
    }
    await this.state.transition(id, "AWAITING_CONFIRMATION", user, `Diagnosis: ${RESOLUTION_LABEL[input.resolutionType]}`, {
      resolutionType: input.resolutionType,
      rootCauseSystem: input.rootCauseSystem,
      rootCauseComponent: input.rootCauseComponent,
      rootCause: input.rootCause,
      actionTaken: input.action,
      partsRecommended: input.partsRecommended,
      partsUsed: input.partsUsed,
      resolvedAt: new Date(),
    });
    await this.sla.meet(id, "DECISION");
    await this.chat.system(id, "Mohon konfirmasi unit siap operasi", {
      kind: "RFU_REQUEST",
      resolution: RESOLUTION_LABEL[input.resolutionType],
      component: input.rootCauseComponent,
      action: input.action,
    });
    await this.audit.log(user, "case.resolve", { type: "case", id }, { caseId: id, after: input });

    const clients = await this.access.clientUsersFor(c.clientId, c.clientSiteId, ["CLIENT_MECHANIC", "CLIENT_PIC"]);
    await this.notifications.notify(clients, {
      type: "rfu",
      title: `Mohon konfirmasi unit siap operasi (${c.caseNo})`,
      body: `${RESOLUTION_LABEL[input.resolutionType]}: ${input.action}`,
      link: `/kasus/${id}`,
    });

    // CL-03: perbaikan sementara otomatis membuat kasus tindak lanjut P3.
    if (input.resolutionType === "TEMP_FIX") {
      const followUp = await this.createFollowUp(c.id, user);
      await this.chat.system(id, `Kasus tindak lanjut ${followUp.caseNo} (P3) dibuat untuk perbaikan permanen.`);
    }
    return { ok: true };
  }

  private async createFollowUp(parentId: string, user: AuthUser) {
    const parent = await this.prisma.case.findUniqueOrThrow({ where: { id: parentId } });
    const res = await this.create(
      user,
      {
        unitId: parent.unitId,
        emergency: false,
        unitStatus: "RUNNING",
        safetyFlag: false,
        symptomCategory: parent.rootCauseSystem ?? parent.symptomCategory,
        symptomText: `Tindak lanjut perbaikan permanen dari ${parent.caseNo}. Perbaikan sementara: ${parent.actionTaken ?? "-"}`,
        faultCodes: parent.faultCodes,
        hourMeter: parent.hourMeter,
        attachmentIds: [],
      },
      undefined,
      { parentCaseId: parent.id, reporterId: parent.reportedById },
    );
    // Prioritas tindak lanjut ditetapkan P3 (CL-03), bukan dari matriks.
    if (res.priority !== "P3") {
      await this.prisma.case.update({ where: { id: res.id }, data: { priority: "P3", priorityReason: `Tindak lanjut TEMP_FIX dari ${parent.caseNo}` } });
      const open = await this.prisma.slaTimer.findMany({ where: { caseId: res.id, metAt: null, cancelledAt: null } });
      for (const t of open) await this.sla.start(res.id, t.target, t.startedAt);
    }
    return res;
  }

  async confirmRfu(user: AuthUser, id: string, rating: number, comment: string) {
    const c = await this.access.caseOr404(user, id);
    if (!isClient(user)) throw forbidden("Konfirmasi RFU dilakukan oleh mekanik atau PIC klien.");
    if (c.status !== "AWAITING_CONFIRMATION") throw conflict("Kasus belum menunggu konfirmasi RFU.");
    const now = new Date();
    await this.state.transition(id, "CLOSED", user, "RFU dikonfirmasi klien", { rfuAt: now, closedAt: now, rating, ratingComment: comment || null });
    const d = await this.prisma.dispatch.findFirst({ where: { caseId: id, status: "TEST_RUN", testRunPassed: true } });
    if (d) await this.prisma.dispatch.update({ where: { id: d.id }, data: { status: "COMPLETED", completedAt: now } });
    await this.prisma.serviceReport.upsert({ where: { caseId: id }, create: { caseId: id }, update: {} });
    await this.chat.system(id, `${user.name} mengonfirmasi unit siap operasi (RFU). Rating ${rating}/5.`);
    await this.audit.log(user, "case.rfu", { type: "case", id }, { caseId: id, after: { rating } });
    const primary = await this.access.primaryAssignment(id);
    if (primary) {
      await this.notifications.notify([primary.mechanicId], {
        type: "closed",
        title: `Kasus ${c.caseNo} ditutup`,
        body: `RFU dikonfirmasi ${user.name}. Laporan layanan tersedia.`,
        link: `/mekanik/kasus/${id}`,
      });
    }
    const clients = await this.access.clientUsersFor(c.clientId, c.clientSiteId, ["CLIENT_MECHANIC", "CLIENT_PIC"]);
    await this.notifications.notify(
      clients.filter((x) => x.id !== user.id),
      { type: "closed", title: `Kasus ${c.caseNo} selesai`, body: "Laporan layanan tersedia.", link: `/kasus/${id}`, email: true },
    );
    return { ok: true };
  }

  async notFixed(user: AuthUser, id: string, reason: string) {
    const c = await this.access.caseOr404(user, id);
    if (!isClient(user)) throw forbidden();
    if (c.status !== "AWAITING_CONFIRMATION") throw conflict("Kasus belum menunggu konfirmasi RFU.");
    await this.state.transition(id, "REMOTE_ACTIVE", user, `Klien: belum beres. ${reason}`, { resolvedAt: null });
    await this.sla.start(id, "DECISION");
    await this.chat.system(id, `${user.name} menyatakan unit belum beres: ${reason}`);
    const primary = await this.access.primaryAssignment(id);
    if (primary)
      await this.notifications.notify([primary.mechanicId], {
        type: "not-fixed",
        title: `${c.caseNo}: klien menyatakan belum beres`,
        body: reason,
        link: `/mekanik/kasus/${id}`,
        urgent: true,
      });
    return { ok: true };
  }

  /** CL-04: reopen dalam 7 hari, diutamakan ke spesialis yang sama. */
  async reopen(user: AuthUser, id: string, reason: string) {
    const c = await this.access.caseOr404(user, id);
    if (!isClient(user)) throw forbidden();
    const params = (await this.settings.params()) ?? DEFAULT_PARAMS;
    if (c.status !== "CLOSED" || !c.closedAt || Date.now() - c.closedAt.getTime() > params.reopenDays * 86_400_000) {
      throw conflict(`Kasus hanya bisa dibuka kembali dalam ${params.reopenDays} hari setelah ditutup.`);
    }
    const previous = await this.prisma.caseAssignment.findFirst({
      where: { caseId: id, role: "PRIMARY", status: "ACCEPTED" },
      orderBy: { acceptedAt: "desc" },
    });
    await this.state.transition(id, "REOPENED", user, reason, { reopenCount: { increment: 1 }, closedAt: null, rfuAt: null, resolvedAt: null });
    if (previous) await this.prisma.caseAssignment.update({ where: { id: previous.id }, data: { endedAt: new Date() } });
    await this.chat.system(id, `${user.name} membuka kembali kasus: ${reason}`);
    for (const target of ["ACCEPT", "FIRST_RESPONSE", "DECISION"] as const) await this.sla.start(id, target);

    const prevMech = previous ? await this.prisma.mechanicProfile.findUnique({ where: { userId: previous.mechanicId } }) : null;
    if (prevMech && ["AVAILABLE", "ON_CALL"].includes(prevMech.availability)) {
      const acceptMinutes = (await this.settings.slaTable()).accept[c.priority];
      const expiresAt = new Date(Date.now() + (await this.settings.scaledMs(acceptMinutes)));
      await this.prisma.caseAssignment.create({ data: { caseId: id, mechanicId: prevMech.userId, role: "PRIMARY", status: "OFFERED", round: 1, expiresAt } });
      await this.notifications.notify([prevMech.userId], {
        type: "offer",
        title: `Kasus ${c.caseNo} dibuka kembali`,
        body: `Gejala yang sama muncul lagi. Anda spesialis sebelumnya untuk kasus ini.`,
        link: "/mekanik",
        urgent: true,
      });
      await this.state.broadcast(id);
    } else {
      await this.matching.offerNext(id);
    }
    return { ok: true };
  }

  async markMustOnsite(user: AuthUser, id: string, itemId: string) {
    await this.requirePrimary(user, id);
    const list = await this.settings.mustOnsite();
    const item = list.find((x) => x.id === itemId);
    if (!item) throw badRequest("Pilih pekerjaan dari daftar wajib on-site.");
    await this.prisma.case.update({ where: { id }, data: { mustOnsite: true, mustOnsiteItemId: itemId } });
    await this.chat.system(id, `${user.name} menandai pekerjaan wajib on-site: ${item.label}. Langkah kerja fisik dikunci.`);
    await this.audit.log(user, "case.must_onsite", { type: "case", id }, { caseId: id, after: item });
    await this.state.broadcast(id);
    return { ok: true };
  }

  async stopWork(user: AuthUser, id: string, reason: string) {
    await this.access.caseOr404(user, id);
    if (!(await this.access.canParticipate(user, id))) throw forbidden();
    await this.prisma.case.update({ where: { id }, data: { stopWorkActive: true } });
    await this.prisma.stopWorkEvent.create({ data: { caseId: id, actorId: user.id, reason } });
    await this.chat.system(id, `STOP WORK oleh ${user.name}: ${reason}. Semua pekerjaan fisik dihentikan.`);
    await this.audit.log(user, "case.stop_work", { type: "case", id }, { caseId: id, reason });
    const c = await this.prisma.case.findUniqueOrThrow({ where: { id } });
    const primary = await this.access.primaryAssignment(id);
    const clients = await this.access.clientUsersFor(c.clientId, c.clientSiteId, ["CLIENT_MECHANIC", "CLIENT_PIC"]);
    await this.notifications.notify(
      [...clients.map((x) => x.id), ...(primary ? [primary.mechanicId] : [])].filter((x) => x !== user.id),
      {
        type: "stop-work",
        title: `Stop work di kasus ${c.caseNo}`,
        body: `${user.name}: ${reason}`,
        link: `/kasus/${id}`,
        urgent: true,
      },
    );
    await this.state.broadcast(id);
    return { ok: true };
  }

  async resumeWork(user: AuthUser, id: string, note: string) {
    await this.access.caseOr404(user, id);
    if (!(await this.access.canParticipate(user, id))) throw forbidden();
    await this.prisma.case.update({ where: { id }, data: { stopWorkActive: false } });
    await this.prisma.stopWorkEvent.updateMany({ where: { caseId: id, resolvedAt: null }, data: { resolvedAt: new Date(), resolvedById: user.id } });
    await this.chat.system(id, `${user.name} mencabut stop work: ${note}`);
    await this.audit.log(user, "case.resume_work", { type: "case", id }, { caseId: id, reason: note });
    await this.state.broadcast(id);
    return { ok: true };
  }
}
