import { Body, Controller, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import {
  additionalWorkSchema,
  approvalDecisionSchema,
  checkInSchema,
  confirmAccessSchema,
  manualAccessSchema,
  proposeOnsiteSchema,
  reasonSchema,
  rfuSchema,
  scheduleDispatchSchema,
  signReportSchema,
  startWorkSchema,
  testRunSchema,
  type AdditionalWorkInput,
  type ConfirmAccessInput,
  type ProposeOnsiteInput,
  type ScheduleDispatchInput,
} from "@mecsher/domain";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { CurrentUser, Roles, type AuthUser } from "../common/auth";
import { PrismaService } from "../common/prisma.service";
import { badRequest, forbidden, notFound } from "../common/problem";
import { zbody } from "../common/zod.pipe";
import { KbService } from "../kb/kb.service";
import { DispatchService } from "./dispatch.service";

const photoSchema = z.object({ attachmentId: z.string().min(1), kind: z.enum(["BEFORE", "AFTER", "PART", "OTHER"]) });
const signSchema = signReportSchema.merge(rfuSchema);

@Controller()
export class DispatchController {
  constructor(private readonly dispatch: DispatchService) {}

  @Post("cases/:id/dispatches")
  propose(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(proposeOnsiteSchema)) input: ProposeOnsiteInput) {
    return this.dispatch.propose(user, id, input);
  }

  @Get("dispatches")
  list(@CurrentUser() user: AuthUser, @Query("open") open?: string) {
    return this.dispatch.list(user, open !== "false");
  }

  @Get("dispatches/:id")
  field(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.dispatch.field(user, id);
  }

  @Roles("COORDINATOR", "SITE_MANAGER", "SUPER_ADMIN")
  @HttpCode(200)
  @Post("dispatches/:id/actions/schedule")
  schedule(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(scheduleDispatchSchema)) input: ScheduleDispatchInput) {
    return this.dispatch.schedule(user, id, input);
  }

  @Roles("CLIENT_PIC")
  @HttpCode(200)
  @Post("dispatches/:id/actions/confirm-access")
  confirmAccess(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(confirmAccessSchema)) input: ConfirmAccessInput) {
    return this.dispatch.confirmAccess(user, id, input);
  }

  @Roles("COORDINATOR", "SUPER_ADMIN")
  @HttpCode(200)
  @Post("dispatches/:id/actions/manual-access")
  manualAccess(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(manualAccessSchema)) body: { notes: string }) {
    return this.dispatch.manualAccess(user, id, body.notes);
  }

  @HttpCode(200)
  @Post("dispatches/:id/actions/prepare")
  prepare(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.dispatch.prepare(user, id);
  }

  @HttpCode(200)
  @Post("dispatches/:id/actions/depart")
  depart(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.dispatch.depart(user, id);
  }

  @HttpCode(200)
  @Post("dispatches/:id/actions/check-in")
  checkIn(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(checkInSchema)) body: { lat?: number; lng?: number }) {
    return this.dispatch.checkIn(user, id, body);
  }

  @HttpCode(200)
  @Post("dispatches/:id/actions/start-work")
  startWork(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(startWorkSchema)) _body: unknown) {
    return this.dispatch.startWork(user, id);
  }

  @HttpCode(200)
  @Post("dispatches/:id/actions/resume-work")
  resumeWork(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.dispatch.resumeWork(user, id);
  }

  @HttpCode(200)
  @Post("dispatches/:id/actions/test-run")
  testRun(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(testRunSchema)) body: { passed: boolean; notes: string }) {
    return this.dispatch.testRun(user, id, body.passed, body.notes);
  }

  @Post("dispatches/:id/photos")
  photo(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(photoSchema)) body: z.infer<typeof photoSchema>) {
    return this.dispatch.addPhoto(user, id, body.attachmentId, body.kind);
  }

  @Post("dispatches/:id/additional-work")
  additional(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(additionalWorkSchema)) input: AdditionalWorkInput) {
    return this.dispatch.additionalWork(user, id, input);
  }

  @HttpCode(200)
  @Post("dispatches/:id/actions/cancel")
  cancel(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(reasonSchema)) body: { reason: string }) {
    return this.dispatch.cancel(user, id, body.reason);
  }

  @Roles("CLIENT_MECHANIC", "CLIENT_PIC")
  @HttpCode(200)
  @Post("cases/:id/actions/sign-report")
  sign(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(signSchema)) body: z.infer<typeof signSchema>) {
    return this.dispatch.signReport(user, id, body);
  }
}

/** Approval Inbox (FR-A-07). Tugas penjadwalan dispatch (AP-05) ikut ditampilkan untuk Coordinator. */
@Controller("approvals")
export class ApprovalsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly dispatch: DispatchService,
    private readonly kb: KbService,
  ) {}

  private scope(user: AuthUser): Prisma.ApprovalRequestWhereInput | null {
    switch (user.role) {
      case "SUPER_ADMIN":
        return {};
      case "SITE_MANAGER":
        return { serviceSiteId: user.serviceSiteId ?? "-", type: { in: ["DISPATCH_SITE_MANAGER", "ADDITIONAL_WORK"] } };
      case "COORDINATOR":
        return { serviceSiteId: user.serviceSiteId ?? "-", type: "ADDITIONAL_WORK" };
      case "TECH_LEAD":
        return { type: "KB_PUBLISH" };
      default:
        return null;
    }
  }

  @Roles("COORDINATOR", "SITE_MANAGER", "TECH_LEAD", "SUPER_ADMIN")
  @Get()
  async list(@CurrentUser() user: AuthUser) {
    const scope = this.scope(user)!;
    const rows = await this.prisma.approvalRequest.findMany({
      where: scope,
      include: { actions: { orderBy: { createdAt: "asc" } } },
      orderBy: [{ status: "asc" }, { dueAt: "asc" }],
      take: 200,
    });
    const userIds = [...new Set(rows.flatMap((r) => [r.requestedById, ...r.actions.map((a) => a.actorId)]))];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    const items = rows.map((r) => ({
      id: r.id,
      type: r.type,
      title: r.title,
      status: r.status,
      caseId: r.caseId,
      referenceId: r.referenceId,
      dueAt: r.dueAt,
      createdAt: r.createdAt,
      decidedAt: r.decidedAt,
      snapshot: r.snapshot,
      requestedBy: names.get(r.requestedById) ?? "-",
      ownRequest: r.requestedById === user.id,
      actions: r.actions.map((a) => ({ action: a.action, comment: a.comment, at: a.createdAt, actor: names.get(a.actorId) ?? "-" })),
    }));

    let tasks: unknown[] = [];
    if (user.role === "COORDINATOR" || user.role === "SITE_MANAGER" || user.role === "SUPER_ADMIN") {
      const site = user.role === "SUPER_ADMIN" ? undefined : (user.serviceSiteId ?? "-");
      const proposed = await this.prisma.dispatch.findMany({
        where: { status: { in: ["PROPOSED", "PENDING_APPROVAL"] }, ...(site ? { case: { clientSite: { primaryServiceSiteId: site } } } : {}) },
        include: { case: { include: { unit: true, clientSite: true } } },
        orderBy: { createdAt: "asc" },
      });
      tasks = proposed.map((d) => ({
        dispatchId: d.id,
        caseId: d.caseId,
        caseNo: d.case.caseNo,
        priority: d.case.priority,
        unit: `${d.case.unit.unitCode} ${d.case.unit.model}`,
        site: d.case.clientSite.name,
        status: d.status,
        kind: d.status === "PROPOSED" ? "SCHEDULE" : d.accessConfirmedAt ? "WAIT_INTERNAL" : "WAIT_ACCESS",
        accessDueAt: d.accessDueAt,
        createdAt: d.createdAt,
      }));
    }
    return {
      items,
      tasks,
      pending: items.filter((i) => i.status === "PENDING" && !i.ownRequest).length + (tasks as { kind: string }[]).filter((t) => t.kind === "SCHEDULE").length,
    };
  }

  private async decide(user: AuthUser, id: string, approve: boolean, comment: string) {
    const scope = this.scope(user);
    if (!scope) throw forbidden();
    const req = await this.prisma.approvalRequest.findFirst({ where: { AND: [{ id }, scope] } });
    if (!req) throw notFound("Permintaan approval tidak ditemukan.");
    if (req.requestedById === user.id) throw forbidden("Pengaju tidak bisa menyetujui permintaannya sendiri.");
    if (!approve && !comment.trim()) throw badRequest("Alasan wajib diisi untuk menolak.");
    switch (req.type) {
      case "DISPATCH_SITE_MANAGER":
        return this.dispatch.decideSiteManager(user, id, approve, comment);
      case "ADDITIONAL_WORK":
        return this.dispatch.decideAdditional(user, id, approve, comment);
      case "KB_PUBLISH":
        return approve ? this.kb.publish(user, req.referenceId) : this.kb.reject(user, req.referenceId, comment);
    }
  }

  @HttpCode(200)
  @Post(":id/approve")
  approve(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(approvalDecisionSchema)) body: { comment: string }) {
    return this.decide(user, id, true, body.comment);
  }

  @HttpCode(200)
  @Post(":id/reject")
  reject(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(approvalDecisionSchema)) body: { comment: string }) {
    return this.decide(user, id, false, body.comment);
  }
}
