import { Injectable } from "@nestjs/common";
import type { DispatchStatus, Prisma } from "@prisma/client";
import {
  DEFAULT_PARAMS,
  DISPATCH_STATUS_LABEL,
  ESCALATION_LABEL,
  SYSTEM_LABEL,
  canDispatchTransition,
  type AdditionalWorkInput,
  type ConfirmAccessInput,
  type ProposeOnsiteInput,
  type ScheduleDispatchInput,
} from "@mecsher/domain";
import { AccessService } from "../common/access.service";
import { isClient, type AuthUser } from "../common/auth";
import { AuditService } from "../common/audit.service";
import { NotificationsService } from "../common/notifications";
import { PrismaService } from "../common/prisma.service";
import { badRequest, conflict, forbidden, notFound } from "../common/problem";
import { RealtimeService } from "../common/realtime";
import { SettingsService } from "../common/settings.service";
import { CaseStateService, SlaService } from "../cases/case-state.service";
import { ChatService } from "../cases/chat";

const fullInclude = {
  case: { include: { clientSite: { include: { primaryServiceSite: true } }, unit: true } },
  members: { include: { mechanic: { include: { user: true } } } },
} satisfies Prisma.DispatchInclude;

type FullDispatch = Prisma.DispatchGetPayload<{ include: typeof fullInclude }>;

function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number) {
  const r = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * r * Math.asin(Math.sqrt(a)));
}

/** Dispatch on-site dan approval-nya (DRD 9.4, 9.5, AP-05 sampai AP-10). */
@Injectable()
export class DispatchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly state: CaseStateService,
    private readonly sla: SlaService,
    private readonly chat: ChatService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  private async load(user: AuthUser, id: string): Promise<FullDispatch> {
    const d = await this.prisma.dispatch.findUnique({ where: { id }, include: fullInclude });
    if (!d) throw notFound("Dispatch tidak ditemukan.");
    await this.access.caseOr404(user, d.caseId);
    return d;
  }

  private async move(d: FullDispatch, to: DispatchStatus, actor: AuthUser | null, data: Prisma.DispatchUpdateInput = {}) {
    if (d.status !== to && !canDispatchTransition(d.status, to)) {
      throw conflict(`Status dispatch "${DISPATCH_STATUS_LABEL[d.status]}" tidak bisa diubah ke "${DISPATCH_STATUS_LABEL[to]}".`);
    }
    const res = await this.prisma.dispatch.updateMany({ where: { id: d.id, status: d.status }, data: { ...(data as object), status: to } });
    if (res.count === 0) throw conflict("Dispatch baru saja diubah orang lain. Muat ulang halaman.");
    this.realtime.toRooms([`case:${d.caseId}`], "dispatch.status_changed", { dispatchId: d.id, status: to, eta: d.scheduledAt });
    if (actor) await this.audit.log(actor, `dispatch.${to.toLowerCase()}`, { type: "dispatch", id: d.id }, { caseId: d.caseId, before: d.status, after: to });
    await this.state.broadcast(d.caseId, "dispatch");
  }

  private isMember(user: AuthUser, d: FullDispatch) {
    return d.members.some((m) => m.mechanicId === user.id);
  }

  private async everyone(d: FullDispatch) {
    const c = d.case;
    const clients = await this.access.clientUsersFor(c.clientId, c.clientSiteId, ["CLIENT_MECHANIC", "CLIENT_PIC"]);
    const coords = await this.access.coordinatorsFor([c.clientSite.primaryServiceSiteId, c.clientSite.backupServiceSiteId], ["COORDINATOR", "SITE_MANAGER"]);
    return { clients, coords, team: d.members.map((m) => m.mechanicId) };
  }

  /* ------------------------------------------------------------------ */
  /* Rekomendasi on-site (FR-M-15)                                       */
  /* ------------------------------------------------------------------ */

  async propose(user: AuthUser, caseId: string, input: ProposeOnsiteInput) {
    const c = await this.access.caseOr404(user, caseId);
    const isPrimary = await this.access.isPrimary(user, caseId);
    const isLeadInvited = user.role === "TECH_LEAD" && (await this.access.canParticipate(user, caseId));
    if (!isPrimary && !isLeadInvited) throw forbidden("Rekomendasi on-site dibuat oleh spesialis yang menangani kasus.");
    const open = await this.prisma.dispatch.findFirst({ where: { caseId, status: { notIn: ["CANCELLED", "COMPLETED"] } } });
    if (open) throw conflict("Kasus ini sudah punya rekomendasi kunjungan yang berjalan.");

    const criteria = new Set(input.criteria);
    if (c.mustOnsite || input.mustOnsiteItemId) criteria.add("E1");
    if (input.mustOnsiteItemId && !c.mustOnsite) {
      await this.prisma.case.update({ where: { id: caseId }, data: { mustOnsite: true, mustOnsiteItemId: input.mustOnsiteItemId } });
    }
    const recommendation = { ...input, criteria: [...criteria], by: user.name };
    const d = await this.prisma.dispatch.create({ data: { caseId, recommendation, recommendedById: user.id } });
    await this.state.transition(caseId, "ONSITE_PROPOSED", user, `Rekomendasi on-site: ${[...criteria].join(", ")}`);
    await this.sla.meet(caseId, "DECISION");
    await this.chat.system(caseId, "Spesialis merekomendasikan kunjungan", {
      kind: "ONSITE_RECOMMENDATION",
      criteria: [...criteria].map((k) => `${k}: ${ESCALATION_LABEL[k]}`),
      skills: input.skills.map((s) => SYSTEM_LABEL[s]),
      tools: input.tools,
      parts: input.parts,
      durationHours: input.durationHours,
      notes: input.notes,
    });
    const full = await this.prisma.dispatch.findUniqueOrThrow({ where: { id: d.id }, include: fullInclude });
    const { clients, coords } = await this.everyone(full);
    await this.notifications.notify(
      coords.filter((u) => u.role === "COORDINATOR"),
      {
        type: "dispatch.task",
        title: `Tugas penjadwalan dispatch: ${full.case.caseNo}`,
        body: `${full.case.unit.unitCode} ${full.case.unit.model}, ${full.case.clientSite.name}. Tetapkan tim dan jadwal.`,
        link: `/admin/kasus/${caseId}`,
        urgent: c.priority === "P1",
        email: c.priority === "P1" || c.priority === "P2",
      },
    );
    await this.notifications.notify(clients, {
      type: "dispatch.proposed",
      title: `Spesialis merekomendasikan kunjungan (${c.caseNo})`,
      body: input.notes,
      link: `/kasus/${caseId}`,
    });
    await this.audit.log(user, "dispatch.propose", { type: "dispatch", id: d.id }, { caseId, after: recommendation });
    return { id: d.id };
  }

  /* ------------------------------------------------------------------ */
  /* Penjadwalan oleh Coordinator (AP-05, AP-06, AP-07)                  */
  /* ------------------------------------------------------------------ */

  async schedule(user: AuthUser, id: string, input: ScheduleDispatchInput) {
    const d = await this.load(user, id);
    if (!["PROPOSED", "PENDING_APPROVAL"].includes(d.status)) throw conflict("Tim hanya bisa diubah sebelum dispatch disetujui.");
    if (!input.memberIds.includes(input.leadId)) throw badRequest("Pemimpin tim harus termasuk anggota tim.");
    const members = await this.prisma.mechanicProfile.findMany({ where: { userId: { in: input.memberIds } }, include: { user: true, homeServiceSite: true } });
    if (members.length !== input.memberIds.length) throw badRequest("Ada anggota tim yang tidak dikenal.");
    const lead = members.find((m) => m.userId === input.leadId)!;
    const levels = await this.settings.certLevels();
    if (lead.level < 3) throw badRequest(`Pemimpin tim on-site minimal L3 (${levels[3] ?? "Spesialis"}).`);
    const scheduledAt = new Date(input.scheduledAt);
    if (Number.isNaN(scheduledAt.getTime())) throw badRequest("Jadwal tidak valid.");

    const params = (await this.settings.params()) ?? DEFAULT_PARAMS;
    const site = d.case.clientSite;
    const crossSite = members.some((m) => m.homeServiceSiteId !== site.primaryServiceSiteId);
    const reasons = [
      crossSite ? "Spesialis lintas service site" : null,
      site.travelZone === "C" ? "Site klien zona C" : null,
      members.length > params.siteManagerTeamThreshold ? `Tim lebih dari ${params.siteManagerTeamThreshold} orang` : null,
    ].filter((x): x is string => !!x);
    const needsSiteManager = reasons.length > 0;
    const p1 = d.case.priority === "P1";

    const accessMinutes = params.accessConfirmMinutes[d.case.priority] ?? 24 * 60;
    const firstSchedule = d.status === "PROPOSED";
    await this.prisma.$transaction(async (tx) => {
      await tx.dispatchMember.deleteMany({ where: { dispatchId: id } });
      await tx.dispatchMember.createMany({ data: input.memberIds.map((mechanicId) => ({ dispatchId: id, mechanicId, isLead: mechanicId === input.leadId })) });
      await tx.dispatch.update({
        where: { id },
        data: {
          status: "PENDING_APPROVAL",
          scheduledAt,
          readiness: input.readiness,
          notes: input.notes,
          needsSiteManager,
          siteManagerReason: reasons.join(", ") || null,
          emergencyOverride: needsSiteManager && p1,
          siteManagerApprovedAt: needsSiteManager ? null : undefined,
          ...(firstSchedule ? { accessRequestedAt: new Date(), accessDueAt: new Date(Date.now() + (await this.settings.scaledMs(accessMinutes))) } : {}),
        },
      });
    });
    if (firstSchedule) await this.state.transition(d.caseId, "ONSITE_APPROVAL", user, `Tim: ${members.map((m) => m.user.name).join(", ")}`);

    // AP-06: minta approval Site Manager bila perlu. P1 boleh berangkat dulu (post-approval maks. 24 jam).
    const pending = await this.prisma.approvalRequest.findFirst({ where: { type: "DISPATCH_SITE_MANAGER", referenceId: id, status: "PENDING" } });
    if (needsSiteManager && !pending) {
      const dueMs = p1 ? params.postApprovalHours * 3_600_000 : await this.settings.scaledMs(120);
      await this.prisma.approvalRequest.create({
        data: {
          type: "DISPATCH_SITE_MANAGER",
          referenceId: id,
          caseId: d.caseId,
          requestedById: user.id,
          approverRole: "SITE_MANAGER",
          serviceSiteId: site.primaryServiceSiteId,
          title: `Approval dispatch ${d.case.caseNo}${p1 ? " (P1, post-approval)" : ""}`,
          dueAt: new Date(Date.now() + dueMs),
          snapshot: {
            caseNo: d.case.caseNo,
            unit: `${d.case.unit.unitCode} ${d.case.unit.model}`,
            site: site.name,
            team: members.map((m) => `${m.user.name} (L${m.level}, ${m.homeServiceSite.code})`),
            scheduledAt: scheduledAt.toISOString(),
            reasons,
            emergencyOverride: p1,
          },
        },
      });
      const managers = await this.access.coordinatorsFor([site.primaryServiceSiteId], ["SITE_MANAGER"]);
      await this.notifications.notify(managers, {
        type: "approval",
        title: p1
          ? `P1: dispatch berangkat dulu, approval Anda dibutuhkan dalam ${params.postApprovalHours} jam`
          : `Approval dispatch dibutuhkan: ${d.case.caseNo}`,
        body: reasons.join(", "),
        link: "/admin/approval",
        urgent: p1,
        email: true,
      });
      this.realtime.toRooms([`site:${site.primaryServiceSiteId}:ops`, "role:SUPER_ADMIN"], "approval.updated", {});
    } else if (!needsSiteManager && pending) {
      await this.prisma.approvalRequest.update({ where: { id: pending.id }, data: { status: "REJECTED", decidedAt: new Date() } });
      await this.prisma.approvalAction.create({
        data: { requestId: pending.id, actorId: user.id, action: "WITHDRAW", comment: "Tim diubah, approval Site Manager tidak diperlukan lagi." },
      });
      this.realtime.toRooms([`site:${site.primaryServiceSiteId}:ops`, "role:SUPER_ADMIN"], "approval.updated", {});
    }

    if (firstSchedule) {
      const pics = await this.access.clientUsersFor(d.case.clientId, d.case.clientSiteId, ["CLIENT_PIC"]);
      await this.notifications.notify(pics, {
        type: "access",
        title: `Mohon konfirmasi jadwal dan akses site (${d.case.caseNo})`,
        body: `Tim ${members.map((m) => m.user.name).join(", ")} dijadwalkan ke ${site.name}. Konfirmasi induksi, pendamping, dan izin masuk.`,
        link: `/kasus/${d.caseId}`,
        urgent: p1,
        email: true,
      });
    }
    await this.chat.system(
      d.caseId,
      `${user.name} menetapkan tim on-site: ${members.map((m) => `${m.user.name}${m.userId === input.leadId ? " (pemimpin)" : ""}`).join(", ")}. Jadwal ${new Intl.DateTimeFormat("id-ID", { timeZone: site.timezone, dateStyle: "medium", timeStyle: "short" }).format(scheduledAt)}.${needsSiteManager ? ` Perlu approval Site Manager: ${reasons.join(", ")}.` : ""}`,
      undefined,
      true,
    );
    await this.audit.log(
      user,
      "dispatch.schedule",
      { type: "dispatch", id },
      { caseId: d.caseId, after: { members: input.memberIds, scheduledAt, needsSiteManager, reasons } },
    );
    await this.tryApprove(id);
    await this.state.broadcast(d.caseId, "dispatch");
    return { ok: true, needsSiteManager, reasons };
  }

  async confirmAccess(user: AuthUser, id: string, input: ConfirmAccessInput) {
    const d = await this.load(user, id);
    if (user.role !== "CLIENT_PIC") throw forbidden("Konfirmasi akses site dilakukan PIC klien.");
    if (d.status !== "PENDING_APPROVAL" || d.accessConfirmedAt) throw conflict("Akses sudah dikonfirmasi atau dispatch tidak menunggu konfirmasi.");
    await this.prisma.dispatch.update({
      where: { id },
      data: { accessConfirmedAt: new Date(), accessConfirmedById: user.id, accessInfo: input, confirmationMode: "APP" },
    });
    await this.chat.system(d.caseId, `${user.name} mengonfirmasi jadwal dan akses site. Induksi: ${input.induction}. Pendamping: ${input.escort}.`);
    await this.audit.log(user, "dispatch.confirm_access", { type: "dispatch", id }, { caseId: d.caseId, after: input });
    await this.tryApprove(id);
    await this.state.broadcast(d.caseId, "dispatch");
    return { ok: true };
  }

  /** AP-07 jalur cadangan: Coordinator mencatat konfirmasi manual setelah menghubungi PIC. */
  async manualAccess(user: AuthUser, id: string, notes: string) {
    const d = await this.load(user, id);
    if (user.role !== "COORDINATOR" && user.role !== "SUPER_ADMIN") throw forbidden();
    if (d.status !== "PENDING_APPROVAL" || d.accessConfirmedAt) throw conflict("Akses sudah dikonfirmasi.");
    await this.prisma.dispatch.update({
      where: { id },
      data: { accessConfirmedAt: new Date(), accessConfirmedById: user.id, accessInfo: { notes }, confirmationMode: "MANUAL" },
    });
    await this.chat.system(d.caseId, `${user.name} mencatat konfirmasi akses site secara manual: ${notes}`);
    await this.audit.log(user, "dispatch.manual_access", { type: "dispatch", id }, { caseId: d.caseId, reason: notes });
    await this.tryApprove(id);
    await this.state.broadcast(d.caseId, "dispatch");
    return { ok: true };
  }

  /** Dispatch disetujui bila approval internal beres (atau P1 override) dan akses site dikonfirmasi. */
  private async tryApprove(id: string) {
    const d = await this.prisma.dispatch.findUniqueOrThrow({ where: { id }, include: fullInclude });
    if (d.status !== "PENDING_APPROVAL") return;
    const internalOk = !d.needsSiteManager || !!d.siteManagerApprovedAt || d.emergencyOverride;
    if (!internalOk || !d.accessConfirmedAt) return;
    await this.move(d, "APPROVED", null);
    await this.state.transition(d.caseId, "ONSITE_SCHEDULED", null, "Dispatch dikonfirmasi");
    await this.sla.start(d.caseId, "ARRIVAL");
    const { clients, team } = await this.everyone(d);
    const eta = d.scheduledAt
      ? new Intl.DateTimeFormat("id-ID", { timeZone: d.case.clientSite.timezone, dateStyle: "medium", timeStyle: "short" }).format(d.scheduledAt)
      : "-";
    await this.notifications.notify(team, {
      type: "dispatch.confirmed",
      title: `Dispatch dikonfirmasi: ${d.case.caseNo}`,
      body: `${d.case.clientSite.name}, jadwal ${eta}.`,
      link: `/mekanik/lapangan/${d.id}`,
      email: true,
    });
    await this.notifications.notify(clients, {
      type: "dispatch.confirmed",
      title: `Kunjungan dijadwalkan (${d.case.caseNo})`,
      body: `Tim: ${d.members.map((m) => m.mechanic.user.name).join(", ")}. ETA ${eta}.`,
      link: `/kasus/${d.caseId}`,
    });
    await this.chat.system(d.caseId, `Kunjungan dikonfirmasi. Tim: ${d.members.map((m) => m.mechanic.user.name).join(", ")}. ETA ${eta}.`);
  }

  async decideSiteManager(user: AuthUser, approvalId: string, approve: boolean, comment: string) {
    const req = await this.prisma.approvalRequest.findUnique({ where: { id: approvalId } });
    if (!req || req.type !== "DISPATCH_SITE_MANAGER") throw notFound("Permintaan approval tidak ditemukan.");
    if (user.role !== "SITE_MANAGER" && user.role !== "SUPER_ADMIN") throw forbidden("Approval ini untuk Site Manager.");
    if (user.role === "SITE_MANAGER" && req.serviceSiteId !== user.serviceSiteId) throw notFound("Permintaan approval tidak ditemukan.");
    if (req.status !== "PENDING") throw conflict("Permintaan ini sudah diputuskan.");
    if (!approve && !comment.trim()) throw badRequest("Alasan wajib diisi untuk menolak.");
    const d = await this.prisma.dispatch.findUniqueOrThrow({ where: { id: req.referenceId }, include: fullInclude });
    await this.prisma.approvalRequest.update({ where: { id: req.id }, data: { status: approve ? "APPROVED" : "REJECTED", decidedAt: new Date() } });
    await this.prisma.approvalAction.create({ data: { requestId: req.id, actorId: user.id, action: approve ? "APPROVE" : "REJECT", comment } });
    await this.audit.log(
      user,
      approve ? "approval.approve" : "approval.reject",
      { type: "approval", id: req.id },
      { caseId: d.caseId, reason: comment || undefined },
    );
    this.realtime.toRooms([`site:${req.serviceSiteId}:ops`, "role:SUPER_ADMIN"], "approval.updated", {});

    if (approve) {
      await this.prisma.dispatch.update({ where: { id: d.id }, data: { siteManagerApprovedAt: new Date() } });
      await this.chat.system(d.caseId, `${user.name} (Site Manager) menyetujui dispatch.${comment ? ` Catatan: ${comment}` : ""}`, undefined, true);
      await this.tryApprove(d.id);
    } else if (["PROPOSED", "PENDING_APPROVAL", "APPROVED", "PREPARING"].includes(d.status)) {
      await this.cancelInternal(d, user, `Ditolak Site Manager: ${comment}`);
    } else {
      // P1 sudah berangkat: penolakan dicatat dan diteruskan ke coordinator.
      await this.chat.system(
        d.caseId,
        `${user.name} menolak post-approval dispatch P1: ${comment}. Coordinator meninjau kelanjutan kunjungan.`,
        undefined,
        true,
      );
    }
    const coords = await this.access.coordinatorsFor([d.case.clientSite.primaryServiceSiteId]);
    await this.notifications.notify(coords, {
      type: "approval.decided",
      title: `Dispatch ${d.case.caseNo} ${approve ? "disetujui" : "ditolak"} Site Manager`,
      body: comment || (approve ? "Disetujui." : ""),
      link: `/admin/kasus/${d.caseId}`,
    });
    await this.state.broadcast(d.caseId, "dispatch");
    return { ok: true };
  }

  /* ------------------------------------------------------------------ */
  /* Mode lapangan (FR-M-16)                                              */
  /* ------------------------------------------------------------------ */

  private async requireMember(user: AuthUser, id: string) {
    const d = await this.load(user, id);
    const canManage = user.role === "COORDINATOR" || user.role === "SUPER_ADMIN";
    if (!this.isMember(user, d) && !canManage) throw forbidden("Hanya anggota tim dispatch yang bisa melakukannya.");
    return d;
  }

  async prepare(user: AuthUser, id: string) {
    const d = await this.requireMember(user, id);
    await this.move(d, "PREPARING", user);
    return { ok: true };
  }

  async depart(user: AuthUser, id: string) {
    const d = await this.requireMember(user, id);
    await this.move(d, "EN_ROUTE", user, { departedAt: new Date() });
    const { clients, coords, team } = await this.everyone(d);
    const note = { type: "dispatch.depart", title: `Tim berangkat ke ${d.case.clientSite.name} (${d.case.caseNo})`, body: `Diberangkatkan oleh ${user.name}.` };
    await this.notifications.notify(clients, { ...note, link: `/kasus/${d.caseId}` });
    await this.notifications.notify(
      [...coords.map((u) => u.id), ...team].filter((x) => x !== user.id),
      { ...note, link: `/admin/kasus/${d.caseId}` },
    );
    await this.chat.system(d.caseId, `Tim berangkat ke lokasi (${user.name}).`);
    return { ok: true };
  }

  /** Check-in dengan lokasi browser. Radius hanya dicatat, tidak memblokir (DRD 20). */
  async checkIn(user: AuthUser, id: string, pos: { lat?: number; lng?: number }) {
    const d = await this.requireMember(user, id);
    const site = d.case.clientSite;
    const distance = pos.lat != null && pos.lng != null ? distanceMeters(pos.lat, pos.lng, site.lat, site.lng) : null;
    await this.move(d, "ON_SITE", user, { arrivedAt: new Date(), checkInLat: pos.lat, checkInLng: pos.lng, checkInDistanceM: distance });
    await this.state.transition(d.caseId, "ONSITE_ACTIVE", user, "Spesialis tiba di lokasi");
    await this.sla.meet(d.caseId, "ARRIVAL");
    const params = (await this.settings.params()) ?? DEFAULT_PARAMS;
    const radius =
      distance == null
        ? "lokasi tidak dibagikan"
        : distance <= params.checkinRadiusMeters
          ? `${distance} m dari titik site`
          : `${distance} m dari titik site, di luar radius ${params.checkinRadiusMeters} m`;
    await this.chat.system(d.caseId, `${user.name} check-in di lokasi unit (${radius}).`);
    const { clients, coords } = await this.everyone(d);
    await this.notifications.notify([...clients.map((u) => u.id), ...coords.map((u) => u.id)], {
      type: "dispatch.arrive",
      title: `Spesialis tiba di lokasi (${d.case.caseNo})`,
      body: `${user.name} check-in.`,
      link: `/kasus/${d.caseId}`,
    });
    return { ok: true, distance };
  }

  async startWork(user: AuthUser, id: string) {
    const d = await this.requireMember(user, id);
    await this.move(d, "WORKING", user, { workStartedAt: new Date() });
    await this.chat.system(d.caseId, `${user.name} mengonfirmasi JSA, izin kerja (PTW), dan LOTO. Pekerjaan dimulai.`);
    return { ok: true };
  }

  async addPhoto(user: AuthUser, id: string, attachmentId: string, kind: "BEFORE" | "AFTER" | "PART" | "OTHER") {
    const d = await this.requireMember(user, id);
    const att = await this.prisma.attachment.findUnique({ where: { id: attachmentId } });
    if (!att) throw badRequest("Lampiran tidak ditemukan.");
    await this.prisma.dispatchPhoto.create({ data: { dispatchId: id, attachmentId, kind } });
    const label = { BEFORE: "sebelum", AFTER: "sesudah", PART: "part", OTHER: "lapangan" }[kind];
    await this.chat.post(d.caseId, user, { type: "IMAGE", body: `Foto ${label} perbaikan`, attachmentId });
    await this.state.broadcast(d.caseId, "dispatch");
    return { ok: true };
  }

  /** AP-09: pekerjaan tambahan on-site, disetujui Coordinator; PIC diberi tahu perkiraan downtime. */
  async additionalWork(user: AuthUser, id: string, input: AdditionalWorkInput) {
    const d = await this.requireMember(user, id);
    if (d.status !== "WORKING") throw conflict("Pekerjaan tambahan diajukan saat pengerjaan berjalan.");
    const w = await this.prisma.additionalWork.create({
      data: { dispatchId: id, description: input.description, parts: input.parts, extraDowntimeHours: input.extraDowntimeHours, createdById: user.id },
    });
    const minutes = d.case.priority === "P1" ? 30 : d.case.priority === "P2" ? 120 : 24 * 60;
    await this.prisma.approvalRequest.create({
      data: {
        type: "ADDITIONAL_WORK",
        referenceId: w.id,
        caseId: d.caseId,
        requestedById: user.id,
        approverRole: "COORDINATOR",
        serviceSiteId: d.case.clientSite.primaryServiceSiteId,
        title: `Pekerjaan tambahan ${d.case.caseNo}`,
        dueAt: new Date(Date.now() + (await this.settings.scaledMs(minutes))),
        snapshot: { caseNo: d.case.caseNo, description: input.description, parts: input.parts, extraDowntimeHours: input.extraDowntimeHours, by: user.name },
      },
    });
    await this.move(d, "WAITING", user);
    await this.chat.system(
      d.caseId,
      `${user.name} mengajukan pekerjaan tambahan: ${input.description}. Perkiraan tambahan downtime ${input.extraDowntimeHours} jam.`,
    );
    const { clients, coords } = await this.everyone(d);
    await this.notifications.notify(
      coords.filter((u) => u.role === "COORDINATOR"),
      {
        type: "approval",
        title: `Approval pekerjaan tambahan: ${d.case.caseNo}`,
        body: input.description,
        link: "/admin/approval",
        urgent: d.case.priority === "P1",
      },
    );
    await this.notifications.notify(
      clients.filter((u) => u.role === "CLIENT_PIC"),
      {
        type: "additional",
        title: `Perkiraan tambahan downtime ${input.extraDowntimeHours} jam (${d.case.caseNo})`,
        body: input.description,
        link: `/kasus/${d.caseId}`,
      },
    );
    this.realtime.toRooms([`site:${d.case.clientSite.primaryServiceSiteId}:ops`, "role:SUPER_ADMIN"], "approval.updated", {});
    return { ok: true };
  }

  async decideAdditional(user: AuthUser, approvalId: string, approve: boolean, comment: string) {
    const req = await this.prisma.approvalRequest.findUnique({ where: { id: approvalId } });
    if (!req || req.type !== "ADDITIONAL_WORK") throw notFound("Permintaan approval tidak ditemukan.");
    if (!["COORDINATOR", "SITE_MANAGER", "SUPER_ADMIN"].includes(user.role)) throw forbidden();
    if (user.role !== "SUPER_ADMIN" && req.serviceSiteId !== user.serviceSiteId) throw notFound("Permintaan approval tidak ditemukan.");
    if (req.status !== "PENDING") throw conflict("Permintaan ini sudah diputuskan.");
    if (!approve && !comment.trim()) throw badRequest("Alasan wajib diisi untuk menolak.");
    const w = await this.prisma.additionalWork.findUniqueOrThrow({ where: { id: req.referenceId } });
    const d = await this.prisma.dispatch.findUniqueOrThrow({ where: { id: w.dispatchId }, include: fullInclude });
    await this.prisma.additionalWork.update({
      where: { id: w.id },
      data: { status: approve ? "APPROVED" : "REJECTED", decidedById: user.id, decidedAt: new Date() },
    });
    await this.prisma.approvalRequest.update({ where: { id: req.id }, data: { status: approve ? "APPROVED" : "REJECTED", decidedAt: new Date() } });
    await this.prisma.approvalAction.create({ data: { requestId: req.id, actorId: user.id, action: approve ? "APPROVE" : "REJECT", comment } });
    if (d.status === "WAITING") await this.move(d, "WORKING", user);
    await this.chat.system(
      d.caseId,
      `${user.name} ${approve ? "menyetujui" : "menolak"} pekerjaan tambahan "${w.description}".${comment ? ` Catatan: ${comment}` : ""}`,
    );
    await this.notifications.notify(
      d.members.map((m) => m.mechanicId),
      {
        type: "approval.decided",
        title: `Pekerjaan tambahan ${approve ? "disetujui" : "ditolak"}`,
        body: comment || w.description,
        link: `/mekanik/lapangan/${d.id}`,
      },
    );
    await this.audit.log(
      user,
      approve ? "approval.approve" : "approval.reject",
      { type: "approval", id: req.id },
      { caseId: d.caseId, reason: comment || undefined },
    );
    this.realtime.toRooms([`site:${req.serviceSiteId}:ops`, "role:SUPER_ADMIN"], "approval.updated", {});
    return { ok: true };
  }

  async resumeWork(user: AuthUser, id: string) {
    const d = await this.requireMember(user, id);
    await this.move(d, "WORKING", user);
    return { ok: true };
  }

  async testRun(user: AuthUser, id: string, passed: boolean, notes: string) {
    const d = await this.requireMember(user, id);
    if (d.status === "WORKING") await this.move(d, "TEST_RUN", user, { testRunAt: new Date(), testRunPassed: passed, testRunNotes: notes });
    else if (d.status === "TEST_RUN")
      await this.prisma.dispatch.update({ where: { id }, data: { testRunAt: new Date(), testRunPassed: passed, testRunNotes: notes } });
    else throw conflict("Test run dilakukan setelah pengerjaan.");
    if (!passed) {
      const fresh = await this.prisma.dispatch.findUniqueOrThrow({ where: { id }, include: fullInclude });
      await this.move(fresh, "WORKING", user);
    }
    await this.chat.system(d.caseId, `Test run ${passed ? "lolos" : "gagal"}: ${notes}`);
    await this.state.broadcast(d.caseId, "dispatch");
    return { ok: true };
  }

  /** Berita acara ditandatangani klien: dispatch selesai, kasus ditutup dengan RFU (Lampiran A Babak 2 langkah 6). */
  async signReport(user: AuthUser, caseId: string, input: { signerName: string; signature: string; rating: number; comment: string }) {
    const c = await this.access.caseOr404(user, caseId);
    if (!isClient(user)) throw forbidden("Berita acara ditandatangani klien.");
    if (c.status !== "AWAITING_CONFIRMATION") throw conflict("Berita acara ditandatangani setelah spesialis menyelesaikan perbaikan.");
    const d = await this.prisma.dispatch.findFirst({ where: { caseId, status: "TEST_RUN", testRunPassed: true }, include: fullInclude });
    if (!d) throw conflict("Belum ada test run yang lolos.");
    const now = new Date();
    await this.prisma.serviceReport.upsert({
      where: { caseId },
      create: { caseId, signerName: input.signerName, signature: input.signature, signedById: user.id, signedAt: now },
      update: { signerName: input.signerName, signature: input.signature, signedById: user.id, signedAt: now },
    });
    await this.move(d, "COMPLETED", user, { completedAt: now });
    await this.state.transition(caseId, "CLOSED", user, "Berita acara ditandatangani klien (RFU)", {
      rfuAt: now,
      closedAt: now,
      rating: input.rating,
      ratingComment: input.comment || null,
    });
    await this.chat.system(caseId, `${input.signerName} menandatangani berita acara. Unit siap operasi. Rating ${input.rating}/5.`);
    const { clients, team } = await this.everyone(d);
    await this.notifications.notify(
      [...team, ...clients.map((u) => u.id)].filter((x) => x !== user.id),
      {
        type: "closed",
        title: `Kasus ${c.caseNo} ditutup`,
        body: "Berita acara ditandatangani. Laporan layanan tersedia.",
        link: `/kasus/${caseId}`,
        email: true,
      },
    );
    await this.audit.log(user, "dispatch.sign_report", { type: "dispatch", id: d.id }, { caseId });
    return { ok: true };
  }

  async cancel(user: AuthUser, id: string, reason: string) {
    const d = await this.load(user, id);
    const canManage = ["COORDINATOR", "SITE_MANAGER", "SUPER_ADMIN"].includes(user.role);
    const isPrimary = await this.access.isPrimary(user, d.caseId);
    if (!canManage && !isPrimary) throw forbidden();
    await this.cancelInternal(d, user, reason);
    return { ok: true };
  }

  private async cancelInternal(d: FullDispatch, user: AuthUser, reason: string) {
    if (!["PROPOSED", "PENDING_APPROVAL", "APPROVED", "PREPARING"].includes(d.status)) throw conflict("Dispatch yang sudah berangkat tidak bisa dibatalkan.");
    await this.move(d, "CANCELLED", user, { cancelledAt: new Date(), cancelReason: reason });
    await this.prisma.approvalRequest.updateMany({
      where: { type: "DISPATCH_SITE_MANAGER", referenceId: d.id, status: "PENDING" },
      data: { status: "REJECTED", decidedAt: new Date() },
    });
    await this.sla.cancel(d.caseId, ["ARRIVAL"]);
    const c = await this.prisma.case.findUniqueOrThrow({ where: { id: d.caseId } });
    if (["ONSITE_PROPOSED", "ONSITE_APPROVAL", "ONSITE_SCHEDULED"].includes(c.status)) {
      await this.state.transition(d.caseId, "REMOTE_ACTIVE", user, `Kunjungan dibatalkan: ${reason}`);
    }
    await this.chat.system(d.caseId, `Kunjungan dibatalkan oleh ${user.name}: ${reason}. Penanganan lanjut remote.`);
    const { clients, team } = await this.everyone(d);
    await this.notifications.notify(
      [...team, ...clients.map((u) => u.id)].filter((x) => x !== user.id),
      { type: "dispatch.cancel", title: `Kunjungan dibatalkan (${d.case.caseNo})`, body: reason, link: `/kasus/${d.caseId}` },
    );
  }

  /* ------------------------------------------------------------------ */
  /* Daftar                                                              */
  /* ------------------------------------------------------------------ */

  async list(user: AuthUser, open: boolean) {
    const rows = await this.prisma.dispatch.findMany({
      where: {
        AND: [
          { case: this.access.caseWhere(user) },
          open ? { status: { notIn: ["COMPLETED", "CANCELLED"] } } : {},
          user.role === "SPECIALIST" || user.role === "TECH_LEAD" ? { members: { some: { mechanicId: user.id } } } : {},
        ],
      },
      include: fullInclude,
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return rows.map((d) => ({
      id: d.id,
      status: d.status,
      scheduledAt: d.scheduledAt,
      needsSiteManager: d.needsSiteManager,
      siteManagerApprovedAt: d.siteManagerApprovedAt,
      emergencyOverride: d.emergencyOverride,
      accessConfirmedAt: d.accessConfirmedAt,
      accessDueAt: d.accessDueAt,
      confirmationMode: d.confirmationMode,
      createdAt: d.createdAt,
      case: { id: d.caseId, caseNo: d.case.caseNo, priority: d.case.priority, status: d.case.status },
      unit: `${d.case.unit.unitCode} ${d.case.unit.model}`,
      site: d.case.clientSite.name,
      travelZone: d.case.clientSite.travelZone,
      members: d.members.map((m) => ({ id: m.mechanicId, name: m.mechanic.user.name, isLead: m.isLead })),
    }));
  }

  async field(user: AuthUser, id: string) {
    const d = await this.load(user, id);
    if (!this.isMember(user, d) && !["COORDINATOR", "SITE_MANAGER", "SUPER_ADMIN"].includes(user.role)) throw notFound("Dispatch tidak ditemukan.");
    const full = await this.prisma.dispatch.findUniqueOrThrow({
      where: { id },
      include: { ...fullInclude, additionalWork: { orderBy: { createdAt: "asc" } }, photos: { include: { attachment: true }, orderBy: { createdAt: "asc" } } },
    });
    const site = full.case.clientSite;
    return {
      id: full.id,
      status: full.status,
      caseId: full.caseId,
      caseNo: full.case.caseNo,
      caseStatus: full.case.status,
      priority: full.case.priority,
      unit: { code: full.case.unit.unitCode, model: full.case.unit.model, serialNo: full.case.unit.serialNo, hourMeter: full.case.unit.hourMeter },
      site: {
        name: site.name,
        lat: site.lat,
        lng: site.lng,
        timezone: site.timezone,
        ertContact: site.ertContact,
        accessRequirements: site.accessRequirements,
        travelZone: site.travelZone,
      },
      scheduledAt: full.scheduledAt,
      readiness: full.readiness,
      notes: full.notes,
      recommendation: full.recommendation,
      accessInfo: full.accessInfo,
      confirmationMode: full.confirmationMode,
      departedAt: full.departedAt,
      arrivedAt: full.arrivedAt,
      checkInDistanceM: full.checkInDistanceM,
      workStartedAt: full.workStartedAt,
      testRunAt: full.testRunAt,
      testRunPassed: full.testRunPassed,
      testRunNotes: full.testRunNotes,
      completedAt: full.completedAt,
      isLead: full.members.some((m) => m.mechanicId === user.id && m.isLead),
      members: full.members.map((m) => ({ id: m.mechanicId, name: m.mechanic.user.name, isLead: m.isLead, level: m.mechanic.level })),
      additionalWork: full.additionalWork,
      photos: full.photos.map((p) => ({ id: p.id, kind: p.kind, url: `/files/${p.attachment.key}`, createdAt: p.createdAt })),
      mapsUrl: `https://www.google.com/maps/search/?api=1&query=${site.lat},${site.lng}`,
    };
  }
}
