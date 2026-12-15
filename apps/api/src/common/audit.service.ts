import { Injectable } from "@nestjs/common";
import type { AuthUser } from "./auth";
import { PrismaService } from "./prisma.service";

/** Log aksi penting: approval, ubah prioritas, assign, stop work, dan sejenisnya (NFR Audit). */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(
    actor: Pick<AuthUser, "id" | "name"> | null,
    action: string,
    entity: { type: string; id: string },
    extra: { before?: unknown; after?: unknown; reason?: string; caseId?: string; serviceSiteId?: string | null } = {},
  ) {
    await this.prisma.auditLog.create({
      data: {
        actorId: actor?.id,
        actorName: actor?.name ?? "Sistem",
        action,
        entityType: entity.type,
        entityId: entity.id,
        caseId: extra.caseId,
        serviceSiteId: extra.serviceSiteId ?? undefined,
        before: extra.before === undefined ? undefined : (extra.before as object),
        after: extra.after === undefined ? undefined : (extra.after as object),
        reason: extra.reason,
      },
    });
  }
}
