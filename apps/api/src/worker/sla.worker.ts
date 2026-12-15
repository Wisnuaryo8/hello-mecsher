import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common";
import { DEFAULT_PARAMS, PRIORITY_LABEL, SLA_TARGET_LABEL } from "@mecsher/domain";
import { AccessService } from "../common/access.service";
import { NotificationsService } from "../common/notifications";
import { PrismaService } from "../common/prisma.service";
import { RealtimeService } from "../common/realtime";
import { SettingsService } from "../common/settings.service";
import { CaseStateService } from "../cases/case-state.service";
import { ChatService } from "../cases/chat";
import { MatchingService } from "../cases/matching.service";

const TICK_MS = 2000;

/**
 * Pekerja latar untuk timer SLA dan pengingat (DRD 17.5, 9.6).
 * Prototype memakai satu loop polling ke PostgreSQL, bukan pg-boss. Setiap langkah
 * memakai update bersyarat sehingga aman dijalankan ulang (idempoten).
 * Penanda "sudah diingatkan" untuk pengingat ringan disimpan di memori; restart
 * server paling buruk mengirim ulang satu pengingat.
 */
@Injectable()
export class SlaWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger("SlaWorker");
  private timer?: NodeJS.Timeout;
  private running = false;
  private sent = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly matching: MatchingService,
    private readonly state: CaseStateService,
    private readonly chat: ChatService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
    private readonly access: AccessService,
  ) {}

  onApplicationBootstrap() {
    if (process.env.DISABLE_WORKER === "true") return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  private once(key: string) {
    if (this.sent.has(key)) return false;
    this.sent.add(key);
    return true;
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.expireOffers();
      await this.escalateP1Offers();
      await this.slaTimers();
      await this.autoCloseRfu();
      await this.accessConfirmations();
      await this.approvalReminders();
      await this.progressReminders();
    } catch (e) {
      this.logger.error(e instanceof Error ? e.stack : String(e));
    } finally {
      this.running = false;
    }
  }

  /** AP-04: penawaran tanpa respons pindah ke kandidat berikutnya atau antrean coordinator. */
  private async expireOffers() {
    const due = await this.prisma.caseAssignment.findMany({ where: { status: "OFFERED", expiresAt: { lt: new Date() } }, select: { id: true } });
    for (const a of due) await this.matching.expireOffer(a.id);
  }

  /** 9.6: penawaran P1 tanpa respons dikirim juga lewat email setelah batas detik tertentu. */
  private async escalateP1Offers() {
    const params = (await this.settings.params()) ?? DEFAULT_PARAMS;
    const threshold = new Date(Date.now() - (await this.settings.scaledMs(params.p1EmailEscalationSeconds / 60)));
    const rows = await this.prisma.caseAssignment.findMany({
      where: { status: "OFFERED", offeredAt: { lt: threshold }, case: { priority: "P1" } },
      include: { case: { include: { unit: true } } },
    });
    for (const a of rows) {
      if (!this.once(`p1mail:${a.id}`)) continue;
      await this.notifications.notify([a.mechanicId], {
        type: "offer.escalation",
        title: `Penawaran P1 belum direspons: ${a.case.caseNo}`,
        body: `${a.case.unit.unitCode} ${a.case.unit.model}. Buka Portal Mekanik sekarang.`,
        link: "/mekanik",
        urgent: true,
        email: true,
      });
    }
  }

  /** Peringatan 50% dan 80%, lalu breach pada 100% (DRD 17.5). */
  private async slaTimers() {
    const now = Date.now();
    const timers = await this.prisma.slaTimer.findMany({
      where: { metAt: null, breachedAt: null, cancelledAt: null, pausedAt: null },
      include: { case: { include: { unit: true, clientSite: true } } },
    });
    for (const t of timers) {
      const total = t.dueAt.getTime() - t.startedAt.getTime() - t.pausedMs;
      const elapsed = now - t.startedAt.getTime() - t.pausedMs;
      const c = t.case;
      if (["CLOSED", "CANCELLED"].includes(c.status)) {
        await this.prisma.slaTimer.update({ where: { id: t.id }, data: { cancelledAt: new Date() } });
        continue;
      }
      const label = `${SLA_TARGET_LABEL[t.target]} ${c.caseNo} (${PRIORITY_LABEL[c.priority]})`;
      const primary = await this.access.primaryAssignment(c.id);
      const internal = [...(await this.access.coordinatorsFor([c.clientSite.primaryServiceSiteId])).map((u) => u.id), ...(primary ? [primary.mechanicId] : [])];

      if (now >= t.dueAt.getTime()) {
        const res = await this.prisma.slaTimer.updateMany({ where: { id: t.id, breachedAt: null }, data: { breachedAt: new Date() } });
        if (!res.count) continue;
        this.realtime.toRooms([`case:${c.id}`, `site:${c.clientSite.primaryServiceSiteId}:ops`, "role:SUPER_ADMIN"], "sla.breached", {
          caseId: c.id,
          target: t.target,
          dueAt: t.dueAt,
        });
        const managers = (await this.access.coordinatorsFor([c.clientSite.primaryServiceSiteId], ["SITE_MANAGER"])).map((u) => u.id);
        await this.notifications.notify([...internal, ...managers], {
          type: "sla.breached",
          title: `SLA terlewat: ${label}`,
          body: `${c.unit.unitCode} ${c.unit.model}, ${c.clientSite.name}.`,
          link: `/admin/kasus/${c.id}`,
          urgent: c.priority === "P1" || c.priority === "P2",
          email: c.priority === "P1",
        });
        const pics = await this.access.clientUsersFor(c.clientId, c.clientSiteId, ["CLIENT_PIC"]);
        await this.notifications.notify(pics, {
          type: "sla.breached",
          title: `Target layanan terlewat: ${c.caseNo}`,
          body: `${SLA_TARGET_LABEL[t.target]}. Kami sedang menindaklanjuti.`,
          link: `/kasus/${c.id}`,
        });
        await this.chat.system(c.id, `SLA terlewat: ${SLA_TARGET_LABEL[t.target]}.`, undefined, true);
        await this.state.broadcast(c.id, "sla");
        continue;
      }
      const ratio = total > 0 ? elapsed / total : 1;
      if (ratio >= 0.8 && !t.warned80At) {
        await this.prisma.slaTimer.update({ where: { id: t.id }, data: { warned80At: new Date(), warned50At: t.warned50At ?? new Date() } });
        this.realtime.toRooms([`case:${c.id}`, `site:${c.clientSite.primaryServiceSiteId}:ops`], "sla.warning", {
          caseId: c.id,
          target: t.target,
          dueAt: t.dueAt,
          level: 80,
        });
        await this.notifications.notify(internal, {
          type: "sla.warning",
          title: `SLA 80%: ${label}`,
          body: `Sisa waktu hampir habis.`,
          link: `/admin/kasus/${c.id}`,
          urgent: c.priority === "P1",
        });
        await this.state.broadcast(c.id, "sla");
      } else if (ratio >= 0.5 && !t.warned50At) {
        await this.prisma.slaTimer.update({ where: { id: t.id }, data: { warned50At: new Date() } });
        this.realtime.toRooms([`case:${c.id}`, `site:${c.clientSite.primaryServiceSiteId}:ops`], "sla.warning", {
          caseId: c.id,
          target: t.target,
          dueAt: t.dueAt,
          level: 50,
        });
        await this.notifications.notify(internal, {
          type: "sla.warning",
          title: `SLA 50%: ${label}`,
          body: `Separuh waktu target sudah berjalan.`,
          link: `/admin/kasus/${c.id}`,
        });
      }
    }
  }

  /** CL-02: tanpa konfirmasi RFU dalam 48 jam, kasus ditutup otomatis. */
  private async autoCloseRfu() {
    const params = (await this.settings.params()) ?? DEFAULT_PARAMS;
    const cutoff = new Date(Date.now() - (await this.settings.scaledMs(params.rfuAutoCloseHours * 60)));
    const rows = await this.prisma.case.findMany({ where: { status: "AWAITING_CONFIRMATION", resolvedAt: { lt: cutoff } } });
    for (const c of rows) {
      const now = new Date();
      await this.state.transition(c.id, "CLOSED", null, `Ditutup otomatis: tidak ada konfirmasi RFU dalam ${params.rfuAutoCloseHours} jam`, {
        closedAt: now,
        rfuAt: now,
      });
      await this.prisma.dispatch.updateMany({
        where: { caseId: c.id, status: "TEST_RUN", testRunPassed: true },
        data: { status: "COMPLETED", completedAt: now },
      });
      await this.prisma.serviceReport.upsert({ where: { caseId: c.id }, create: { caseId: c.id }, update: {} });
      await this.chat.system(c.id, `Kasus ditutup otomatis karena tidak ada konfirmasi RFU dalam ${params.rfuAutoCloseHours} jam.`);
    }
  }

  /** AC-06: PIC tidak merespons konfirmasi akses dalam SLA, Coordinator diberi peringatan. */
  private async accessConfirmations() {
    const rows = await this.prisma.dispatch.findMany({
      where: { status: "PENDING_APPROVAL", accessConfirmedAt: null, accessDueAt: { lt: new Date() } },
      include: { case: { include: { clientSite: true } } },
    });
    for (const d of rows) {
      if (!this.once(`access:${d.id}`)) continue;
      const coords = await this.access.coordinatorsFor([d.case.clientSite.primaryServiceSiteId]);
      await this.notifications.notify(coords, {
        type: "access.overdue",
        title: `PIC belum mengonfirmasi akses site: ${d.case.caseNo}`,
        body: "Hubungi PIC lalu catat konfirmasi manual di halaman kasus.",
        link: `/admin/kasus/${d.caseId}`,
        urgent: d.case.priority === "P1",
        email: true,
      });
      await this.chat.system(d.caseId, "Batas waktu konfirmasi akses site terlewat. Coordinator akan menghubungi PIC.", undefined, true);
    }
  }

  /** 9.6: reminder ke approver pada 50% SLA; pada 100% eskalasi ke level berikutnya dan pengaju diberi tahu. */
  private async approvalReminders() {
    const now = Date.now();
    const rows = await this.prisma.approvalRequest.findMany({ where: { status: "PENDING" } });
    for (const r of rows) {
      const total = r.dueAt.getTime() - r.createdAt.getTime();
      const elapsed = now - r.createdAt.getTime();
      const approvers =
        r.approverRole === "TECH_LEAD"
          ? await this.prisma.user.findMany({ where: { role: "TECH_LEAD", status: "ACTIVE", id: { not: r.requestedById } } })
          : await this.access.coordinatorsFor([r.serviceSiteId], [r.approverRole as "COORDINATOR" | "SITE_MANAGER"]);
      if (elapsed >= total && this.once(`appr100:${r.id}`)) {
        const next =
          r.approverRole === "COORDINATOR"
            ? await this.access.coordinatorsFor([r.serviceSiteId], ["SITE_MANAGER"])
            : r.approverRole === "SITE_MANAGER"
              ? await this.access.superAdmins()
              : [];
        await this.notifications.notify([...next.map((u) => u.id), ...approvers.map((u) => u.id)], {
          type: "approval.escalated",
          title: `Eskalasi approval: ${r.title}`,
          body: "Batas waktu approval terlewat.",
          link: "/admin/approval",
          urgent: true,
          email: true,
        });
        await this.notifications.notify([r.requestedById], {
          type: "approval.escalated",
          title: `Approval Anda dieskalasi: ${r.title}`,
          body: "Approver belum merespons dalam batas waktu.",
          link: r.caseId ? `/kasus/${r.caseId}` : "/admin/approval",
        });
      } else if (elapsed >= total / 2 && elapsed < total && this.once(`appr50:${r.id}`)) {
        await this.notifications.notify(approvers, {
          type: "approval.reminder",
          title: `Pengingat approval: ${r.title}`,
          body: "Separuh batas waktu sudah berjalan.",
          link: "/admin/approval",
        });
      }
    }
  }

  /** 7.3: pengingat standby dispatch P1 (menit ke-30) dan prompt "tidak ada progres" (E5). */
  private async progressReminders() {
    const params = (await this.settings.params()) ?? DEFAULT_PARAMS;
    const rows = await this.prisma.case.findMany({
      where: { status: { in: ["REMOTE_ACTIVE", "WAITING_CLIENT"] }, priority: { in: ["P1", "P2"] }, dispatches: { none: { status: { not: "CANCELLED" } } } },
      include: { clientSite: true, unit: true },
    });
    const now = Date.now();
    for (const c of rows) {
      const age = now - c.createdAt.getTime();
      if (c.priority === "P1" && age >= (await this.settings.scaledMs(params.standbyReminderMinutes)) && this.once(`standby:${c.id}`)) {
        const coords = await this.access.coordinatorsFor([c.clientSite.primaryServiceSiteId]);
        await this.notifications.notify(coords, {
          type: "standby",
          title: `Pengingat standby dispatch P1: ${c.caseNo}`,
          body: `Belum ada progres setelah ${params.standbyReminderMinutes} menit. Siapkan dispatch secara paralel bila perlu.`,
          link: `/admin/kasus/${c.id}`,
          urgent: true,
        });
      }
      const limit = params.noProgressMinutes[c.priority];
      if (limit && age >= (await this.settings.scaledMs(limit)) && this.once(`noprogress:${c.id}`)) {
        const primary = await this.access.primaryAssignment(c.id);
        if (primary) {
          await this.notifications.notify([primary.mechanicId], {
            type: "no-progress",
            title: `Belum ada progres remote: ${c.caseNo}`,
            body: `Sudah ${limit} menit. Pertimbangkan rekomendasi on-site (kriteria E5).`,
            link: `/mekanik/kasus/${c.id}`,
            urgent: true,
          });
        }
      }
    }
  }
}
