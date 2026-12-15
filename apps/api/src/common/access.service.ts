import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { INTERNAL_ROLES } from "@mecsher/domain";
import type { AuthUser } from "./auth";
import { PrismaService } from "./prisma.service";
import { notFound } from "./problem";

/**
 * Model akses: peran + atribut (tenant klien, site klien, service site, kepemilikan kasus).
 * Data di luar cakupan selalu dijawab 404 agar keberadaannya tidak bocor (DRD Bagian 15).
 */
@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService) {}

  isInternal(user: AuthUser) {
    return INTERNAL_ROLES.includes(user.role);
  }

  caseWhere(user: AuthUser): Prisma.CaseWhereInput {
    switch (user.role) {
      case "SUPER_ADMIN":
      case "TECH_LEAD":
        return {};
      case "CLIENT_MECHANIC":
      case "CLIENT_PIC":
        return { clientId: user.clientId ?? "-", clientSiteId: { in: user.scopeSiteIds } };
      case "SPECIALIST":
        return {
          OR: [
            { assignments: { some: { mechanicId: user.id, status: { in: ["OFFERED", "ACCEPTED", "INVITED"] } } } },
            { dispatches: { some: { members: { some: { mechanicId: user.id } } } } },
          ],
        };
      case "COORDINATOR":
      case "SITE_MANAGER": {
        const site = user.serviceSiteId ?? "-";
        return {
          OR: [
            { clientSite: { primaryServiceSiteId: site } },
            { clientSite: { backupServiceSiteId: site } },
            { assignments: { some: { status: "ACCEPTED", mechanic: { homeServiceSiteId: site } } } },
          ],
        };
      }
    }
  }

  async caseOr404(user: AuthUser, caseId: string) {
    const found = await this.prisma.case.findFirst({ where: { AND: [{ id: caseId }, this.caseWhere(user)] } });
    if (!found) throw notFound("Kasus tidak ditemukan.");
    return found;
  }

  /** Siapa yang boleh menulis di chat dan ikut video kasus. */
  async canParticipate(user: AuthUser, caseId: string): Promise<boolean> {
    if (user.role === "CLIENT_MECHANIC" || user.role === "CLIENT_PIC" || user.role === "COORDINATOR") return true;
    if (user.role === "SPECIALIST" || user.role === "TECH_LEAD") {
      const a = await this.prisma.caseAssignment.findFirst({
        where: { caseId, mechanicId: user.id, status: { in: ["ACCEPTED", "INVITED"] }, endedAt: null },
      });
      if (a) return true;
      const member = await this.prisma.dispatchMember.findFirst({ where: { mechanicId: user.id, dispatch: { caseId, status: { notIn: ["CANCELLED"] } } } });
      return !!member;
    }
    return false;
  }

  async primaryAssignment(caseId: string) {
    return this.prisma.caseAssignment.findFirst({
      where: { caseId, role: "PRIMARY", status: "ACCEPTED", endedAt: null },
      include: { mechanic: { include: { user: true } } },
      orderBy: { acceptedAt: "desc" },
    });
  }

  async isPrimary(user: AuthUser, caseId: string) {
    const a = await this.primaryAssignment(caseId);
    return a?.mechanicId === user.id;
  }

  /* ---------------- penerima notifikasi ---------------- */

  async coordinatorsFor(serviceSiteIds: (string | null | undefined)[], roles: ("COORDINATOR" | "SITE_MANAGER")[] = ["COORDINATOR"]) {
    const ids = serviceSiteIds.filter((x): x is string => !!x);
    if (!ids.length) return [];
    return this.prisma.user.findMany({ where: { role: { in: roles }, serviceSiteId: { in: ids }, status: "ACTIVE" } });
  }

  async clientUsersFor(clientId: string, clientSiteId: string, roles: ("CLIENT_MECHANIC" | "CLIENT_PIC")[]) {
    return this.prisma.user.findMany({
      where: { clientId, role: { in: roles }, scopeSiteIds: { has: clientSiteId }, status: "ACTIVE" },
    });
  }

  async superAdmins() {
    return this.prisma.user.findMany({ where: { role: "SUPER_ADMIN", status: "ACTIVE" } });
  }
}
