import { Injectable } from "@nestjs/common";
import { RISK_LABEL, type GuidedStepInput } from "@mecsher/domain";
import { AccessService } from "../common/access.service";
import type { AuthUser } from "../common/auth";
import { AuditService } from "../common/audit.service";
import { NotificationsService } from "../common/notifications";
import { PrismaService } from "../common/prisma.service";
import { badRequest, conflict, forbidden, notFound } from "../common/problem";
import { RealtimeService } from "../common/realtime";
import { SettingsService } from "../common/settings.service";
import { CaseStateService } from "./case-state.service";
import { ChatService } from "./chat";

/** Langkah terpandu dan gerbang keselamatan (DRD 8.5, SF-01 sampai SF-03). */
@Injectable()
export class StepsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly settings: SettingsService,
    private readonly chat: ChatService,
    private readonly state: CaseStateService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
    private readonly audit: AuditService,
  ) {}

  async create(user: AuthUser, caseId: string, input: GuidedStepInput) {
    const c = await this.access.caseOr404(user, caseId);
    if (!(await this.access.isPrimary(user, caseId))) throw forbidden("Hanya spesialis utama yang mengirim langkah terpandu.");
    if (!["REMOTE_ACTIVE", "WAITING_CLIENT"].includes(c.status)) throw conflict("Langkah terpandu hanya untuk kasus remote aktif.");
    if (c.stopWorkActive) throw conflict("Stop work aktif. Cabut stop work sebelum mengirim langkah baru.");

    if (input.mustOnsiteItemId) {
      // Spesialis menandai langkah ini termasuk daftar wajib on-site: kunci langkah fisik (FR-M-12).
      const list = await this.settings.mustOnsite();
      if (!list.some((x) => x.id === input.mustOnsiteItemId)) throw badRequest("Item wajib on-site tidak dikenal.");
      await this.prisma.case.update({ where: { id: caseId }, data: { mustOnsite: true, mustOnsiteItemId: input.mustOnsiteItemId } });
      const item = list.find((x) => x.id === input.mustOnsiteItemId)!;
      await this.chat.system(caseId, `Pekerjaan termasuk daftar wajib on-site: ${item.label}. Langkah kerja fisik dikunci.`);
      await this.audit.log(user, "case.must_onsite", { type: "case", id: caseId }, { caseId, after: item });
      await this.state.broadcast(caseId);
      return { mustOnsite: true as const, item };
    }

    if (input.riskLevel === "PHYSICAL") {
      if (c.mustOnsite) throw conflict("Pekerjaan ditandai wajib on-site. Langkah kerja fisik tidak bisa dipandu remote.");
      const checklist = await this.prisma.safetyChecklist.findFirst({ where: { caseId }, orderBy: { confirmedAt: "desc" } });
      if (!checklist) {
        throw conflict("Checklist keselamatan belum diselesaikan klien. Minta mekanik klien mengisinya terlebih dahulu.");
      }
    }

    const last = await this.prisma.guidedStep.findFirst({ where: { caseId }, orderBy: { seq: "desc" } });
    const step = await this.prisma.guidedStep.create({
      data: {
        caseId,
        seq: (last?.seq ?? 0) + 1,
        instruction: input.instruction,
        referenceValue: input.referenceValue,
        riskLevel: input.riskLevel,
        createdById: user.id,
      },
    });
    await this.chat.system(caseId, `Langkah ${step.seq}: ${input.instruction}`, {
      kind: "GUIDED_STEP",
      stepId: step.id,
      seq: step.seq,
      riskLevel: input.riskLevel,
      riskLabel: RISK_LABEL[input.riskLevel],
      instruction: input.instruction,
      referenceValue: input.referenceValue ?? null,
    });
    const mechanics = await this.access.clientUsersFor(c.clientId, c.clientSiteId, ["CLIENT_MECHANIC"]);
    await this.notifications.notify(mechanics, {
      type: "step",
      title: `Langkah terpandu baru (${c.caseNo})`,
      body: input.instruction,
      link: `/kasus/${caseId}`,
    });
    this.realtime.toRooms([`case:${caseId}`], "guided_step.updated", { caseId, stepId: step.id });
    await this.state.broadcast(caseId, "step");
    return step;
  }

  /** Hasil langkah diisi Mekanik Klien/Mitra terdaftar (SF-03). */
  async result(user: AuthUser, stepId: string, result: string) {
    const step = await this.prisma.guidedStep.findUnique({ where: { id: stepId } });
    if (!step) throw notFound("Langkah tidak ditemukan.");
    const c = await this.access.caseOr404(user, step.caseId);
    if (user.role !== "CLIENT_MECHANIC") throw forbidden("Hasil langkah diisi oleh mekanik klien atau mitra yang terdaftar.");
    if (step.status === "DONE") throw conflict("Hasil langkah ini sudah dikirim.");
    if (c.stopWorkActive && step.riskLevel === "PHYSICAL") throw conflict("Stop work aktif.");
    const updated = await this.prisma.guidedStep.update({
      where: { id: stepId },
      data: { status: "DONE", clientResult: result, completedById: user.id, completedAt: new Date() },
    });
    await this.chat.post(step.caseId, user, { type: "TEXT", body: `Hasil langkah ${step.seq}: ${result}` });
    const primary = await this.access.primaryAssignment(step.caseId);
    if (primary)
      await this.notifications.notify([primary.mechanicId], {
        type: "step.result",
        title: `Hasil langkah ${step.seq} (${c.caseNo})`,
        body: result,
        link: `/mekanik/kasus/${step.caseId}`,
      });
    this.realtime.toRooms([`case:${step.caseId}`], "guided_step.updated", { caseId: step.caseId, stepId });
    await this.state.broadcast(step.caseId, "step");
    return updated;
  }

  async confirmChecklist(user: AuthUser, caseId: string, items: { id: string; checked: boolean }[]) {
    const c = await this.access.caseOr404(user, caseId);
    if (user.role !== "CLIENT_MECHANIC") throw forbidden("Checklist keselamatan diisi mekanik klien di lokasi unit.");
    const template = await this.settings.checklist();
    const missing = template.items.filter((t) => !items.find((i) => i.id === t.id && i.checked));
    if (missing.length) throw badRequest(`Masih ada ${missing.length} poin yang belum dicentang: ${missing.map((m) => m.label).join(", ")}.`);
    const row = await this.prisma.safetyChecklist.create({
      data: { caseId, templateVersion: template.version, items: template.items.map((t) => ({ ...t, checked: true })), confirmedById: user.id },
    });
    await this.chat.system(caseId, `${user.name} menyelesaikan checklist keselamatan.`, {
      kind: "SAFETY_CHECKLIST",
      confirmedBy: user.name,
      items: template.items.map((t) => t.label),
    });
    await this.audit.log(user, "safety.checklist", { type: "case", id: caseId }, { caseId });
    const primary = await this.access.primaryAssignment(caseId);
    if (primary)
      await this.notifications.notify([primary.mechanicId], {
        type: "safety",
        title: `Checklist keselamatan selesai (${c.caseNo})`,
        body: "Langkah kerja fisik bisa dikirim.",
        link: `/mekanik/kasus/${caseId}`,
      });
    await this.state.broadcast(caseId, "safety");
    return row;
  }
}
