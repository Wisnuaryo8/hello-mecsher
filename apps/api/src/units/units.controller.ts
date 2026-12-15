import { Controller, Get, Param, Query, Res } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { Response } from "express";
import QRCode from "qrcode";
import { OPEN_CASE_STATUSES } from "@mecsher/domain";
import { AccessService } from "../common/access.service";
import { CurrentUser, isClient, type AuthUser } from "../common/auth";
import { PrismaService } from "../common/prisma.service";
import { notFound } from "../common/problem";
import { warrantyInfo } from "../cases/cases.service";

@Controller("units")
export class UnitsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  /** Cakupan unit per peran: klien hanya site yang ditugaskan; internal semua (Super Admin, spesialis lewat kasus). */
  private unitWhere(user: AuthUser): Prisma.UnitWhereInput {
    if (isClient(user)) return { clientSite: { clientId: user.clientId ?? "-" }, clientSiteId: { in: user.scopeSiteIds } };
    if (user.role === "COORDINATOR" || user.role === "SITE_MANAGER") {
      const s = user.serviceSiteId ?? "-";
      return { OR: [{ clientSite: { primaryServiceSiteId: s } }, { clientSite: { backupServiceSiteId: s } }] };
    }
    if (user.role === "SPECIALIST") return { cases: { some: this.access.caseWhere(user) } };
    return {};
  }

  private async shape(units: Prisma.UnitGetPayload<{ include: { clientSite: true; warranties: true } }>[]) {
    const open = await this.prisma.case.groupBy({
      by: ["unitId"],
      where: { unitId: { in: units.map((u) => u.id) }, status: { in: [...OPEN_CASE_STATUSES] } },
      _count: true,
    });
    const openMap = new Map(open.map((o) => [o.unitId, o._count]));
    return units.map((u) => ({
      id: u.id,
      unitCode: u.unitCode,
      brand: u.brand,
      model: u.model,
      modelFamily: u.modelFamily,
      serialNo: u.serialNo,
      year: u.year,
      hourMeter: u.hourMeter,
      criticality: u.criticality,
      clientSite: { id: u.clientSite.id, name: u.clientSite.name, timezone: u.clientSite.timezone },
      warranty: warrantyInfo(u.warranties, u.hourMeter),
      openCases: openMap.get(u.id) ?? 0,
    }));
  }

  @Get()
  async list(@CurrentUser() user: AuthUser, @Query("clientSiteId") clientSiteId?: string) {
    const rows = await this.prisma.unit.findMany({
      where: { AND: [this.unitWhere(user), clientSiteId ? { clientSiteId } : {}] },
      include: { clientSite: true, warranties: true },
      orderBy: [{ clientSite: { name: "asc" } }, { unitCode: "asc" }],
    });
    return this.shape(rows);
  }

  /** FR-K-03: scan stiker QR membuka form lapor yang terisi otomatis. */
  @Get("by-qr/:token")
  async byQr(@CurrentUser() user: AuthUser, @Param("token") token: string) {
    const clean = token.trim().split("/").pop() ?? "";
    const u = await this.prisma.unit.findFirst({ where: { AND: [{ qrToken: clean }, this.unitWhere(user)] }, include: { clientSite: true, warranties: true } });
    if (!u) throw notFound("QR tidak dikenali atau unit di luar site Anda.");
    return (await this.shape([u]))[0];
  }

  @Get(":id")
  async get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const u = await this.prisma.unit.findFirst({ where: { AND: [{ id }, this.unitWhere(user)] }, include: { clientSite: true, warranties: true } });
    if (!u) throw notFound("Unit tidak ditemukan.");
    const [shaped] = await this.shape([u]);
    return {
      ...shaped,
      warranties: u.warranties.map((w) => ({
        id: w.id,
        warrantyNo: w.warrantyNo,
        startDate: w.startDate,
        endDate: w.endDate,
        hmLimit: w.hmLimit,
        source: w.source,
      })),
      qrToken: isClient(user) ? undefined : u.qrToken,
    };
  }

  @Get(":id/cases")
  async cases(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const u = await this.prisma.unit.findFirst({ where: { AND: [{ id }, this.unitWhere(user)] } });
    if (!u) throw notFound("Unit tidak ditemukan.");
    return this.prisma.case.findMany({
      where: { AND: [{ unitId: id }, this.access.caseWhere(user)] },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        caseNo: true,
        status: true,
        priority: true,
        symptomCategory: true,
        symptomText: true,
        resolutionType: true,
        createdAt: true,
        rfuAt: true,
        breakdownStartedAt: true,
      },
    });
  }

  /** Gambar stiker QR (FR-A-10). Isi QR adalah URL lapor dengan token unit. */
  @Get(":id/qr.png")
  async qr(@CurrentUser() user: AuthUser, @Param("id") id: string, @Query("origin") origin: string | undefined, @Res() res: Response) {
    const u = await this.prisma.unit.findFirst({ where: { AND: [{ id }, this.unitWhere(user)] } });
    if (!u) throw notFound("Unit tidak ditemukan.");
    const base = (origin && /^https?:\/\/[\w.:-]+$/.test(origin) ? origin : process.env.PUBLIC_WEB_URL) ?? "http://localhost:3200";
    const png = await QRCode.toBuffer(`${base}/lapor?qr=${u.qrToken}`, { width: 480, margin: 2, errorCorrectionLevel: "M" });
    res.type("image/png").send(png);
  }
}
