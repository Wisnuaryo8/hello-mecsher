import { Body, Controller, Get, HttpCode, Post, Put, Res } from "@nestjs/common";
import type { Response } from "express";
import { PRIORITIES, TIME_SCALE_MAX, TRAVEL_ZONES, timeScaleSchema } from "@mecsher/domain";
import { z } from "zod";
import { CurrentUser, Roles, type AuthUser } from "../common/auth";
import { AuditService } from "../common/audit.service";
import { PrismaService } from "../common/prisma.service";
import { forbidden, notFound } from "../common/problem";
import { RealtimeService } from "../common/realtime";
import { SettingsService } from "../common/settings.service";
import { SESSION_COOKIE, cookieOptions, signSession } from "../common/session";
import { zbody } from "../common/zod.pipe";
import { DEMO_ACCOUNTS, resetDemoData } from "../demo/demo-data";

const minutes = z.coerce
  .number()
  .int()
  .min(1)
  .max(60 * 24 * 14);
const minutesOrNull = minutes.nullable();
const byPriority = <T extends z.ZodTypeAny>(t: T) => z.object({ P1: t, P2: t, P3: t, P4: t });

const settingsSchema = z.object({
  sla_table: z
    .object({
      accept: byPriority(minutes),
      firstResponse: byPriority(minutes),
      videoStart: byPriority(minutesOrNull),
      decision: byPriority(minutesOrNull),
      arrival: z.object({ A: byPriority(minutesOrNull), B: byPriority(minutesOrNull), C: byPriority(minutesOrNull) }),
    })
    .optional(),
  matching: z
    .object({
      minLevel: byPriority(z.coerce.number().int().min(1).max(4)),
      parallelOffersP1: z.coerce.number().int().min(1).max(5),
      maxSequentialCandidates: z.coerce.number().int().min(1).max(10),
      maxActiveChats: z.coerce.number().int().min(1).max(10),
      maxActiveVideos: z.coerce.number().int().min(1).max(4),
    })
    .optional(),
  cert_levels: z.record(z.string().regex(/^\d$/), z.string().trim().min(1).max(40)).optional(),
  must_onsite_list: z
    .array(z.object({ id: z.string().min(1).max(40), label: z.string().trim().min(3).max(300) }))
    .min(1)
    .max(30)
    .optional(),
  safety_checklist: z
    .object({
      items: z
        .array(z.object({ id: z.string().min(1).max(40), label: z.string().trim().min(3).max(200) }))
        .min(1)
        .max(20),
    })
    .optional(),
  params: z
    .object({
      p1RepeatSoundSeconds: z.coerce.number().int().min(5).max(300),
      p1EmailEscalationSeconds: z.coerce.number().int().min(10).max(3600),
      standbyReminderMinutes: minutes,
      noProgressMinutes: z.object({ P1: minutes, P2: minutes }).partial(),
      accessConfirmMinutes: z.object({ P1: minutes, P2: minutes }).partial(),
      siteManagerTeamThreshold: z.coerce.number().int().min(1).max(10),
      postApprovalHours: z.coerce.number().int().min(1).max(72),
      rfuAutoCloseHours: z.coerce.number().int().min(1).max(240),
      reopenDays: z.coerce.number().int().min(1).max(30),
      chatReadOnlyDays: z.coerce.number().int().min(1).max(30),
      maxAttachments: z.coerce.number().int().min(1).max(20),
      checkinRadiusMeters: z.coerce.number().int().min(50).max(5000),
    })
    .optional(),
});

/** Pengaturan (DRD Bagian 20). Nilai berubah tanpa mengubah kode. */
@Controller("admin/settings")
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  @Roles("COORDINATOR", "SITE_MANAGER", "TECH_LEAD", "SUPER_ADMIN")
  @Get()
  async all() {
    return { ...(await this.settings.all()), constants: { priorities: PRIORITIES, zones: TRAVEL_ZONES, timeScaleMax: TIME_SCALE_MAX } };
  }

  /** Technical Lead mengelola daftar wajib on-site dan checklist keselamatan; sisanya Super Admin (DRD 12.2). */
  @Roles("TECH_LEAD", "SUPER_ADMIN")
  @Put()
  async update(@CurrentUser() user: AuthUser, @Body(zbody(settingsSchema)) body: z.infer<typeof settingsSchema>) {
    const techOnly = ["must_onsite_list", "safety_checklist"];
    for (const [key, value] of Object.entries(body)) {
      if (value === undefined) continue;
      if (user.role === "TECH_LEAD" && !techOnly.includes(key))
        throw forbidden("Technical Lead hanya mengubah daftar wajib on-site dan checklist keselamatan.");
      const before = await this.settings.get<unknown>(key);
      const next =
        key === "safety_checklist" ? { version: ((before as { version?: number })?.version ?? 1) + 1, items: (value as { items: unknown[] }).items } : value;
      await this.settings.set(key, next);
      await this.audit.log(user, `settings.${key}`, { type: "setting", id: key }, { before, after: next });
    }
    return this.settings.all();
  }
}

/** Nilai yang dipakai layar kasus semua peran: daftar wajib on-site, template checklist, nama level. */
@Controller("settings")
export class FieldSettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get("field")
  async field() {
    const [mustOnsite, checklist, certLevels, params] = await Promise.all([
      this.settings.mustOnsite(),
      this.settings.checklist(),
      this.settings.certLevels(),
      this.settings.params(),
    ]);
    return {
      mustOnsite,
      checklist,
      certLevels,
      p1RepeatSoundSeconds: params.p1RepeatSoundSeconds,
      maxAttachments: params.maxAttachments,
      reopenDays: params.reopenDays,
    };
  }
}

/** Mode demo (FR-A-18). Hanya Super Admin dan hanya bila DEMO_MODE=true. */
@Controller("admin/demo")
export class DemoController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
  ) {}

  private guard() {
    if (process.env.DEMO_MODE !== "true") throw notFound("Mode demo tidak aktif di lingkungan ini.");
  }

  @Roles("SUPER_ADMIN")
  @Get("accounts")
  accounts() {
    this.guard();
    return DEMO_ACCOUNTS;
  }

  @Roles("SUPER_ADMIN")
  @HttpCode(200)
  @Post("reset")
  async reset(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    this.guard();
    const scale = await this.settings.timeScale();
    await resetDemoData(this.prisma, { keepTimeScale: scale });
    this.settings.clearCache();
    const admin = await this.prisma.user.findUniqueOrThrow({ where: { email: "admin@demo.test" } });
    res.cookie(SESSION_COOKIE, signSession({ sub: admin.id }), cookieOptions);
    await this.audit.log({ id: admin.id, name: user.name }, "demo.reset", { type: "demo", id: "reset" });
    this.realtime.toRooms(
      ["role:SUPER_ADMIN", "role:COORDINATOR", "role:SITE_MANAGER", "role:TECH_LEAD", "role:SPECIALIST", "role:CLIENT_PIC", "role:CLIENT_MECHANIC"],
      "demo.reset",
      {},
    );
    return { ok: true };
  }

  @Roles("SUPER_ADMIN")
  @Put("time-scale")
  async timeScale(@CurrentUser() user: AuthUser, @Body(zbody(timeScaleSchema)) body: { scale: number }) {
    this.guard();
    const before = await this.settings.timeScale();
    await this.settings.set("demo_time_scale", body.scale);
    await this.audit.log(user, "demo.time_scale", { type: "setting", id: "demo_time_scale" }, { before, after: body.scale });
    return { scale: body.scale };
  }

  /** Pindah cepat antar akun demo. Bisa kembali ke Super Admin dari akun mana pun yang dibuka lewat fitur ini. */
  @HttpCode(200)
  @Post("switch-account")
  async switchAccount(
    @CurrentUser() user: AuthUser,
    @Body(zbody(z.object({ email: z.string().email() }))) body: { email: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    this.guard();
    const adminId = user.role === "SUPER_ADMIN" ? user.id : user.demoBy;
    if (!adminId) throw forbidden("Pindah akun hanya untuk Super Admin.");
    const target = await this.prisma.user.findUnique({ where: { email: body.email } });
    if (!target || target.status !== "ACTIVE") throw notFound("Akun tidak ditemukan.");
    res.cookie(SESSION_COOKIE, signSession(target.id === adminId ? { sub: target.id } : { sub: target.id, demoBy: adminId }), cookieOptions);
    await this.audit.log({ id: adminId, name: "Admin Demo" }, "demo.switch_account", { type: "user", id: target.id }, { after: { email: target.email } });
    return { ok: true, role: target.role };
  }

  /** Kotak keluar email demo: email tidak benar-benar dikirim di prototype. */
  @Roles("SUPER_ADMIN")
  @Get("outbox")
  outbox() {
    this.guard();
    return this.prisma.emailOutbox.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
  }
}
