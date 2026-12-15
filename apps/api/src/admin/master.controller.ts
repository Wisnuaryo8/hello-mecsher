import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from "@nestjs/common";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import {
  clientSiteSchema,
  clientUserSchema,
  competencySchema,
  CRITICALITIES,
  MODEL_FAMILIES,
  ROLES,
  serviceSiteSchema,
  unitSchema,
  warrantySchema,
} from "@mecsher/domain";
import { z } from "zod";
import { CurrentUser, Roles, type AuthUser } from "../common/auth";
import { AuditService } from "../common/audit.service";
import { NotificationsService } from "../common/notifications";
import { PrismaService } from "../common/prisma.service";
import { badRequest, conflict, forbidden, notFound } from "../common/problem";
import { zbody } from "../common/zod.pipe";

const clientSchema = z.object({ name: z.string().trim().min(2, "Nama klien wajib diisi.").max(160) });

const mechanicSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email("Format email belum benar."),
  role: z.enum(["SPECIALIST", "TECH_LEAD"]),
  homeServiceSiteId: z.string().min(1),
  employeeNo: z.string().trim().min(1).max(40),
  level: z.coerce.number().int().min(1).max(4),
});

const userSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email("Format email belum benar."),
  role: z.enum(ROLES),
  clientId: z.string().optional().nullable(),
  serviceSiteId: z.string().optional().nullable(),
  scopeSiteIds: z.array(z.string()).default([]),
  isPartner: z.boolean().default(false),
  organization: z.string().trim().max(160).optional().nullable(),
});

const userPatchSchema = z.object({
  role: z.enum(ROLES).optional(),
  status: z.enum(["ACTIVE", "DISABLED"]).optional(),
  serviceSiteId: z.string().optional().nullable(),
  scopeSiteIds: z.array(z.string()).optional(),
});

const csvSchema = z.object({ csv: z.string().min(1, "Isi CSV kosong.").max(200_000) });

function tempPassword() {
  return randomBytes(6).toString("base64url");
}

/** Master data (FR-A-08 sampai FR-A-11). Hanya Super Admin yang mengubah; peran lain melihat. */
@Controller("admin")
export class MasterController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /* ---------- service site ---------- */

  @Get("service-sites")
  serviceSites() {
    return this.prisma.serviceSite.findMany({ orderBy: { code: "asc" }, include: { _count: { select: { mechanics: true, primaryFor: true } } } });
  }

  @Roles("SUPER_ADMIN")
  @Post("service-sites")
  async createServiceSite(@CurrentUser() user: AuthUser, @Body(zbody(serviceSiteSchema)) body: z.infer<typeof serviceSiteSchema>) {
    const s = await this.prisma.serviceSite.create({ data: body });
    await this.audit.log(user, "master.service_site.create", { type: "service_site", id: s.id }, { after: body });
    return s;
  }

  /** Super Admin mengubah semua; Site Manager hanya jam layanan service site sendiri (DRD 12.2). */
  @Roles("SUPER_ADMIN", "SITE_MANAGER")
  @Put("service-sites/:id")
  async updateServiceSite(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(serviceSiteSchema)) body: z.infer<typeof serviceSiteSchema>) {
    const before = await this.prisma.serviceSite.findUnique({ where: { id } });
    if (!before) throw notFound();
    if (user.role === "SITE_MANAGER") {
      if (before.id !== user.serviceSiteId) throw notFound();
      const s = await this.prisma.serviceSite.update({
        where: { id },
        data: { serviceCalendar: body.serviceCalendar, businessStart: body.businessStart, businessEnd: body.businessEnd },
      });
      await this.audit.log(user, "settings.service_hours", { type: "service_site", id }, { before, after: s, serviceSiteId: id });
      return s;
    }
    const s = await this.prisma.serviceSite.update({ where: { id }, data: body });
    await this.audit.log(user, "master.service_site.update", { type: "service_site", id }, { before, after: s, serviceSiteId: id });
    return s;
  }

  /* ---------- klien & site klien ---------- */

  @Roles("COORDINATOR", "SITE_MANAGER", "SUPER_ADMIN")
  @Get("clients")
  clients() {
    return this.prisma.clientCompany.findMany({
      orderBy: { name: "asc" },
      include: { sites: { include: { primaryServiceSite: true, backupServiceSite: true, _count: { select: { units: true } } }, orderBy: { name: "asc" } } },
    });
  }

  @Roles("SUPER_ADMIN")
  @Post("clients")
  async createClient(@CurrentUser() user: AuthUser, @Body(zbody(clientSchema)) body: z.infer<typeof clientSchema>) {
    const c = await this.prisma.clientCompany.create({ data: body });
    await this.audit.log(user, "master.client.create", { type: "client", id: c.id }, { after: body });
    return c;
  }

  @Roles("SUPER_ADMIN")
  @Post("client-sites")
  async createClientSite(@CurrentUser() user: AuthUser, @Body(zbody(clientSiteSchema)) body: z.infer<typeof clientSiteSchema>) {
    if (body.primaryServiceSiteId === body.backupServiceSiteId) throw badRequest("Service site cadangan harus berbeda dari service site utama.");
    const s = await this.prisma.clientSite.create({ data: { ...body, accessRequirements: { notes: body.accessRequirements } } });
    await this.audit.log(user, "master.client_site.create", { type: "client_site", id: s.id }, { after: body });
    return s;
  }

  @Roles("SUPER_ADMIN")
  @Put("client-sites/:id")
  async updateClientSite(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(clientSiteSchema)) body: z.infer<typeof clientSiteSchema>) {
    if (body.primaryServiceSiteId === body.backupServiceSiteId) throw badRequest("Service site cadangan harus berbeda dari service site utama.");
    const before = await this.prisma.clientSite.findUnique({ where: { id } });
    if (!before) throw notFound();
    const prev = before.accessRequirements as Record<string, unknown>;
    const s = await this.prisma.clientSite.update({ where: { id }, data: { ...body, accessRequirements: { ...prev, notes: body.accessRequirements } } });
    await this.audit.log(user, "master.client_site.update", { type: "client_site", id }, { before, after: s });
    return s;
  }

  /* ---------- unit & Garansi Plus ---------- */

  @Roles("SUPER_ADMIN")
  @Post("units")
  async createUnit(@CurrentUser() user: AuthUser, @Body(zbody(unitSchema)) body: z.infer<typeof unitSchema>) {
    const u = await this.prisma.unit.create({ data: { ...body, qrToken: randomBytes(9).toString("base64url") } });
    await this.audit.log(user, "master.unit.create", { type: "unit", id: u.id }, { after: body });
    return u;
  }

  @Roles("SUPER_ADMIN")
  @Put("units/:id")
  async updateUnit(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(unitSchema)) body: z.infer<typeof unitSchema>) {
    const before = await this.prisma.unit.findUnique({ where: { id } });
    if (!before) throw notFound();
    const u = await this.prisma.unit.update({ where: { id }, data: body });
    await this.audit.log(user, "master.unit.update", { type: "unit", id }, { before, after: u });
    return u;
  }

  /**
   * Impor CSV unit (FR-A-10). Kolom: site,unit_code,model_family,model,serial_no,year,hour_meter,criticality
   * Kolom site berisi nama site klien persis. Baris yang sudah ada (site + kode unit) diperbarui.
   */
  @Roles("SUPER_ADMIN")
  @HttpCode(200)
  @Post("units/import")
  async importUnits(@CurrentUser() user: AuthUser, @Body(zbody(csvSchema)) body: { csv: string }) {
    const lines = body.csv
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const header =
      lines
        .shift()
        ?.toLowerCase()
        .split(",")
        .map((h) => h.trim()) ?? [];
    const need = ["site", "unit_code", "model_family", "model", "serial_no", "year", "hour_meter", "criticality"];
    const missing = need.filter((h) => !header.includes(h));
    if (missing.length) throw badRequest(`Kolom CSV kurang: ${missing.join(", ")}.`);
    const sites = await this.prisma.clientSite.findMany();
    const result = { created: 0, updated: 0, errors: [] as { line: number; message: string }[] };
    for (const [i, line] of lines.entries()) {
      const cols = line.split(",").map((c) => c.trim());
      const row = Object.fromEntries(header.map((h, j) => [h, cols[j] ?? ""]));
      const site = sites.find((s) => s.name.toLowerCase() === row.site.toLowerCase());
      const parsed = unitSchema.safeParse({
        clientSiteId: site?.id ?? "",
        unitCode: row.unit_code,
        modelFamily: row.model_family.toUpperCase(),
        model: row.model,
        serialNo: row.serial_no,
        year: row.year,
        hourMeter: row.hour_meter,
        criticality: row.criticality.toUpperCase(),
      });
      if (!site) {
        result.errors.push({ line: i + 2, message: `Site "${row.site}" tidak ditemukan.` });
        continue;
      }
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        result.errors.push({
          line: i + 2,
          message: `${issue.path.join(".")}: ${issue.message}. Model family: ${MODEL_FAMILIES.join("/")}, kekritisan: ${CRITICALITIES.join("/")}.`,
        });
        continue;
      }
      const existing = await this.prisma.unit.findUnique({ where: { clientSiteId_unitCode: { clientSiteId: site.id, unitCode: parsed.data.unitCode } } });
      if (existing) {
        await this.prisma.unit.update({ where: { id: existing.id }, data: parsed.data });
        result.updated++;
      } else {
        await this.prisma.unit.create({ data: { ...parsed.data, qrToken: randomBytes(9).toString("base64url") } });
        result.created++;
      }
    }
    await this.audit.log(
      user,
      "master.unit.import",
      { type: "unit", id: "csv" },
      { after: { created: result.created, updated: result.updated, errors: result.errors.length } },
    );
    return result;
  }

  @Roles("SUPER_ADMIN")
  @Post("units/:id/warranties")
  async addWarranty(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(warrantySchema)) body: z.infer<typeof warrantySchema>) {
    const start = new Date(body.startDate);
    const end = new Date(body.endDate);
    if (!(end > start)) throw badRequest("Tanggal berakhir harus setelah tanggal mulai.");
    const w = await this.prisma.warranty.create({
      data: { unitId: id, warrantyNo: body.warrantyNo, startDate: start, endDate: end, hmLimit: body.hmLimit ?? null, source: "MANUAL" },
    });
    await this.audit.log(user, "master.warranty.create", { type: "warranty", id: w.id }, { after: body });
    return w;
  }

  /* ---------- mekanik & kompetensi ---------- */

  @Roles("SUPER_ADMIN")
  @Post("mechanics")
  async createMechanic(@CurrentUser() user: AuthUser, @Body(zbody(mechanicSchema)) body: z.infer<typeof mechanicSchema>) {
    if (await this.prisma.user.findUnique({ where: { email: body.email } })) throw conflict("Email sudah terdaftar.");
    const password = tempPassword();
    const u = await this.prisma.user.create({
      data: {
        name: body.name,
        email: body.email,
        role: body.role,
        passwordHash: await bcrypt.hash(password, 10),
        serviceSiteId: body.homeServiceSiteId,
        mechanic: { create: { homeServiceSiteId: body.homeServiceSiteId, employeeNo: body.employeeNo, level: body.level } },
      },
    });
    await this.notifications.email(
      [u.email],
      "Akun Hello MecSher Anda",
      `Halo ${u.name}, akun Anda sudah dibuat.\nEmail: ${u.email}\nPassword sementara: ${password}\nSegera ganti setelah login.`,
    );
    await this.audit.log(user, "master.mechanic.create", { type: "user", id: u.id }, { after: { ...body } });
    return { id: u.id };
  }

  /** AP-12 disederhanakan: Super Admin input kompetensi langsung. */
  @Roles("SUPER_ADMIN", "TECH_LEAD")
  @Post("competencies")
  async addCompetency(@CurrentUser() user: AuthUser, @Body(zbody(competencySchema)) body: z.infer<typeof competencySchema>) {
    if (user.role === "TECH_LEAD") throw forbidden("Di prototype kompetensi diinput Super Admin. Technical Lead mengusulkan lewat Super Admin.");
    const c = await this.prisma.competency.create({ data: { ...body, validUntil: new Date(body.validUntil) } });
    await this.audit.log(user, "master.competency.create", { type: "competency", id: c.id }, { after: body });
    return c;
  }

  @Roles("SUPER_ADMIN")
  @Put("competencies/:id")
  async updateCompetency(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(competencySchema)) body: z.infer<typeof competencySchema>) {
    const before = await this.prisma.competency.findUnique({ where: { id } });
    if (!before) throw notFound();
    const c = await this.prisma.competency.update({ where: { id }, data: { ...body, validUntil: new Date(body.validUntil) } });
    await this.audit.log(user, "master.competency.update", { type: "competency", id }, { before, after: c });
    return c;
  }

  /* ---------- pengguna & role (FR-A-16) ---------- */

  @Roles("SUPER_ADMIN")
  @Get("users")
  async users(@Query("q") q?: string) {
    return this.prisma.user.findMany({
      where: q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } : {},
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        clientId: true,
        serviceSiteId: true,
        scopeSiteIds: true,
        isPartner: true,
        organization: true,
        client: { select: { name: true } },
        serviceSite: { select: { code: true } },
      },
      orderBy: [{ role: "asc" }, { name: "asc" }],
    });
  }

  @Roles("SUPER_ADMIN")
  @Post("users")
  async createUser(@CurrentUser() user: AuthUser, @Body(zbody(userSchema)) body: z.infer<typeof userSchema>) {
    if (await this.prisma.user.findUnique({ where: { email: body.email } })) throw conflict("Email sudah terdaftar.");
    if (["CLIENT_MECHANIC", "CLIENT_PIC"].includes(body.role) && (!body.clientId || !body.scopeSiteIds.length))
      throw badRequest("Pengguna klien wajib punya klien dan minimal satu site.");
    if (["SPECIALIST", "TECH_LEAD"].includes(body.role))
      throw badRequest("Mekanik dibuat lewat menu Mekanik & Kompetensi agar profil kompetensinya ikut dibuat.");
    const password = tempPassword();
    const u = await this.prisma.user.create({ data: { ...body, passwordHash: await bcrypt.hash(password, 10) } });
    await this.notifications.email(
      [u.email],
      "Undangan Hello MecSher",
      `Halo ${u.name}, akun Anda sudah dibuat.\nEmail: ${u.email}\nPassword sementara: ${password}`,
    );
    await this.audit.log(user, "user.create", { type: "user", id: u.id }, { after: { ...body } });
    return { id: u.id };
  }

  /** AP-14 disederhanakan: perubahan role tanpa four-eyes di prototype, tetapi tercatat di audit log. */
  @Roles("SUPER_ADMIN")
  @Patch("users/:id")
  async patchUser(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(userPatchSchema)) body: z.infer<typeof userPatchSchema>) {
    if (id === user.id && (body.status === "DISABLED" || (body.role && body.role !== "SUPER_ADMIN")))
      throw badRequest("Anda tidak bisa menonaktifkan atau menurunkan akun sendiri.");
    const before = await this.prisma.user.findUnique({ where: { id } });
    if (!before) throw notFound();
    const u = await this.prisma.user.update({ where: { id }, data: body });
    await this.audit.log(
      user,
      "user.update",
      { type: "user", id },
      { before: { role: before.role, status: before.status }, after: { role: u.role, status: u.status } },
    );
    return { ok: true };
  }
}

/** PIC klien mengelola akun mekanik klien dan mitra (FR-K-17, AP-02 self-service). */
@Controller("client/users")
@Roles("CLIENT_PIC")
export class ClientUsersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  @Get()
  async list(@CurrentUser() user: AuthUser) {
    const [users, sites] = await Promise.all([
      this.prisma.user.findMany({
        where: { clientId: user.clientId ?? "-", role: "CLIENT_MECHANIC" },
        select: {
          id: true,
          name: true,
          email: true,
          status: true,
          isPartner: true,
          organization: true,
          scopeSiteIds: true,
          termsAcceptedAt: true,
          createdAt: true,
        },
        orderBy: { name: "asc" },
      }),
      this.prisma.clientSite.findMany({ where: { id: { in: user.scopeSiteIds } }, select: { id: true, name: true } }),
    ]);
    return { users, sites };
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body(zbody(clientUserSchema)) body: z.infer<typeof clientUserSchema>) {
    if (body.scopeSiteIds.some((s) => !user.scopeSiteIds.includes(s))) throw badRequest("Anda hanya bisa memberi akses ke site yang Anda kelola.");
    if (await this.prisma.user.findUnique({ where: { email: body.email } })) throw conflict("Email sudah terdaftar.");
    const password = tempPassword();
    const client = await this.prisma.clientCompany.findUniqueOrThrow({ where: { id: user.clientId ?? "-" } });
    const u = await this.prisma.user.create({
      data: {
        name: body.name,
        email: body.email,
        role: "CLIENT_MECHANIC",
        clientId: client.id,
        scopeSiteIds: body.scopeSiteIds,
        isPartner: body.isPartner,
        organization: body.isPartner ? `Mitra ${client.name}` : client.name,
        passwordHash: await bcrypt.hash(password, 10),
      },
    });
    await this.notifications.email(
      [u.email],
      "Undangan Hello MecSher",
      `Halo ${u.name}, ${user.name} mengundang Anda sebagai mekanik ${body.isPartner ? "mitra" : "klien"}.\nEmail: ${u.email}\nPassword sementara: ${password}`,
    );
    await this.audit.log(
      user,
      "client_user.create",
      { type: "user", id: u.id },
      { after: { name: body.name, email: body.email, isPartner: body.isPartner, scopeSiteIds: body.scopeSiteIds } },
    );
    return { id: u.id };
  }

  @Patch(":id")
  async patch(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body(zbody(z.object({ status: z.enum(["ACTIVE", "DISABLED"]) }))) body: { status: "ACTIVE" | "DISABLED" },
  ) {
    const target = await this.prisma.user.findFirst({ where: { id, clientId: user.clientId ?? "-", role: "CLIENT_MECHANIC" } });
    if (!target) throw notFound();
    await this.prisma.user.update({ where: { id }, data: { status: body.status } });
    await this.audit.log(user, "client_user.status", { type: "user", id }, { before: target.status, after: body.status });
    return { ok: true };
  }
}
