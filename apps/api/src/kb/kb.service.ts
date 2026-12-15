import { Body, Controller, Get, Injectable, Param, Post, Put, Query } from "@nestjs/common";
import type { ModelFamily, Prisma, SystemArea } from "@prisma/client";
import { kbArticleSchema, reasonSchema, type KbArticleInput } from "@mecsher/domain";
import { CurrentUser, Roles, isClient, type AuthUser } from "../common/auth";
import { AuditService } from "../common/audit.service";
import { NotificationsService } from "../common/notifications";
import { PrismaService } from "../common/prisma.service";
import { conflict, forbidden, notFound } from "../common/problem";
import { RealtimeService } from "../common/realtime";
import { zbody } from "../common/zod.pipe";

const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 3),
  );

@Injectable()
export class KbService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
  ) {}

  /** L0: saran artikel berdasarkan model family, sistem, kode error, dan kata kunci gejala. */
  async suggest(q: { modelFamily: ModelFamily; system: SystemArea; faultCodes: string[]; text: string }) {
    const rows = await this.prisma.kbArticle.findMany({ where: { status: "PUBLISHED", modelFamily: q.modelFamily } });
    const codes = new Set(q.faultCodes.map((c) => c.toUpperCase()));
    const textWords = words(q.text);
    return rows
      .map((a) => {
        let score = 0;
        if (a.faultCodes.some((c) => codes.has(c.toUpperCase()))) score += 3;
        if (a.system === q.system) score += 2;
        const overlap = [...words(`${a.title} ${a.symptoms}`)].filter((w) => textWords.has(w)).length;
        score += Math.min(overlap, 3) * 0.5;
        return { a, score };
      })
      .filter((x) => x.score >= 2)
      .sort((x, y) => y.score - x.score || Number(x.a.isPlaceholder) - Number(y.a.isPlaceholder))
      .slice(0, 3)
      .map(({ a }) => ({ id: a.id, title: a.title, modelFamily: a.modelFamily, system: a.system, faultCodes: a.faultCodes, isPlaceholder: a.isPlaceholder }));
  }

  async search(user: AuthUser, q: { q?: string; modelFamily?: string; faultCode?: string; status?: string; mine?: boolean }) {
    const where: Prisma.KbArticleWhereInput = {
      AND: [
        isClient(user) || !q.status ? { status: "PUBLISHED" } : q.status === "ALL" ? {} : { status: q.status as Prisma.EnumKbStatusFilter["equals"] },
        q.mine ? { authorId: user.id } : {},
        q.modelFamily ? { modelFamily: q.modelFamily as ModelFamily } : {},
        q.faultCode ? { faultCodes: { has: q.faultCode.toUpperCase() } } : {},
        q.q
          ? {
              OR: [
                { title: { contains: q.q, mode: "insensitive" } },
                { symptoms: { contains: q.q, mode: "insensitive" } },
                { steps: { contains: q.q, mode: "insensitive" } },
              ],
            }
          : {},
      ],
    };
    if (q.mine) (where.AND as Prisma.KbArticleWhereInput[])[0] = {};
    const rows = await this.prisma.kbArticle.findMany({ where, orderBy: { updatedAt: "desc" }, take: 100 });
    const authorIds = [...new Set(rows.flatMap((r) => [r.authorId, r.reviewerId].filter((x): x is string => !!x)))];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    return rows.map((r) => ({ ...r, authorName: names.get(r.authorId) ?? "-", reviewerName: r.reviewerId ? (names.get(r.reviewerId) ?? "-") : null }));
  }

  async get(user: AuthUser, id: string) {
    const a = await this.prisma.kbArticle.findUnique({ where: { id } });
    if (!a || (a.status !== "PUBLISHED" && (isClient(user) || (user.role === "SPECIALIST" && a.authorId !== user.id))))
      throw notFound("Artikel tidak ditemukan.");
    const author = await this.prisma.user.findUnique({ where: { id: a.authorId }, select: { name: true } });
    const reviewer = a.reviewerId ? await this.prisma.user.findUnique({ where: { id: a.reviewerId }, select: { name: true } }) : null;
    return { ...a, authorName: author?.name ?? "-", reviewerName: reviewer?.name ?? null };
  }

  async create(user: AuthUser, input: KbArticleInput) {
    const a = await this.prisma.kbArticle.create({
      data: { ...input, faultCodes: input.faultCodes.map((c) => c.toUpperCase()), authorId: user.id, status: "DRAFT" },
    });
    await this.audit.log(user, "kb.create", { type: "kb", id: a.id });
    return a;
  }

  async update(user: AuthUser, id: string, input: KbArticleInput) {
    const a = await this.prisma.kbArticle.findUnique({ where: { id } });
    if (!a) throw notFound("Artikel tidak ditemukan.");
    if (a.authorId !== user.id && user.role !== "SUPER_ADMIN") throw forbidden("Hanya penulis yang bisa mengubah draf.");
    if (a.status === "IN_REVIEW") throw conflict("Artikel sedang direview.");
    const nextVersion = a.status === "PUBLISHED" ? a.version + 1 : a.version;
    return this.prisma.kbArticle.update({
      where: { id },
      data: { ...input, faultCodes: input.faultCodes.map((c) => c.toUpperCase()), status: "DRAFT", version: nextVersion, isPlaceholder: false },
    });
  }

  async submit(user: AuthUser, id: string) {
    const a = await this.prisma.kbArticle.findUnique({ where: { id } });
    if (!a) throw notFound("Artikel tidak ditemukan.");
    if (a.authorId !== user.id) throw forbidden("Hanya penulis yang bisa mengajukan review.");
    if (a.status !== "DRAFT") throw conflict("Hanya draf yang bisa diajukan.");
    await this.prisma.kbArticle.update({ where: { id }, data: { status: "IN_REVIEW" } });
    const due = new Date(Date.now() + 5 * 86_400_000);
    await this.prisma.approvalRequest.create({
      data: {
        type: "KB_PUBLISH",
        referenceId: id,
        requestedById: user.id,
        approverRole: "TECH_LEAD",
        title: `Review artikel KB: ${a.title}`,
        dueAt: due,
        snapshot: { title: a.title, modelFamily: a.modelFamily, system: a.system, version: a.version, author: user.name },
      },
    });
    const leads = await this.prisma.user.findMany({ where: { role: "TECH_LEAD", status: "ACTIVE", id: { not: user.id } } });
    await this.notifications.notify(leads, {
      type: "kb.review",
      title: `Artikel KB menunggu review`,
      body: `${a.title} oleh ${user.name}.`,
      link: `/admin/approval`,
    });
    this.realtime.toRooms(["role:TECH_LEAD", "role:SUPER_ADMIN"], "approval.updated", {});
    await this.audit.log(user, "kb.submit", { type: "kb", id });
    return { ok: true };
  }

  /** Maker-checker (AP-11): penulis tidak boleh mempublikasikan artikelnya sendiri. */
  async publish(user: AuthUser, id: string) {
    const a = await this.prisma.kbArticle.findUnique({ where: { id } });
    if (!a) throw notFound("Artikel tidak ditemukan.");
    if (user.role !== "TECH_LEAD" && user.role !== "SUPER_ADMIN") throw forbidden("Publikasi artikel dilakukan Technical Lead.");
    if (a.authorId === user.id) throw forbidden("Penulis tidak bisa mempublikasikan artikelnya sendiri. Minta Technical Lead lain mereview.");
    if (a.status === "PUBLISHED") throw conflict("Artikel sudah terbit.");
    await this.prisma.kbArticle.update({ where: { id }, data: { status: "PUBLISHED", reviewerId: user.id, publishedAt: new Date() } });
    await this.closeApproval(id, user, "APPROVED", "");
    await this.notifications.notify([a.authorId], {
      type: "kb.published",
      title: `Artikel Anda terbit`,
      body: `${a.title} direview ${user.name}.`,
      link: `/mekanik/kb/${id}`,
    });
    await this.audit.log(user, "kb.publish", { type: "kb", id });
    return { ok: true };
  }

  async reject(user: AuthUser, id: string, reason: string) {
    const a = await this.prisma.kbArticle.findUnique({ where: { id } });
    if (!a) throw notFound("Artikel tidak ditemukan.");
    if (user.role !== "TECH_LEAD" && user.role !== "SUPER_ADMIN") throw forbidden();
    if (a.authorId === user.id) throw forbidden("Penulis tidak bisa mereview artikelnya sendiri.");
    await this.prisma.kbArticle.update({ where: { id }, data: { status: "DRAFT" } });
    await this.closeApproval(id, user, "REJECTED", reason);
    await this.notifications.notify([a.authorId], {
      type: "kb.rejected",
      title: `Artikel perlu revisi`,
      body: `${a.title}: ${reason}`,
      link: `/mekanik/kb/${id}`,
    });
    await this.audit.log(user, "kb.reject", { type: "kb", id }, { reason });
    return { ok: true };
  }

  async retire(user: AuthUser, id: string, reason: string) {
    if (user.role !== "TECH_LEAD" && user.role !== "SUPER_ADMIN") throw forbidden();
    await this.prisma.kbArticle.update({ where: { id }, data: { status: "RETIRED" } });
    await this.audit.log(user, "kb.retire", { type: "kb", id }, { reason });
    return { ok: true };
  }

  private async closeApproval(articleId: string, user: AuthUser, status: "APPROVED" | "REJECTED", comment: string) {
    const req = await this.prisma.approvalRequest.findFirst({ where: { type: "KB_PUBLISH", referenceId: articleId, status: "PENDING" } });
    if (!req) return;
    await this.prisma.approvalRequest.update({ where: { id: req.id }, data: { status, decidedAt: new Date() } });
    await this.prisma.approvalAction.create({ data: { requestId: req.id, actorId: user.id, action: status === "APPROVED" ? "APPROVE" : "REJECT", comment } });
    this.realtime.toRooms(["role:TECH_LEAD", "role:SUPER_ADMIN"], "approval.updated", {});
  }
}

@Controller("kb")
export class KbController {
  constructor(private readonly kb: KbService) {}

  @Get("search")
  search(
    @CurrentUser() user: AuthUser,
    @Query("q") q?: string,
    @Query("modelFamily") modelFamily?: string,
    @Query("faultCode") faultCode?: string,
    @Query("status") status?: string,
    @Query("mine") mine?: string,
  ) {
    return this.kb.search(user, { q, modelFamily, faultCode, status, mine: mine === "true" });
  }

  @Get("articles/:id")
  get(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.kb.get(user, id);
  }

  @Roles("SPECIALIST", "TECH_LEAD", "SUPER_ADMIN")
  @Post("articles")
  create(@CurrentUser() user: AuthUser, @Body(zbody(kbArticleSchema)) input: KbArticleInput) {
    return this.kb.create(user, input);
  }

  @Roles("SPECIALIST", "TECH_LEAD", "SUPER_ADMIN")
  @Put("articles/:id")
  update(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(kbArticleSchema)) input: KbArticleInput) {
    return this.kb.update(user, id, input);
  }

  @Roles("SPECIALIST", "TECH_LEAD", "SUPER_ADMIN")
  @Post("articles/:id/actions/submit")
  submit(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.kb.submit(user, id);
  }

  /** Endpoint publish sengaja terbuka untuk semua peran internal supaya penolakan maker-checker terlihat (AC-09: 403). */
  @Post("articles/:id/actions/publish")
  publish(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.kb.publish(user, id);
  }

  @Post("articles/:id/actions/reject")
  reject(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(reasonSchema)) body: { reason: string }) {
    return this.kb.reject(user, id, body.reason);
  }

  @Roles("TECH_LEAD", "SUPER_ADMIN")
  @Post("articles/:id/actions/retire")
  retire(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(reasonSchema)) body: { reason: string }) {
    return this.kb.retire(user, id, body.reason);
  }
}
