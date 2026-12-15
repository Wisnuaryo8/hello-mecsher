import { Body, Controller, Get, HttpCode, Post, Res } from "@nestjs/common";
import bcrypt from "bcryptjs";
import type { Response } from "express";
import { loginSchema, type LoginInput } from "@mecsher/domain";
import { CurrentUser, Public, isClient, type AuthUser } from "../common/auth";
import { PrismaService } from "../common/prisma.service";
import { Problem } from "../common/problem";
import { SESSION_COOKIE, cookieOptions, signSession } from "../common/session";
import { zbody } from "../common/zod.pipe";
import { notFound } from "../common/problem";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "../demo/demo-data";

@Controller("auth")
export class AuthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Post("login")
  @HttpCode(200)
  async login(@Body(zbody(loginSchema)) input: LoginInput, @Res({ passthrough: true }) res: Response) {
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    const ok = user && user.status === "ACTIVE" && (await bcrypt.compare(input.password, user.passwordHash));
    if (!user || !ok) throw new Problem(401, "Login gagal", "Email atau password salah.");
    res.cookie(SESSION_COOKIE, signSession({ sub: user.id }), cookieOptions);
    return this.profile(user.id, undefined);
  }

  @Public()
  @Post("logout")
  @HttpCode(200)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  }

  /** Daftar akun demo untuk halaman login. Hanya ada di lingkungan demo (DEMO_MODE=true). */
  @Public()
  @Get("demo-accounts")
  demoAccounts() {
    if (process.env.DEMO_MODE !== "true") throw notFound();
    return { password: DEMO_PASSWORD, accounts: DEMO_ACCOUNTS };
  }

  @Get("me")
  me(@CurrentUser() user: AuthUser) {
    return this.profile(user.id, user.demoBy);
  }

  /** SF-05: ketentuan arahan remote disetujui saat login pertama. */
  @Post("accept-terms")
  @HttpCode(200)
  async acceptTerms(@CurrentUser() user: AuthUser) {
    await this.prisma.user.update({ where: { id: user.id }, data: { termsAcceptedAt: new Date() } });
    return this.profile(user.id, user.demoBy);
  }

  private async profile(id: string, demoBy: string | undefined) {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id },
      include: { client: true, serviceSite: true, mechanic: { include: { homeServiceSite: true } } },
    });
    const sites = u.scopeSiteIds.length
      ? await this.prisma.clientSite.findMany({
          where: { id: { in: u.scopeSiteIds } },
          select: { id: true, name: true, timezone: true, cameraPolicy: true, ertContact: true },
        })
      : [];
    const auth = { role: u.role } as AuthUser;
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      organization: u.organization,
      isPartner: u.isPartner,
      client: u.client ? { id: u.client.id, name: u.client.name } : null,
      serviceSite: u.serviceSite ? { id: u.serviceSite.id, code: u.serviceSite.code, name: u.serviceSite.name, timezone: u.serviceSite.timezone } : null,
      sites,
      mechanic: u.mechanic
        ? {
            level: u.mechanic.level,
            availability: u.mechanic.availability,
            employeeNo: u.mechanic.employeeNo,
            homeServiceSite: u.mechanic.homeServiceSite.name,
          }
        : null,
      needsTerms: isClient(auth) && !u.termsAcceptedAt,
      demoBy: demoBy ?? null,
      demoMode: process.env.DEMO_MODE === "true",
    };
  }
}
