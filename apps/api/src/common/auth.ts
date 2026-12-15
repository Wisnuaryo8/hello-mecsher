import { createParamDecorator, ExecutionContext, SetMetadata } from "@nestjs/common";
import type { Role } from "@mecsher/domain";

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  clientId: string | null;
  serviceSiteId: string | null;
  scopeSiteIds: string[];
  isPartner: boolean;
  organization: string | null;
  termsAcceptedAt: Date | null;
  /** Diisi bila Super Admin memakai "pindah akun demo"; berisi id Super Admin. */
  demoBy?: string;
};

export const IS_PUBLIC = "isPublic";
export const ROLES_KEY = "roles";

export const Public = () => SetMetadata(IS_PUBLIC, true);
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest<{ user: AuthUser }>();
  return req.user;
});

export const isClient = (u: AuthUser) => u.role === "CLIENT_MECHANIC" || u.role === "CLIENT_PIC";
export const isMechanic = (u: AuthUser) => u.role === "SPECIALIST" || u.role === "TECH_LEAD";
export const isCoordinatorish = (u: AuthUser) => u.role === "COORDINATOR" || u.role === "SITE_MANAGER";
