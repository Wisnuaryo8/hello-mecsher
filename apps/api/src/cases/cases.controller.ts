import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query } from "@nestjs/common";
import {
  assignSchema,
  changePrioritySchema,
  createCaseSchema,
  guidedStepResultSchema,
  guidedStepSchema,
  inviteSchema,
  reasonSchema,
  resolveSchema,
  rfuSchema,
  safetyChecklistSchema,
  type ChangePriorityInput,
  type CreateCaseInput,
  type GuidedStepInput,
  type ResolveInput,
} from "@mecsher/domain";
import { z } from "zod";
import { AccessService } from "../common/access.service";
import { CurrentUser, Roles, type AuthUser } from "../common/auth";
import { forbidden } from "../common/problem";
import { zbody } from "../common/zod.pipe";
import { CasesService } from "./cases.service";
import { MatchingService } from "./matching.service";
import { StepsService } from "./steps.service";

const mustOnsiteSchema = z.object({ itemId: z.string().min(1, "Pilih pekerjaan.") });

@Controller()
export class CasesController {
  constructor(
    private readonly cases: CasesService,
    private readonly matching: MatchingService,
    private readonly steps: StepsService,
    private readonly access: AccessService,
  ) {}

  /* -------------------- klien -------------------- */

  @Roles("CLIENT_MECHANIC", "CLIENT_PIC", "COORDINATOR", "SUPER_ADMIN")
  @Post("cases")
  create(@CurrentUser() user: AuthUser, @Body(zbody(createCaseSchema)) input: CreateCaseInput, @Headers("idempotency-key") key?: string) {
    return this.cases.create(user, input, key);
  }

  @Get("cases")
  list(
    @CurrentUser() user: AuthUser,
    @Query("open") open?: string,
    @Query("priority") priority?: string,
    @Query("status") status?: string,
    @Query("search") search?: string,
    @Query("unitId") unitId?: string,
  ) {
    return this.cases.list(user, { open: open === "true" ? true : open === "false" ? false : undefined, priority, status, search, unitId });
  }

  @Get("cases/:id")
  detail(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.cases.detail(user, id);
  }

  @Get("cases/:id/service-report")
  report(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.cases.serviceReport(user, id);
  }

  @HttpCode(200)
  @Post("cases/:id/actions/cancel")
  cancel(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(reasonSchema)) body: { reason: string }) {
    return this.cases.cancel(user, id, body.reason);
  }

  @HttpCode(200)
  @Post("cases/:id/actions/confirm-rfu")
  confirmRfu(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(rfuSchema)) body: { rating: number; comment: string }) {
    return this.cases.confirmRfu(user, id, body.rating, body.comment);
  }

  @HttpCode(200)
  @Post("cases/:id/actions/not-fixed")
  notFixed(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(reasonSchema)) body: { reason: string }) {
    return this.cases.notFixed(user, id, body.reason);
  }

  @HttpCode(200)
  @Post("cases/:id/actions/reopen")
  reopen(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(reasonSchema)) body: { reason: string }) {
    return this.cases.reopen(user, id, body.reason);
  }

  /* -------------------- spesialis -------------------- */

  @Roles("SPECIALIST", "TECH_LEAD")
  @Get("specialist/offers")
  offers(@CurrentUser() user: AuthUser) {
    return this.cases.offers(user);
  }

  @Roles("SPECIALIST", "TECH_LEAD")
  @HttpCode(200)
  @Post("cases/:id/actions/accept")
  accept(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.matching.accept(user, id);
  }

  @Roles("SPECIALIST", "TECH_LEAD")
  @HttpCode(200)
  @Post("cases/:id/actions/decline")
  decline(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(reasonSchema)) body: { reason: string }) {
    return this.matching.decline(user, id, body.reason);
  }

  @HttpCode(200)
  @Post("cases/:id/actions/request-client")
  requestClient(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(reasonSchema)) body: { reason: string }) {
    return this.cases.requestClient(user, id, body.reason);
  }

  @HttpCode(200)
  @Post("cases/:id/actions/resume-remote")
  resumeRemote(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.cases.resumeRemote(user, id);
  }

  @HttpCode(200)
  @Post("cases/:id/actions/resolve")
  resolve(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(resolveSchema)) input: ResolveInput) {
    return this.cases.resolve(user, id, input);
  }

  @HttpCode(200)
  @Post("cases/:id/actions/must-onsite")
  mustOnsite(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(mustOnsiteSchema)) body: { itemId: string }) {
    return this.cases.markMustOnsite(user, id, body.itemId);
  }

  @HttpCode(200)
  @Post("cases/:id/invites")
  async invite(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(inviteSchema)) body: { mechanicId: string }) {
    await this.access.caseOr404(user, id);
    const canManage = user.role === "COORDINATOR" || user.role === "SITE_MANAGER" || user.role === "SUPER_ADMIN";
    if (!canManage && !(await this.access.isPrimary(user, id))) throw forbidden("Hanya spesialis utama atau coordinator yang bisa mengundang.");
    return this.matching.invite(user, id, body.mechanicId);
  }

  @Roles("SPECIALIST", "TECH_LEAD", "COORDINATOR", "SITE_MANAGER", "SUPER_ADMIN")
  @Get("cases/:id/candidates")
  async candidates(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    await this.access.caseOr404(user, id);
    return this.matching.candidates(id);
  }

  /* -------------------- triase -------------------- */

  @Roles("COORDINATOR", "SITE_MANAGER", "SUPER_ADMIN")
  @HttpCode(200)
  @Post("admin/cases/:id/actions/change-priority")
  async changePriority(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(changePrioritySchema)) body: ChangePriorityInput) {
    return this.cases.changePriority(user, id, body.priority, body.reason);
  }

  @Roles("COORDINATOR", "SITE_MANAGER", "SUPER_ADMIN")
  @HttpCode(200)
  @Post("admin/cases/:id/actions/assign")
  async assign(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(assignSchema)) body: { mechanicId: string }) {
    await this.access.caseOr404(user, id);
    return this.matching.assign(user, id, body.mechanicId);
  }

  /* -------------------- keselamatan & langkah terpandu -------------------- */

  @HttpCode(200)
  @Post("cases/:id/safety-checklists")
  checklist(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(safetyChecklistSchema)) body: { items: { id: string; checked: boolean }[] }) {
    return this.steps.confirmChecklist(user, id, body.items);
  }

  @Post("cases/:id/guided-steps")
  createStep(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(guidedStepSchema)) input: GuidedStepInput) {
    return this.steps.create(user, id, input);
  }

  @HttpCode(200)
  @Post("guided-steps/:id/result")
  stepResult(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(guidedStepResultSchema)) body: { result: string }) {
    return this.steps.result(user, id, body.result);
  }

  @HttpCode(200)
  @Post("cases/:id/actions/stop-work")
  stopWork(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(reasonSchema)) body: { reason: string }) {
    return this.cases.stopWork(user, id, body.reason);
  }

  @HttpCode(200)
  @Post("cases/:id/actions/resume-work")
  resumeWork(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(reasonSchema)) body: { reason: string }) {
    return this.cases.resumeWork(user, id, body.reason);
  }
}
