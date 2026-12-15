import { Injectable } from "@nestjs/common";
import type { CaseStatus, Prisma, SlaTarget } from "@prisma/client";
import { addServiceMinutes, canTransition, isWithinBusinessHours, runsAroundTheClock, slaMinutes, STATUS_LABEL } from "@mecsher/domain";
import type { AuthUser } from "../common/auth";
import { PrismaService } from "../common/prisma.service";
import { conflict } from "../common/problem";
import { RealtimeService } from "../common/realtime";
import { SettingsService } from "../common/settings.service";

type Actor = Pick<AuthUser, "id" | "name"> | null;

/** Timer SLA per kasus (DRD 17.5). Jam layanan mengikuti service site utama site klien. */
@Injectable()
export class SlaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  private async context(caseId: string) {
    return this.prisma.case.findUniqueOrThrow({
      where: { id: caseId },
      include: { clientSite: { include: { primaryServiceSite: true } } },
    });
  }

  async start(caseId: string, target: SlaTarget, from = new Date()) {
    const c = await this.context(caseId);
    const minutes = slaMinutes(await this.settings.slaTable(), target, c.priority, c.clientSite.travelZone);
    await this.prisma.slaTimer.updateMany({
      where: { caseId, target, metAt: null, breachedAt: null, cancelledAt: null },
      data: { cancelledAt: new Date() },
    });
    if (minutes == null) return null;
    const site = c.clientSite.primaryServiceSite;
    const dueAt = addServiceMinutes(from, minutes, {
      timeZone: c.clientSite.timezone,
      aroundTheClock: runsAroundTheClock(site.serviceCalendar, c.priority),
      hours: { start: site.businessStart, end: site.businessEnd },
      scale: await this.settings.timeScale(),
    });
    return this.prisma.slaTimer.create({ data: { caseId, target, startedAt: from, dueAt, minutes } });
  }

  async meet(caseId: string, target: SlaTarget) {
    await this.prisma.slaTimer.updateMany({
      where: { caseId, target, metAt: null, cancelledAt: null },
      data: { metAt: new Date() },
    });
  }

  async cancel(caseId: string, targets?: SlaTarget[]) {
    await this.prisma.slaTimer.updateMany({
      where: { caseId, metAt: null, cancelledAt: null, ...(targets ? { target: { in: targets } } : {}) },
      data: { cancelledAt: new Date() },
    });
  }

  /** Timer dijeda saat WAITING_CLIENT (DRD 9.3 catatan). */
  async pause(caseId: string) {
    await this.prisma.slaTimer.updateMany({
      where: { caseId, metAt: null, breachedAt: null, cancelledAt: null, pausedAt: null },
      data: { pausedAt: new Date() },
    });
  }

  async resume(caseId: string) {
    const timers = await this.prisma.slaTimer.findMany({ where: { caseId, pausedAt: { not: null }, metAt: null, cancelledAt: null } });
    const now = Date.now();
    for (const t of timers) {
      const paused = now - (t.pausedAt as Date).getTime();
      await this.prisma.slaTimer.update({
        where: { id: t.id },
        data: { pausedAt: null, pausedMs: t.pausedMs + paused, dueAt: new Date(t.dueAt.getTime() + paused) },
      });
    }
  }

  /** Apakah sekarang di luar jam layanan untuk prioritas ini? */
  async outsideServiceHours(clientSiteId: string, priority: Prisma.CaseCreateInput["priority"], at = new Date()) {
    const site = await this.prisma.clientSite.findUniqueOrThrow({ where: { id: clientSiteId }, include: { primaryServiceSite: true } });
    const ss = site.primaryServiceSite;
    if (runsAroundTheClock(ss.serviceCalendar, priority)) return false;
    return !isWithinBusinessHours(at, site.timezone, { start: ss.businessStart, end: ss.businessEnd });
  }
}

/** Satu-satunya jalan untuk mengubah status kasus: validasi transisi, riwayat, dan siaran real-time. */
@Injectable()
export class CaseStateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sla: SlaService,
    private readonly realtime: RealtimeService,
  ) {}

  async transition(caseId: string, to: CaseStatus, actor: Actor, reason?: string, data: Prisma.CaseUncheckedUpdateManyInput = {}) {
    const current = await this.prisma.case.findUniqueOrThrow({ where: { id: caseId } });
    if (current.status === to && Object.keys(data).length === 0) return current;
    if (current.status !== to && !canTransition(current.status, to)) {
      throw conflict(`Status kasus "${STATUS_LABEL[current.status]}" tidak bisa diubah ke "${STATUS_LABEL[to]}".`);
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.case.updateMany({
        where: { id: caseId, version: current.version },
        data: { ...(data as object), status: to, version: { increment: 1 } },
      });
      if (res.count === 0) throw conflict("Kasus baru saja diubah orang lain. Muat ulang halaman lalu coba lagi.");
      if (current.status !== to) {
        await tx.caseStatusHistory.create({ data: { caseId, fromStatus: current.status, toStatus: to, actorId: actor?.id, reason } });
      }
      return tx.case.findUniqueOrThrow({ where: { id: caseId } });
    });
    if (to === "WAITING_CLIENT") await this.sla.pause(caseId);
    if (current.status === "WAITING_CLIENT" && to !== "WAITING_CLIENT") await this.sla.resume(caseId);
    if (to === "CLOSED" || to === "CANCELLED") await this.sla.cancel(caseId);
    await this.broadcast(caseId);
    return updated;
  }

  /** Mengirim case.updated ke semua pihak yang memantau kasus. */
  async broadcast(caseId: string, kind = "updated") {
    const c = await this.prisma.case.findUnique({
      where: { id: caseId },
      include: {
        clientSite: true,
        assignments: { where: { status: { in: ["OFFERED", "ACCEPTED", "INVITED"] } }, include: { mechanic: true } },
        dispatches: { include: { members: true } },
      },
    });
    if (!c) return;
    const sites = [c.clientSite.primaryServiceSiteId, c.clientSite.backupServiceSiteId, ...c.assignments.map((a) => a.mechanic.homeServiceSiteId)];
    const users = [...c.assignments.map((a) => a.mechanicId), ...c.dispatches.flatMap((d) => d.members.map((m) => m.mechanicId))];
    this.realtime.caseChanged(c, sites, users, kind);
  }
}
