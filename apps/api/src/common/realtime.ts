import { Injectable, Logger } from "@nestjs/common";
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import type { Server, Socket } from "socket.io";
import { AccessService } from "./access.service";
import type { AuthUser } from "./auth";
import { loadAuthUser } from "./auth.guard";
import { PrismaService } from "./prisma.service";
import { readCookie, SESSION_COOKIE, verifySession } from "./session";

type SocketData = { user?: AuthUser; rtcSession?: string };
const sd = (s: { data: unknown }) => s.data as SocketData;

export const webOrigins = () =>
  (process.env.WEB_ORIGINS ?? "http://localhost:3200")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/** Pengirim event real-time. Room: user:{id}, case:{id}, case:{id}:internal, site:{id}:ops, tenant:{id}. */
@Injectable()
export class RealtimeService {
  server?: Server;

  toUsers(userIds: string[], event: string, payload: unknown) {
    if (!this.server || !userIds.length) return;
    this.server.to(userIds.map((id) => `user:${id}`)).emit(event, payload);
  }

  toRooms(rooms: string[], event: string, payload: unknown) {
    if (!this.server || !rooms.length) return;
    this.server.to(rooms).emit(event, payload);
  }

  /** Memberi tahu semua pihak yang memantau kasus agar memuat ulang datanya. */
  caseChanged(c: { id: string; clientId: string }, serviceSiteIds: (string | null)[], extraUserIds: string[] = [], kind = "updated") {
    const rooms = [`case:${c.id}`, `tenant:${c.clientId}`, "role:SUPER_ADMIN", "role:TECH_LEAD", ...serviceSiteIds.filter(Boolean).map((s) => `site:${s}:ops`)];
    rooms.push(...extraUserIds.map((id) => `user:${id}`));
    this.toRooms(rooms, "case.updated", { caseId: c.id, kind });
  }
}

@WebSocketGateway({ cors: { origin: webOrigins(), credentials: true }, path: "/socket.io", addTrailingSlash: false })
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger("Realtime");
  @WebSocketServer() server!: Server;

  constructor(
    private readonly realtime: RealtimeService,
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  afterInit(server: Server) {
    this.realtime.server = server;
  }

  async handleConnection(socket: Socket) {
    const claims = verifySession(readCookie(socket.handshake.headers.cookie, SESSION_COOKIE));
    const user = claims ? await loadAuthUser(this.prisma, claims.sub) : null;
    if (!user) {
      socket.emit("auth.error", { detail: "Sesi tidak valid." });
      socket.disconnect(true);
      return;
    }
    sd(socket).user = user;
    const rooms = [`user:${user.id}`, `role:${user.role}`];
    if ((user.role === "COORDINATOR" || user.role === "SITE_MANAGER") && user.serviceSiteId) rooms.push(`site:${user.serviceSiteId}:ops`);
    if (user.clientId) rooms.push(`tenant:${user.clientId}`);
    await socket.join(rooms);
  }

  handleDisconnect(socket: Socket) {
    const sessionId = sd(socket).rtcSession;
    if (sessionId) socket.to(`rtc:${sessionId}`).emit("rtc.peer-left", { peerId: socket.id });
  }

  private user(socket: Socket) {
    return sd(socket).user as AuthUser;
  }

  @SubscribeMessage("case.join")
  async joinCase(@ConnectedSocket() socket: Socket, @MessageBody() body: { caseId?: string }) {
    if (!body?.caseId) return { ok: false };
    const user = this.user(socket);
    try {
      await this.access.caseOr404(user, body.caseId);
    } catch {
      return { ok: false };
    }
    await socket.join(`case:${body.caseId}`);
    if (this.access.isInternal(user)) await socket.join(`case:${body.caseId}:internal`);
    return { ok: true };
  }

  @SubscribeMessage("case.leave")
  async leaveCase(@ConnectedSocket() socket: Socket, @MessageBody() body: { caseId?: string }) {
    if (!body?.caseId) return { ok: false };
    await socket.leave(`case:${body.caseId}`);
    await socket.leave(`case:${body.caseId}:internal`);
    return { ok: true };
  }

  @SubscribeMessage("chat.typing")
  typing(@ConnectedSocket() socket: Socket, @MessageBody() body: { caseId?: string; internal?: boolean }) {
    if (!body?.caseId || !socket.rooms.has(`case:${body.caseId}`)) return;
    const room = body.internal ? `case:${body.caseId}:internal` : `case:${body.caseId}`;
    const user = this.user(socket);
    socket.to(room).emit("chat.typing", { caseId: body.caseId, internal: !!body.internal, userId: user.id, name: user.name });
  }

  /* -------- Sinyal WebRTC (Meet Mechanic). Media tidak lewat server. -------- */

  @SubscribeMessage("rtc.join")
  async rtcJoin(@ConnectedSocket() socket: Socket, @MessageBody() body: { sessionId?: string }) {
    const user = this.user(socket);
    const session = body?.sessionId ? await this.prisma.remoteSession.findUnique({ where: { id: body.sessionId } }) : null;
    if (!session || session.endedAt) return { ok: false, detail: "Sesi video sudah berakhir." };
    try {
      await this.access.caseOr404(user, session.caseId);
    } catch {
      return { ok: false, detail: "Sesi tidak ditemukan." };
    }
    if (!(await this.access.canParticipate(user, session.caseId))) return { ok: false, detail: "Anda bukan peserta kasus ini." };

    const room = `rtc:${session.id}`;
    const existing = await this.server.in(room).fetchSockets();
    if (existing.length >= 4) return { ok: false, detail: "Sesi sudah berisi 4 peserta." };
    await socket.join(room);
    sd(socket).rtcSession = session.id;
    const me = { peerId: socket.id, user: { id: user.id, name: user.name, role: user.role } };
    socket.to(room).emit("rtc.peer-joined", me);

    const participants = (session.participants as { id: string; name: string; role: string }[]) ?? [];
    if (!participants.some((p) => p.id === user.id)) {
      participants.push({ id: user.id, name: user.name, role: user.role });
      await this.prisma.remoteSession.update({ where: { id: session.id }, data: { participants } });
    }
    return {
      ok: true,
      peers: existing.map((s) => ({
        peerId: s.id,
        user: { id: (sd(s).user as AuthUser).id, name: (sd(s).user as AuthUser).name, role: (sd(s).user as AuthUser).role },
      })),
    };
  }

  @SubscribeMessage("rtc.signal")
  rtcSignal(@ConnectedSocket() socket: Socket, @MessageBody() body: { to?: string; data?: unknown }) {
    const sessionId = sd(socket).rtcSession;
    if (!sessionId || !body?.to) return;
    this.server
      .in(body.to)
      .fetchSockets()
      .then((targets) => {
        const target = targets[0];
        if (target && sd(target).rtcSession === sessionId) {
          target.emit("rtc.signal", { from: socket.id, data: body.data });
        }
      })
      .catch((e: unknown) => this.logger.warn(String(e)));
  }

  @SubscribeMessage("rtc.state")
  rtcState(@ConnectedSocket() socket: Socket, @MessageBody() body: Record<string, unknown>) {
    const sessionId = sd(socket).rtcSession;
    if (!sessionId) return;
    socket.to(`rtc:${sessionId}`).emit("rtc.peer-state", { peerId: socket.id, ...body });
  }

  @SubscribeMessage("rtc.leave")
  async rtcLeave(@ConnectedSocket() socket: Socket) {
    const sessionId = sd(socket).rtcSession;
    if (!sessionId) return { ok: true };
    socket.to(`rtc:${sessionId}`).emit("rtc.peer-left", { peerId: socket.id });
    await socket.leave(`rtc:${sessionId}`);
    sd(socket).rtcSession = undefined;
    return { ok: true };
  }
}
