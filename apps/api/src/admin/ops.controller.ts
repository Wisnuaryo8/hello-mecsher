import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { availabilitySchema, MODEL_FAMILIES, onCallShiftSchema, SYSTEMS, type Availability } from "@mecsher/domain";
import { z } from "zod";
import { AccessService } from "../common/access.service";
import { CurrentUser, Roles, type AuthUser } from "../common/auth";
import { AuditService } from "../common/audit.service";
import { PrismaService } from "../common/prisma.service";
import { badRequest, notFound } from "../common/problem";
import { RealtimeService } from "../common/realtime";
import { SettingsService } from "../common/settings.service";
import { zbody } from "../common/zod.pipe";
import { CasesService } from "../cases/cases.service";
import { MatchingService } from "../cases/matching.service";

@Controller()
export class OpsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cases: CasesService,
    private readonly matching: MatchingService,
    private readonly settings: SettingsService,
    private readonly realtime: RealtimeService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
  ) {}

  /** Papan kasus live (FR-A-01): urut prioritas lalu sisa SLA. */
  @Roles("COORDINATOR", "SITE_MANAGER", "TECH_LEAD", "SUPER_ADMIN")
  @Get("admin/board")
  async board(@CurrentUser() user: AuthUser) {
    const items = await this.cases.list(user, { open: true });
    const count = (p: string) => items.filter((i) => i.priority === p).length;
    return {
      items,
      stats: {
        open: items.length,
        P1: count("P1"),
        P2: count("P2"),
        P3: count("P3"),
        P4: count("P4"),
        queue: items.filter((i) => i.status === "COORDINATOR_QUEUE").length,
        breached: items.filter((i) => i.breached).length,
        onsite: items.filter((i) => i.status.startsWith("ONSITE")).length,
        outsideWarranty: items.filter((i) => !i.warrantyCovered).length,
      },
      timeScale: await this.settings.timeScale(),
    };
  }

  /** Papan ketersediaan spesialis (FR-A-03): status, beban, kompetensi. */
  @Roles("COORDINATOR", "SITE_MANAGER", "TECH_LEAD", "SUPER_ADMIN", "SPECIALIST")
  @Get("admin/mechanics")
  async mechanics(@Query("serviceSiteId") serviceSiteId?: string) {
    const now = new Date();
    const rows = await this.prisma.mechanicProfile.findMany({
      where: serviceSiteId ? { homeServiceSiteId: serviceSiteId } : {},
      include: {
        user: true,
        homeServiceSite: true,
        competencies: { orderBy: [{ modelFamily: "asc" }, { system: "asc" }] },
        shifts: { where: { startAt: { lte: now }, endAt: { gte: now } } },
      },
      orderBy: [{ homeServiceSite: { code: "asc" } }, { level: "desc" }],
    });
    const levels = await this.settings.certLevels();
    return Promise.all(
      rows.map(async (m) => ({
        id: m.userId,
        name: m.user.name,
        email: m.user.email,
        role: m.user.role,
        status: m.user.status,
        employeeNo: m.employeeNo,
        level: m.level,
        levelLabel: levels[m.level] ?? `L${m.level}`,
        availability: m.availability,
        onCallNow: m.shifts.length > 0,
        homeSite: { id: m.homeServiceSite.id, code: m.homeServiceSite.code, name: m.homeServiceSite.name },
        activeCases: await this.matching.activeCaseCount(m.userId),
        activeVideo: await this.prisma.remoteSession.count({
          where: { endedAt: null, case: { assignments: { some: { mechanicId: m.userId, status: "ACCEPTED", role: "PRIMARY", endedAt: null } } } },
        }),
        competencies: m.competencies.map((c) => ({
          id: c.id,
          modelFamily: c.modelFamily,
          system: c.system,
          level: c.level,
          certificateNo: c.certificateNo,
          validUntil: c.validUntil,
          active: c.validUntil > now,
        })),
      })),
    );
  }

  @Roles("SPECIALIST", "TECH_LEAD")
  @HttpCode(200)
  @Post("me/availability")
  async availability(@CurrentUser() user: AuthUser, @Body(zbody(availabilitySchema)) body: { availability: Availability }) {
    const before = await this.prisma.mechanicProfile.findUnique({ where: { userId: user.id } });
    if (!before) throw notFound();
    await this.prisma.mechanicProfile.update({ where: { userId: user.id }, data: { availability: body.availability } });
    await this.audit.log(user, "mechanic.availability", { type: "mechanic", id: user.id }, { before: before.availability, after: body.availability });
    this.realtime.toRooms([`site:${before.homeServiceSiteId}:ops`, "role:SUPER_ADMIN"], "mechanics.updated", {});
    // Spesialis yang kembali tersedia bisa langsung mengambil kasus yang menunggu.
    if (body.availability === "AVAILABLE" || body.availability === "ON_CALL") {
      const waiting = await this.prisma.case.findMany({
        where: { status: "AWAITING_SPECIALIST", assignments: { none: { status: "OFFERED" } } },
        select: { id: true },
      });
      for (const c of waiting) await this.matching.offerNext(c.id);
    }
    return { ok: true };
  }

  @Roles("SPECIALIST", "TECH_LEAD")
  @Get("me/competencies")
  async myCompetencies(@CurrentUser() user: AuthUser) {
    const m = await this.prisma.mechanicProfile.findUnique({
      where: { userId: user.id },
      include: { competencies: { orderBy: { validUntil: "asc" } }, homeServiceSite: true },
    });
    if (!m) throw notFound();
    const levels = await this.settings.certLevels();
    const now = Date.now();
    return {
      level: m.level,
      levelLabel: levels[m.level] ?? `L${m.level}`,
      homeSite: m.homeServiceSite.name,
      employeeNo: m.employeeNo,
      competencies: m.competencies.map((c) => ({
        ...c,
        active: c.validUntil.getTime() > now,
        daysLeft: Math.ceil((c.validUntil.getTime() - now) / 86_400_000),
      })),
    };
  }

  /* -------------------- roster on-call (FR-A-04, FR-A-05) -------------------- */

  @Roles("COORDINATOR", "SITE_MANAGER", "TECH_LEAD", "SUPER_ADMIN", "SPECIALIST")
  @Get("admin/on-call")
  async roster(@CurrentUser() user: AuthUser, @Query("serviceSiteId") serviceSiteId?: string, @Query("from") from?: string, @Query("to") to?: string) {
    const start = from ? new Date(from) : new Date(Date.now() - 86_400_000);
    const end = to ? new Date(to) : new Date(start.getTime() + 7 * 86_400_000);
    const site = serviceSiteId ?? user.serviceSiteId ?? undefined;
    const shifts = await this.prisma.onCallShift.findMany({
      where: { ...(site ? { serviceSiteId: site } : {}), startAt: { lt: end }, endAt: { gt: start } },
      include: { mechanic: { include: { user: true } }, serviceSite: true },
      orderBy: { startAt: "asc" },
    });
    return shifts.map((s) => ({
      id: s.id,
      mechanicId: s.mechanicId,
      name: s.mechanic.user.name,
      level: s.mechanic.level,
      serviceSite: s.serviceSite.code,
      startAt: s.startAt,
      endAt: s.endAt,
    }));
  }

  @Roles("COORDINATOR", "SITE_MANAGER", "SUPER_ADMIN")
  @Post("admin/on-call/shifts")
  async addShift(@CurrentUser() user: AuthUser, @Body(zbody(onCallShiftSchema)) body: z.infer<typeof onCallShiftSchema>) {
    const startAt = new Date(body.startAt);
    const endAt = new Date(body.endAt);
    if (!(endAt > startAt)) throw badRequest("Jam selesai harus setelah jam mulai.");
    if (user.role !== "SUPER_ADMIN" && body.serviceSiteId !== user.serviceSiteId) throw badRequest("Roster hanya untuk service site Anda.");
    const overlap = await this.prisma.onCallShift.findFirst({ where: { mechanicId: body.mechanicId, startAt: { lt: endAt }, endAt: { gt: startAt } } });
    if (overlap) throw badRequest("Spesialis sudah punya jadwal on-call yang bertumpuk di jam itu.");
    const s = await this.prisma.onCallShift.create({ data: { mechanicId: body.mechanicId, serviceSiteId: body.serviceSiteId, startAt, endAt } });
    await this.audit.log(user, "roster.add", { type: "on_call_shift", id: s.id }, { after: body, serviceSiteId: body.serviceSiteId });
    return s;
  }

  @Roles("COORDINATOR", "SITE_MANAGER", "SUPER_ADMIN")
  @Delete("admin/on-call/shifts/:id")
  async removeShift(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const s = await this.prisma.onCallShift.findUnique({ where: { id } });
    if (!s || (user.role !== "SUPER_ADMIN" && s.serviceSiteId !== user.serviceSiteId)) throw notFound();
    await this.prisma.onCallShift.delete({ where: { id } });
    await this.audit.log(user, "roster.remove", { type: "on_call_shift", id }, { before: s, serviceSiteId: s.serviceSiteId });
    return { ok: true };
  }

  /** Celah roster: hari tanpa spesialis kompeten (L3+, sertifikat aktif) on-call per model family x sistem. */
  @Roles("COORDINATOR", "SITE_MANAGER", "TECH_LEAD", "SUPER_ADMIN")
  @Get("admin/on-call/gaps")
  async gaps(@CurrentUser() user: AuthUser, @Query("serviceSiteId") serviceSiteId?: string, @Query("from") from?: string, @Query("days") days?: string) {
    const site = serviceSiteId ?? user.serviceSiteId;
    const start = from ? new Date(from) : new Date();
    start.setHours(0, 0, 0, 0);
    const n = Math.min(Number(days) || 7, 31);
    const shifts = await this.prisma.onCallShift.findMany({
      where: { ...(site ? { serviceSiteId: site } : {}), startAt: { lt: new Date(start.getTime() + n * 86_400_000) }, endAt: { gt: start } },
      include: { mechanic: { include: { competencies: true } } },
    });
    const result: { date: string; modelFamily: string; system: string }[] = [];
    for (let i = 0; i < n; i++) {
      const dayStart = new Date(start.getTime() + i * 86_400_000);
      const dayEnd = new Date(dayStart.getTime() + 86_400_000);
      const onDay = shifts.filter((s) => s.startAt < dayEnd && s.endAt > dayStart);
      for (const mf of MODEL_FAMILIES) {
        for (const sys of SYSTEMS) {
          const covered = onDay.some((s) =>
            s.mechanic.competencies.some((c) => c.modelFamily === mf && c.system === sys && c.level >= 3 && c.validUntil > dayStart),
          );
          if (!covered) result.push({ date: dayStart.toISOString(), modelFamily: mf, system: sys });
        }
      }
    }
    return result;
  }

  /* -------------------- laporan dasar (FR-A-14, FR-K-16) -------------------- */

  @Roles("CLIENT_PIC", "COORDINATOR", "SITE_MANAGER", "TECH_LEAD", "SUPER_ADMIN")
  @Get("reports/summary")
  async summary(@CurrentUser() user: AuthUser, @Query("days") daysQ?: string) {
    const days = Math.min(Number(daysQ) || 30, 365);
    const since = new Date(Date.now() - days * 86_400_000);
    const where: Prisma.CaseWhereInput = { AND: [this.access.caseWhere(user), { createdAt: { gte: since } }] };
    const cases = await this.prisma.case.findMany({
      where,
      include: { timers: true, dispatches: true, unit: true, assignments: { where: { role: "PRIMARY", status: "ACCEPTED" } } },
    });
    const closed = cases.filter((c) => c.status === "CLOSED");
    const remote = closed.filter((c) => c.resolutionType && c.resolutionType !== "ONSITE_FIX" && !c.dispatches.some((d) => d.status === "COMPLETED"));
    const median = (xs: number[]) => {
      if (!xs.length) return null;
      const s = [...xs].sort((a, b) => a - b);
      const mid = Math.floor(s.length / 2);
      return Math.round(s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2);
    };
    const minutesBetween = (a: Date, b: Date | null) => (b ? (b.getTime() - a.getTime()) / 60000 : null);
    const acceptMins = cases.map((c) => minutesBetween(c.createdAt, c.assignments[0]?.acceptedAt ?? null)).filter((x): x is number => x != null);
    const firstResp = cases.map((c) => minutesBetween(c.createdAt, c.firstResponseAt)).filter((x): x is number => x != null);
    const mttr = closed.map((c) => minutesBetween(c.breakdownStartedAt, c.rfuAt)).filter((x): x is number => x != null);
    const timers = cases.flatMap((c) => c.timers).filter((t) => !t.cancelledAt && (t.metAt || t.breachedAt));
    const byPriority = (["P1", "P2", "P3", "P4"] as const).map((p) => ({ priority: p, count: cases.filter((c) => c.priority === p).length }));
    const downtime = new Map<string, { unit: string; minutes: number; cases: number }>();
    for (const c of cases) {
      const end = c.rfuAt ?? (c.status === "CANCELLED" ? c.closedAt : new Date());
      if (!end) continue;
      const key = c.unitId;
      const row = downtime.get(key) ?? { unit: `${c.unit.unitCode} ${c.unit.model}`, minutes: 0, cases: 0 };
      row.minutes += Math.max(0, (end.getTime() - c.breakdownStartedAt.getTime()) / 60000);
      row.cases += 1;
      downtime.set(key, row);
    }
    return {
      days,
      total: cases.length,
      open: cases.filter((c) => !["CLOSED", "CANCELLED"].includes(c.status)).length,
      closed: closed.length,
      byPriority,
      remoteResolutionRate: closed.length ? Math.round((remote.length / closed.length) * 100) : null,
      medianAcceptMinutes: median(acceptMins),
      medianFirstResponseMinutes: median(firstResp),
      medianMttrMinutes: median(mttr),
      slaCompliance: timers.length ? Math.round((timers.filter((t) => t.metAt && !t.breachedAt).length / timers.length) * 100) : null,
      slaMeasured: timers.length,
      reopenRate: closed.length ? Math.round((cases.filter((c) => c.reopenCount > 0).length / closed.length) * 100) : null,
      avgRating: closed.filter((c) => c.rating).length
        ? Number((closed.reduce((a, c) => a + (c.rating ?? 0), 0) / closed.filter((c) => c.rating).length).toFixed(1))
        : null,
      downtimeByUnit: [...downtime.values()].map((r) => ({ ...r, minutes: Math.round(r.minutes) })).sort((a, b) => b.minutes - a.minutes),
    };
  }

  /* -------------------- audit log (FR-A-17) -------------------- */

  @Roles("COORDINATOR", "SITE_MANAGER", "SUPER_ADMIN")
  @Get("admin/audit-logs")
  async auditLogs(@CurrentUser() user: AuthUser, @Query("action") action?: string, @Query("q") q?: string) {
    const scoped: Prisma.AuditLogWhereInput =
      user.role === "SUPER_ADMIN"
        ? {}
        : {
            OR: [
              { serviceSiteId: user.serviceSiteId },
              { caseId: { in: (await this.prisma.case.findMany({ where: this.access.caseWhere(user), select: { id: true } })).map((c) => c.id) } },
            ],
          };
    return this.prisma.auditLog.findMany({
      where: {
        AND: [
          scoped,
          action ? { action: { startsWith: action } } : {},
          q
            ? { OR: [{ actorName: { contains: q, mode: "insensitive" } }, { reason: { contains: q, mode: "insensitive" } }, { entityId: { contains: q } }] }
            : {},
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 300,
    });
  }
}
