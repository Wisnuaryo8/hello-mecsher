import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Role } from "@mecsher/domain";
import type { Request } from "express";
import { AuthUser, IS_PUBLIC, ROLES_KEY } from "./auth";
import { PrismaService } from "./prisma.service";
import { forbidden, unauthorized } from "./problem";
import { SESSION_COOKIE, verifySession } from "./session";

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const handlers = [ctx.getHandler(), ctx.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, handlers);
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();

    const claims = verifySession((req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE]);
    if (claims) {
      const user = await loadAuthUser(this.prisma, claims.sub);
      if (user) req.user = { ...user, demoBy: claims.demoBy };
    }
    if (isPublic) return true;
    if (!req.user) throw unauthorized();

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, handlers);
    if (roles?.length && !roles.includes(req.user.role)) throw forbidden();
    return true;
  }
}

export async function loadAuthUser(prisma: PrismaService, id: string): Promise<AuthUser | null> {
  const u = await prisma.user.findUnique({ where: { id } });
  if (!u || u.status !== "ACTIVE") return null;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    clientId: u.clientId,
    serviceSiteId: u.serviceSiteId,
    scopeSiteIds: u.scopeSiteIds,
    isPartner: u.isPartner,
    organization: u.organization,
    termsAcceptedAt: u.termsAcceptedAt,
  };
}
