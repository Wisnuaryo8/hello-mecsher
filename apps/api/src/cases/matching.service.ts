import { Injectable } from "@nestjs/common";
import { CERT_LEVEL_LABEL_DEFAULT, OPEN_CASE_STATUSES, PRIORITY_LABEL, SYSTEM_LABEL } from "@mecsher/domain";
import { AccessService } from "../common/access.service";
import type { AuthUser } from "../common/auth";
import { AuditService } from "../common/audit.service";
import { NotificationsService } from "../common/notifications";
import { PrismaService } from "../common/prisma.service";
import { conflict, notFound } from "../common/problem";
import { RealtimeService } from "../common/realtime";
import { SettingsService } from "../common/settings.service";
import { CaseStateService, SlaService } from "./case-state.service";
import { ChatService } from "./chat";

export type Candidate = {
  mechanicId: string;
  name: string;
  level: number;
  homeSite: string;
  availability: string;
  activeCases: number;
  score: number;
  reasons: string[];
  eligible: boolean;
  ineligibleReason?: string;
};

/** Matching spesialis (DRD 8.3): syarat kompetensi aktif, ketersediaan, beban, lalu skor. */
@Injectable()
export class MatchingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly sla: SlaService,
    private readonly state: CaseStateService,
    private readonly chat: ChatService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  private async caseContext(caseId: string) {
    return this.prisma.case.findUniqueOrThrow({
      where: { id: caseId },
      include: { unit: true, clientSite: true, assignments: true },
    });
  }

  async activeCaseCount(mechanicId: string) {
    return this.prisma.caseAssignment.count({
      where: { mechanicId, role: "PRIMARY", status: "ACCEPTED", endedAt: null, case: { status: { in: [...OPEN_CASE_STATUSES] } } },
    });
  }

  /** Semua mekanik beserta kelayakan untuk kasus ini. Dipakai matching otomatis dan assign manual. */
  async candidates(caseId: string): Promise<Candidate[]> {
    const c = await this.caseContext(caseId);
    const matching = await this.settings.matching();
    const minLevel = matching.minLevel[c.priority];
    const now = new Date();
    const mechanics = await this.prisma.mechanicProfile.findMany({
      include: { user: true, homeServiceSite: true, competencies: true },
    });
    const handledUnit = await this.prisma.caseAssignment.findMany({
      where: { status: "ACCEPTED", case: { unitId: c.unitId } },
      select: { mechanicId: true },
    });
    const handled = new Set(handledUnit.map((h) => h.mechanicId));
    const tried = new Set(
      c.assignments.filter((a) => a.role === "PRIMARY" && ["DECLINED", "EXPIRED", "CANCELLED"].includes(a.status)).map((a) => a.mechanicId),
    );

    const result: Candidate[] = [];
    for (const m of mechanics) {
      if (m.user.status !== "ACTIVE") continue;
      const comp = m.competencies.find((k) => k.modelFamily === c.unit.modelFamily && k.system === c.symptomCategory);
      const active = await this.activeCaseCount(m.userId);
      const reasons: string[] = [];
      let eligible = true;
      let ineligibleReason: string | undefined;
      if (!comp) {
        eligible = false;
        ineligibleReason = `Tidak punya kompetensi ${c.unit.modelFamily} ${SYSTEM_LABEL[c.symptomCategory]}`;
      } else if (comp.validUntil < now) {
        eligible = false;
        ineligibleReason = "Sertifikat kompetensi kedaluwarsa";
      } else if (comp.level < minLevel) {
        eligible = false;
        ineligibleReason = `Level L${comp.level} di bawah minimum L${minLevel} untuk ${c.priority}`;
      } else if (m.availability !== "AVAILABLE" && m.availability !== "ON_CALL") {
        eligible = false;
        ineligibleReason = `Status ${m.availability === "BUSY" ? "sibuk" : "offline"}`;
      } else if (active >= matching.maxActiveChats) {
        eligible = false;
        ineligibleReason = `Sudah menangani ${active} kasus aktif (batas ${matching.maxActiveChats})`;
      } else if (tried.has(m.userId)) {
        eligible = false;
        ineligibleReason = "Sudah ditawari dan menolak atau tidak merespons";
      }

      let score = 0;
      if (m.homeServiceSiteId === c.clientSite.primaryServiceSiteId) {
        score += 100;
        reasons.push("Service site utama site klien");
      } else if (m.homeServiceSiteId === c.clientSite.backupServiceSiteId) {
        score += 60;
        reasons.push("Service site cadangan site klien");
      } else {
        reasons.push("Pool nasional");
      }
      if (handled.has(m.userId)) {
        score += 30;
        reasons.push("Pernah menangani unit ini");
      }
      score -= active * 10;
      if (active) reasons.push(`${active} kasus aktif`);

      result.push({
        mechanicId: m.userId,
        name: m.user.name,
        level: m.level,
        homeSite: m.homeServiceSite.name,
        availability: m.availability,
        activeCases: active,
        score,
        reasons,
        eligible,
        ineligibleReason,
      });
    }
    return result.sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.score - a.score);
  }

  /** Memulai atau melanjutkan penawaran. P1 paralel ke 2 kandidat; P2 sampai P4 berurutan, maks. 3. */
  async offerNext(caseId: string) {
    const c = await this.caseContext(caseId);
    if (!["AWAITING_SPECIALIST", "REOPENED", "NEW"].includes(c.status)) return;
    if (c.status === "NEW" || c.status === "REOPENED") await this.state.transition(caseId, "AWAITING_SPECIALIST", null, "Mencarikan spesialis");

    const pending = c.assignments.filter((a) => a.role === "PRIMARY" && a.status === "OFFERED");
    if (pending.length) return;

    const matching = await this.settings.matching();
    const rounds = new Set(c.assignments.filter((a) => a.role === "PRIMARY").map((a) => a.round)).size;
    const eligible = (await this.candidates(caseId)).filter((x) => x.eligible);
    const parallel = c.priority === "P1";
    const offeredSoFar = c.assignments.filter((a) => a.role === "PRIMARY").length;

    if (!eligible.length || (parallel && rounds >= 1) || (!parallel && offeredSoFar >= matching.maxSequentialCandidates)) {
      const reason = !eligible.length ? "Tidak ada spesialis yang memenuhi syarat kompetensi dan ketersediaan" : "Semua kandidat menolak atau tidak merespons";
      return this.toCoordinatorQueue(caseId, reason);
    }

    const picks = parallel ? eligible.slice(0, matching.parallelOffersP1) : eligible.slice(0, 1);
    const acceptMinutes = (await this.settings.slaTable()).accept[c.priority];
    const expiresAt = new Date(Date.now() + (await this.settings.scaledMs(acceptMinutes)));
    for (const p of picks) {
      await this.prisma.caseAssignment.create({
        data: { caseId, mechanicId: p.mechanicId, role: "PRIMARY", status: "OFFERED", round: rounds + 1, expiresAt },
      });
      const payload = {
        caseId,
        caseNo: c.caseNo,
        priority: c.priority,
        expiresAt,
        unit: `${c.unit.unitCode} ${c.unit.model}`,
        symptom: SYSTEM_LABEL[c.symptomCategory],
        site: c.clientSite.name,
      };
      this.realtime.toUsers([p.mechanicId], "case.offered", payload);
      await this.notifications.notify([p.mechanicId], {
        type: "offer",
        title: `Penawaran kasus ${PRIORITY_LABEL[c.priority]}: ${c.unit.unitCode} ${c.unit.model}`,
        body: `${SYSTEM_LABEL[c.symptomCategory]}, ${c.clientSite.name}. Terima sebelum penawaran berakhir.`,
        link: `/mekanik`,
        urgent: c.priority === "P1" || c.priority === "P2",
      });
    }
    await this.state.broadcast(caseId);
  }

  async toCoordinatorQueue(caseId: string, reason: string) {
    const c = await this.prisma.case.findUniqueOrThrow({ where: { id: caseId }, include: { clientSite: true, unit: true } });
    if (c.status === "COORDINATOR_QUEUE") return;
    await this.state.transition(caseId, "COORDINATOR_QUEUE", null, reason);
    const coords = await this.access.coordinatorsFor([c.clientSite.primaryServiceSiteId, c.clientSite.backupServiceSiteId]);
    await this.notifications.notify(coords, {
      type: "queue",
      title: `Kasus ${c.caseNo} masuk antrean coordinator`,
      body: `${reason}. Unit ${c.unit.unitCode} ${c.unit.model}, ${PRIORITY_LABEL[c.priority]}.`,
      link: `/admin/kasus/${caseId}`,
      urgent: c.priority === "P1",
      email: c.priority === "P1" || c.priority === "P2",
    });
  }

  async accept(user: AuthUser, caseId: string) {
    const offer = await this.prisma.caseAssignment.findFirst({ where: { caseId, mechanicId: user.id, status: "OFFERED", role: "PRIMARY" } });
    if (!offer) throw notFound("Penawaran tidak ditemukan atau sudah tidak berlaku.");
    if (offer.expiresAt && offer.expiresAt < new Date()) throw conflict("Penawaran sudah kedaluwarsa.");
    const matching = await this.settings.matching();
    if ((await this.activeCaseCount(user.id)) >= matching.maxActiveChats) {
      throw conflict(`Anda sudah menangani ${matching.maxActiveChats} kasus aktif. Selesaikan salah satunya dulu.`);
    }

    // Yang pertama menerima mendapat kasus: update bersyarat pada status penawaran.
    const won = await this.prisma.caseAssignment.updateMany({
      where: { id: offer.id, status: "OFFERED" },
      data: { status: "ACCEPTED", acceptedAt: new Date() },
    });
    if (won.count === 0) throw conflict("Kasus sudah diterima spesialis lain.");
    const others = await this.prisma.caseAssignment.findMany({ where: { caseId, status: "OFFERED", id: { not: offer.id } } });
    await this.prisma.caseAssignment.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { status: "CANCELLED", endedAt: new Date() } });
    this.realtime.toUsers(
      others.map((o) => o.mechanicId),
      "offer.withdrawn",
      { caseId, reason: `Kasus sudah diterima ${user.name}.` },
    );

    const c = await this.prisma.case.findUniqueOrThrow({ where: { id: caseId }, include: { unit: true, clientSite: true } });
    await this.state.transition(caseId, "REMOTE_ACTIVE", user, `Diterima ${user.name}`);
    await this.sla.meet(caseId, "ACCEPT");
    await this.announceSpecialist(caseId, user.id, "menerima kasus ini");
    await this.audit.log(user, "case.accept", { type: "case", id: caseId }, { caseId });

    if (c.priority === "P1" || c.priority === "P2") {
      const clients = await this.access.clientUsersFor(c.clientId, c.clientSiteId, ["CLIENT_PIC"]);
      await this.notifications.notify(clients, {
        type: "accepted",
        title: `${user.name} menangani kasus ${c.unit.unitCode}`,
        body: `Kasus ${c.caseNo} sudah diterima spesialis.`,
        link: `/kasus/${caseId}`,
      });
    }
    const reporter = c.reportedById;
    await this.notifications.notify([reporter], {
      type: "accepted",
      title: `${user.name} menangani laporan Anda`,
      body: `Kasus ${c.caseNo} unit ${c.unit.unitCode}. Lanjutkan di chat.`,
      link: `/kasus/${caseId}`,
    });
    return { ok: true };
  }

  async announceSpecialist(caseId: string, mechanicId: string, verb: string) {
    const m = await this.prisma.mechanicProfile.findUniqueOrThrow({ where: { userId: mechanicId }, include: { user: true, homeServiceSite: true } });
    const levels = (await this.settings.certLevels()) ?? CERT_LEVEL_LABEL_DEFAULT;
    await this.chat.system(caseId, `${m.user.name} (${levels[m.level] ?? `L${m.level}`} L${m.level}, ${m.homeServiceSite.name}) ${verb}.`);
  }

  async decline(user: AuthUser, caseId: string, reason: string) {
    const offer = await this.prisma.caseAssignment.findFirst({ where: { caseId, mechanicId: user.id, status: "OFFERED", role: "PRIMARY" } });
    if (!offer) throw notFound("Penawaran tidak ditemukan atau sudah tidak berlaku.");
    await this.prisma.caseAssignment.update({
      where: { id: offer.id },
      data: { status: "DECLINED", declinedAt: new Date(), declinedReason: reason, endedAt: new Date() },
    });
    await this.audit.log(user, "case.decline", { type: "case", id: caseId }, { reason, caseId });
    await this.offerNext(caseId);
    await this.state.broadcast(caseId);
    return { ok: true };
  }

  /** Dipanggil worker saat penawaran melewati batas waktu. */
  async expireOffer(assignmentId: string) {
    const a = await this.prisma.caseAssignment.updateMany({ where: { id: assignmentId, status: "OFFERED" }, data: { status: "EXPIRED", endedAt: new Date() } });
    if (a.count === 0) return;
    const row = await this.prisma.caseAssignment.findUniqueOrThrow({ where: { id: assignmentId } });
    this.realtime.toUsers([row.mechanicId], "offer.withdrawn", { caseId: row.caseId, reason: "Penawaran berakhir tanpa respons." });
    await this.offerNext(row.caseId);
  }

  /** Assign atau reassign manual oleh Coordinator (FR-A-02). */
  async assign(actor: AuthUser, caseId: string, mechanicId: string) {
    const c = await this.prisma.case.findUniqueOrThrow({ where: { id: caseId } });
    if (["CLOSED", "CANCELLED"].includes(c.status)) throw conflict("Kasus sudah selesai.");
    const mech = await this.prisma.mechanicProfile.findUnique({ where: { userId: mechanicId }, include: { user: true } });
    if (!mech) throw notFound("Spesialis tidak ditemukan.");
    const offers = await this.prisma.caseAssignment.findMany({ where: { caseId, status: "OFFERED" } });
    await this.prisma.caseAssignment.updateMany({ where: { caseId, status: "OFFERED" }, data: { status: "CANCELLED", endedAt: new Date() } });
    this.realtime.toUsers(
      offers.map((o) => o.mechanicId),
      "offer.withdrawn",
      { caseId, reason: "Coordinator menugaskan spesialis secara manual." },
    );
    const previous = await this.access.primaryAssignment(caseId);
    if (previous && previous.mechanicId === mechanicId) throw conflict(`${mech.user.name} sudah menangani kasus ini.`);
    if (previous) await this.prisma.caseAssignment.update({ where: { id: previous.id }, data: { endedAt: new Date() } });
    await this.prisma.caseAssignment.create({ data: { caseId, mechanicId, role: "PRIMARY", status: "ACCEPTED", acceptedAt: new Date(), round: 99 } });

    if (["AWAITING_SPECIALIST", "COORDINATOR_QUEUE", "REOPENED"].includes(c.status)) {
      await this.state.transition(caseId, "REMOTE_ACTIVE", actor, `Ditugaskan ke ${mech.user.name} oleh ${actor.name}`);
      await this.sla.meet(caseId, "ACCEPT");
    } else {
      await this.state.broadcast(caseId);
    }
    await this.announceSpecialist(
      caseId,
      mechanicId,
      previous ? `sekarang menangani kasus ini (menggantikan ${previous.mechanic.user.name})` : "ditugaskan ke kasus ini oleh coordinator",
    );
    await this.audit.log(
      actor,
      previous ? "case.reassign" : "case.assign",
      { type: "case", id: caseId },
      { caseId, before: previous?.mechanicId, after: mechanicId },
    );
    await this.notifications.notify([mechanicId], {
      type: "assigned",
      title: `Anda ditugaskan ke kasus ${c.caseNo}`,
      body: `Oleh ${actor.name}.`,
      link: `/mekanik/kasus/${caseId}`,
      urgent: c.priority === "P1",
    });
    return { ok: true };
  }

  /** Second opinion: undang spesialis lain atau Technical Lead (FR-M-10). */
  async invite(actor: AuthUser, caseId: string, mechanicId: string) {
    const c = await this.prisma.case.findUniqueOrThrow({ where: { id: caseId } });
    const mech = await this.prisma.mechanicProfile.findUnique({ where: { userId: mechanicId }, include: { user: true } });
    if (!mech) throw notFound("Spesialis tidak ditemukan.");
    const existing = await this.prisma.caseAssignment.findFirst({ where: { caseId, mechanicId, status: { in: ["ACCEPTED", "INVITED"] }, endedAt: null } });
    if (existing) throw conflict(`${mech.user.name} sudah ada di kasus ini.`);
    await this.prisma.caseAssignment.create({ data: { caseId, mechanicId, role: "SECOND_OPINION", status: "INVITED", acceptedAt: new Date() } });
    await this.chat.system(caseId, `${actor.name} mengundang ${mech.user.name} sebagai second opinion.`);
    await this.notifications.notify([mechanicId], {
      type: "invite",
      title: `Undangan second opinion: ${c.caseNo}`,
      body: `${actor.name} meminta pendapat Anda.`,
      link: `/mekanik/kasus/${caseId}`,
    });
    await this.state.broadcast(caseId);
    return { ok: true };
  }
}
