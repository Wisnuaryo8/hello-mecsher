import { Body, Controller, HttpCode, Injectable, Param, Post } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { AccessService } from "../common/access.service";
import { CurrentUser, isClient, type AuthUser } from "../common/auth";
import { AuditService } from "../common/audit.service";
import { NotificationsService } from "../common/notifications";
import { PrismaService } from "../common/prisma.service";
import { badRequest, conflict, forbidden, notFound } from "../common/problem";
import { RealtimeService } from "../common/realtime";
import { SettingsService } from "../common/settings.service";
import { zbody } from "../common/zod.pipe";
import { CaseStateService } from "../cases/case-state.service";
import { ChatService } from "../cases/chat";

/**
 * Abstraksi penyedia video (DRD 17.1 poin 4). Prototype memakai WebRTC peer-to-peer
 * dengan sinyal lewat Socket.IO; media tidak lewat backend. Penyedia terkelola
 * (LiveKit, Agora) bisa dipasang dengan mengganti implementasi ini.
 */
export interface RemoteSessionProvider {
  readonly name: string;
  createRoom(caseId: string): Promise<string>;
  joinInfo(roomId: string, user: AuthUser): Promise<{ iceServers: { urls: string | string[]; username?: string; credential?: string }[] }>;
}

@Injectable()
export class MeshProvider implements RemoteSessionProvider {
  readonly name = "webrtc-mesh";

  createRoom(caseId: string) {
    return Promise.resolve(`${caseId}-${randomBytes(6).toString("hex")}`);
  }

  joinInfo(_roomId: string, _user: AuthUser) {
    const raw = process.env.RTC_ICE_SERVERS;
    let iceServers: { urls: string | string[]; username?: string; credential?: string }[] = [];
    if (raw) {
      try {
        iceServers = JSON.parse(raw) as typeof iceServers;
      } catch {
        iceServers = raw.split(",").map((urls) => ({ urls: urls.trim() }));
      }
    }
    return Promise.resolve({ iceServers });
  }
}

const VIDEO_STATUSES = ["REMOTE_ACTIVE", "WAITING_CLIENT", "ONSITE_PROPOSED", "ONSITE_APPROVAL", "ONSITE_SCHEDULED", "ONSITE_ACTIVE"];

const snapshotSchema = z.object({
  attachmentId: z.string().min(1),
  annotation: z
    .object({ shapes: z.array(z.object({ kind: z.enum(["arrow", "circle"]), x1: z.number(), y1: z.number(), x2: z.number(), y2: z.number() })).max(30) })
    .optional(),
  note: z.string().trim().max(300).default(""),
});

const qualitySchema = z.object({
  rttMs: z.number().min(0).max(60000).optional(),
  packetLossPct: z.number().min(0).max(100).optional(),
  kbpsOut: z.number().min(0).optional(),
  kbpsIn: z.number().min(0).optional(),
  level: z.enum(["good", "fair", "poor"]),
  dataSaver: z.boolean().default(false),
  reconnects: z.number().int().min(0).default(0),
});

type QualitySample = z.infer<typeof qualitySchema> & { userId: string; at: string };

@Controller()
export class SessionsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly provider: MeshProvider,
    private readonly realtime: RealtimeService,
    private readonly notifications: NotificationsService,
    private readonly chat: ChatService,
    private readonly settings: SettingsService,
    private readonly state: CaseStateService,
    private readonly audit: AuditService,
  ) {}

  /** Mulai Meet Mechanic satu ketuk dari kasus (klien atau spesialis). */
  @Post("cases/:id/remote-sessions")
  async start(@CurrentUser() user: AuthUser, @Param("id") caseId: string) {
    const c = await this.access.caseOr404(user, caseId);
    if (!(await this.access.canParticipate(user, caseId))) throw forbidden("Anda bukan peserta kasus ini.");
    if (!VIDEO_STATUSES.includes(c.status)) throw conflict("Video call tersedia setelah spesialis menangani kasus.");
    const site = await this.prisma.clientSite.findUniqueOrThrow({ where: { id: c.clientSiteId } });

    const active = await this.prisma.remoteSession.findFirst({ where: { caseId, endedAt: null } });
    if (active) return { id: active.id, reused: true };

    const primary = await this.access.primaryAssignment(caseId);
    if (primary) {
      const matching = await this.settings.matching();
      const busy = await this.prisma.remoteSession.count({
        where: {
          endedAt: null,
          caseId: { not: caseId },
          case: { assignments: { some: { mechanicId: primary.mechanicId, role: "PRIMARY", status: "ACCEPTED", endedAt: null } } },
        },
      });
      if (busy >= matching.maxActiveVideos) throw conflict(`${primary.mechanic.user.name} sedang dalam video call kasus lain. Coba lagi beberapa menit lagi.`);
    }

    const roomId = await this.provider.createRoom(caseId);
    const s = await this.prisma.remoteSession.create({
      data: { caseId, provider: this.provider.name, roomId, startedById: user.id, participants: [] },
    });
    const mode =
      site.cameraPolicy === "NO_CAMERA"
        ? "audio saja (kebijakan site: tanpa kamera)"
        : site.cameraPolicy === "PHOTO_ONLY"
          ? "audio + foto (kebijakan site: foto saja)"
          : "video";
    await this.chat.system(caseId, `${user.name} memulai Meet Mechanic (${mode}).`);
    this.realtime.toRooms([`case:${caseId}`], "session.invite", { sessionId: s.id, caseId, by: user.name });

    const others = isClient(user)
      ? primary
        ? [primary.mechanicId]
        : []
      : (await this.access.clientUsersFor(c.clientId, c.clientSiteId, ["CLIENT_MECHANIC"])).map((u) => u.id);
    await this.notifications.notify(others, {
      type: "video",
      title: `${user.name} mengajak video call`,
      body: `Kasus ${c.caseNo}. Ketuk untuk bergabung.`,
      link: isClient(user) ? `/mekanik/kasus/${caseId}?video=${s.id}` : `/kasus/${caseId}?video=${s.id}`,
      urgent: true,
    });
    await this.audit.log(user, "session.start", { type: "remote_session", id: s.id }, { caseId });
    await this.state.broadcast(caseId, "session");
    return { id: s.id, reused: false };
  }

  @HttpCode(200)
  @Post("remote-sessions/:id/join")
  async join(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const s = await this.prisma.remoteSession.findUnique({ where: { id }, include: { case: { include: { clientSite: true, unit: true } } } });
    if (!s) throw notFound("Sesi tidak ditemukan.");
    await this.access.caseOr404(user, s.caseId);
    if (s.endedAt) throw conflict("Sesi video sudah berakhir.");
    if (!(await this.access.canParticipate(user, s.caseId))) throw forbidden("Anda bukan peserta kasus ini.");
    const info = await this.provider.joinInfo(s.roomId, user);
    const policy = s.case.clientSite.cameraPolicy;
    return {
      sessionId: s.id,
      provider: s.provider,
      roomId: s.roomId,
      caseId: s.caseId,
      caseNo: s.case.caseNo,
      unit: `${s.case.unit.unitCode} ${s.case.unit.model}`,
      cameraPolicy: policy,
      /** SF-06: "foto saja" menonaktifkan video, "tanpa kamera" hanya audio dan chat. */
      allowVideo: policy === "VIDEO",
      allowSnapshot: policy !== "NO_CAMERA",
      iceServers: info.iceServers,
      startedAt: s.startedAt,
    };
  }

  @Post("remote-sessions/:id/snapshots")
  async snapshot(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(snapshotSchema)) body: z.infer<typeof snapshotSchema>) {
    const s = await this.prisma.remoteSession.findUnique({ where: { id }, include: { case: { include: { clientSite: true } } } });
    if (!s) throw notFound("Sesi tidak ditemukan.");
    await this.access.caseOr404(user, s.caseId);
    if (s.case.clientSite.cameraPolicy === "NO_CAMERA") throw forbidden("Kebijakan site klien: tanpa kamera.");
    const att = await this.prisma.attachment.findUnique({ where: { id: body.attachmentId } });
    if (!att || !att.mime.startsWith("image/")) throw badRequest("Snapshot harus berupa gambar.");
    const snap = await this.prisma.sessionSnapshot.create({
      data: { sessionId: id, attachmentId: att.id, annotation: body.annotation ?? undefined, createdById: user.id },
    });
    await this.chat.post(s.caseId, user, {
      type: "CARD",
      body: body.note || "Snapshot dari video call",
      attachmentId: att.id,
      card: { kind: "SNAPSHOT", snapshotId: snap.id, annotation: body.annotation ?? null, note: body.note },
    });
    this.realtime.toRooms([`rtc:${id}`], "rtc.snapshot", { url: `/files/${att.key}`, annotation: body.annotation ?? null, by: user.name, note: body.note });
    return { id: snap.id, url: `/files/${att.key}` };
  }

  /** Ringkasan kualitas sesi disimpan sebagai data keputusan vendor (DRD 13.2). */
  @HttpCode(200)
  @Post("remote-sessions/:id/quality")
  async quality(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(zbody(qualitySchema)) body: z.infer<typeof qualitySchema>) {
    const s = await this.prisma.remoteSession.findUnique({ where: { id } });
    if (!s || s.endedAt) return { ok: false };
    await this.access.caseOr404(user, s.caseId);
    const summary = (s.qualitySummary as { samples?: QualitySample[] } | null) ?? {};
    const samples = [...(summary.samples ?? []), { ...body, userId: user.id, at: new Date().toISOString() }].slice(-120);
    await this.prisma.remoteSession.update({
      where: { id },
      data: { qualitySummary: { samples }, dataSaverUsed: s.dataSaverUsed || body.dataSaver },
    });
    return { ok: true };
  }

  @HttpCode(200)
  @Post("remote-sessions/:id/end")
  async end(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    const s = await this.prisma.remoteSession.findUnique({ where: { id } });
    if (!s) throw notFound("Sesi tidak ditemukan.");
    await this.access.caseOr404(user, s.caseId);
    if (s.endedAt) return { ok: true };
    const endedAt = new Date();
    const samples = ((s.qualitySummary as { samples?: QualitySample[] } | null)?.samples ?? []).filter((x) => typeof x.rttMs === "number");
    const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
    const summary = {
      samples: (s.qualitySummary as { samples?: QualitySample[] } | null)?.samples ?? [],
      durationSec: Math.round((endedAt.getTime() - s.startedAt.getTime()) / 1000),
      avgRttMs: avg(samples.map((x) => x.rttMs as number)),
      avgLossPct: avg(samples.map((x) => x.packetLossPct ?? 0)),
      poorShare: samples.length ? Math.round((samples.filter((x) => x.level === "poor").length / samples.length) * 100) : null,
      reconnects: samples.reduce((m, x) => Math.max(m, x.reconnects ?? 0), 0),
    };
    await this.prisma.remoteSession.update({ where: { id }, data: { endedAt, qualitySummary: summary } });
    const minutes = Math.max(1, Math.round(summary.durationSec / 60));
    await this.chat.system(s.caseId, `Meet Mechanic selesai (${minutes} menit${s.dataSaverUsed ? ", sempat memakai mode hemat data" : ""}).`);
    this.realtime.toRooms([`rtc:${id}`, `case:${s.caseId}`], "session.ended", { sessionId: id, caseId: s.caseId });
    await this.audit.log(user, "session.end", { type: "remote_session", id }, { caseId: s.caseId, after: { durationSec: summary.durationSec } });
    await this.state.broadcast(s.caseId, "session");
    return { ok: true };
  }
}
