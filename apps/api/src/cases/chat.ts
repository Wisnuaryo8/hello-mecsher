import { Body, Controller, Get, Injectable, Param, Post, Query } from "@nestjs/common";
import type { ConversationType, MessageType, Prisma } from "@prisma/client";
import { DEFAULT_PARAMS, sendMessageSchema, type SendMessageInput } from "@mecsher/domain";
import { AccessService } from "../common/access.service";
import { CurrentUser, isClient, type AuthUser } from "../common/auth";
import { NotificationsService } from "../common/notifications";
import { PrismaService } from "../common/prisma.service";
import { badRequest, forbidden, notFound } from "../common/problem";
import { RealtimeService } from "../common/realtime";
import { SettingsService } from "../common/settings.service";
import { zbody } from "../common/zod.pipe";
import { CaseStateService, SlaService } from "./case-state.service";

type Sender = Pick<AuthUser, "id" | "name" | "role"> | null;

const messageInclude = { attachment: true } satisfies Prisma.MessageInclude;

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly sla: SlaService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly access: AccessService,
  ) {}

  async ensureConversations(caseId: string) {
    for (const type of ["CASE", "CASE_INTERNAL"] as const) {
      await this.prisma.conversation.upsert({ where: { caseId_type: { caseId, type } }, create: { caseId, type }, update: {} });
    }
  }

  private async conversation(caseId: string, type: ConversationType) {
    const conv = await this.prisma.conversation.findUnique({ where: { caseId_type: { caseId, type } } });
    if (conv) return conv;
    await this.ensureConversations(caseId);
    return this.prisma.conversation.findUniqueOrThrow({ where: { caseId_type: { caseId, type } } });
  }

  /** Menulis pesan dengan nomor urut per percakapan. clientMsgId mencegah pesan ganda saat kirim ulang. */
  async post(
    caseId: string,
    sender: Sender,
    msg: { internal?: boolean; type: MessageType; body?: string; attachmentId?: string; card?: Prisma.InputJsonValue; clientMsgId?: string },
  ) {
    const conv = await this.conversation(caseId, msg.internal ? "CASE_INTERNAL" : "CASE");
    if (msg.clientMsgId) {
      const dup = await this.prisma.message.findUnique({
        where: { conversationId_clientMsgId: { conversationId: conv.id, clientMsgId: msg.clientMsgId } },
        include: messageInclude,
      });
      if (dup) return this.shape(dup, sender);
    }
    const created = await this.prisma.$transaction(async (tx) => {
      const c = await tx.conversation.update({ where: { id: conv.id }, data: { lastSeq: { increment: 1 } } });
      return tx.message.create({
        data: {
          conversationId: conv.id,
          seq: c.lastSeq,
          senderId: sender?.id,
          clientMsgId: msg.clientMsgId,
          type: msg.type,
          body: msg.body ?? "",
          attachmentId: msg.attachmentId,
          card: msg.card,
        },
        include: messageInclude,
      });
    });
    if (sender) {
      await this.prisma.messageRead.upsert({
        where: { conversationId_userId: { conversationId: conv.id, userId: sender.id } },
        create: { conversationId: conv.id, userId: sender.id, lastReadSeq: created.seq },
        update: { lastReadSeq: created.seq },
      });
    }
    const shaped = this.shape(created, sender);
    this.realtime.toRooms([msg.internal ? `case:${caseId}:internal` : `case:${caseId}`], "chat.message", { caseId, internal: !!msg.internal, message: shaped });
    return shaped;
  }

  system(caseId: string, body: string, card?: Prisma.InputJsonValue, internal = false) {
    return this.post(caseId, null, { type: card ? "CARD" : "SYSTEM", body, card, internal });
  }

  private shape(m: Prisma.MessageGetPayload<{ include: typeof messageInclude }>, sender: Sender, names?: Map<string, { name: string; role: string }>) {
    const who = m.senderId ? (names?.get(m.senderId) ?? (sender && sender.id === m.senderId ? sender : null)) : null;
    return {
      id: m.id,
      seq: m.seq,
      type: m.type,
      body: m.body,
      card: m.card,
      createdAt: m.createdAt,
      clientMsgId: m.clientMsgId,
      sender: m.senderId ? { id: m.senderId, name: who?.name ?? "Pengguna", role: who?.role ?? null } : null,
      attachment: m.attachment
        ? { id: m.attachment.id, url: `/files/${m.attachment.key}`, fileName: m.attachment.fileName, mime: m.attachment.mime, size: m.attachment.size }
        : null,
    };
  }

  async send(user: AuthUser, caseId: string, input: SendMessageInput) {
    const c = await this.access.caseOr404(user, caseId);
    if (input.internal && !this.access.isInternal(user)) throw notFound();
    if (!(await this.access.canParticipate(user, caseId))) throw forbidden("Anda hanya bisa membaca percakapan kasus ini.");
    if (!input.body && !input.attachmentId) throw badRequest("Pesan kosong.");
    const params = (await this.settings.params()) ?? DEFAULT_PARAMS;
    if (c.status === "CLOSED" && c.closedAt && Date.now() - c.closedAt.getTime() > params.chatReadOnlyDays * 86_400_000) {
      throw forbidden("Chat sudah read-only karena kasus ditutup lebih dari 7 hari.");
    }
    if (c.status === "CANCELLED") throw forbidden("Kasus sudah dibatalkan.");

    let type: MessageType = "TEXT";
    if (input.attachmentId) {
      const att = await this.prisma.attachment.findUnique({ where: { id: input.attachmentId } });
      if (!att) throw badRequest("Lampiran tidak ditemukan.");
      type = att.mime.startsWith("image/") ? "IMAGE" : att.mime.startsWith("video/") ? "VIDEO" : "DOCUMENT";
    }
    const message = await this.post(caseId, user, {
      internal: input.internal,
      type,
      body: input.body,
      attachmentId: input.attachmentId,
      clientMsgId: input.clientMsgId,
    });

    if (!input.internal) await this.afterClientFacingMessage(user, c);
    return message;
  }

  /** Respons pertama spesialis memenuhi SLA; balasan klien mengakhiri status WAITING_CLIENT. */
  private async afterClientFacingMessage(
    user: AuthUser,
    c: { id: string; status: string; firstResponseAt: Date | null; clientId: string; clientSiteId: string },
  ) {
    if ((user.role === "SPECIALIST" || user.role === "TECH_LEAD") && !c.firstResponseAt && (await this.access.isPrimary(user, c.id))) {
      await this.prisma.case.update({ where: { id: c.id }, data: { firstResponseAt: new Date() } });
      await this.sla.meet(c.id, "FIRST_RESPONSE");
      this.realtime.toRooms([`case:${c.id}`], "case.updated", { caseId: c.id, kind: "sla" });
    }
    // Notifikasi pesan baru hanya untuk pesan pertama yang belum dibaca, supaya tidak membanjiri.
    const conv = await this.conversation(c.id, "CASE");
    const recipients = isClient(user)
      ? (await this.access.primaryAssignment(c.id))?.mechanicId
        ? [(await this.access.primaryAssignment(c.id))!.mechanicId]
        : []
      : (await this.access.clientUsersFor(c.clientId, c.clientSiteId, ["CLIENT_MECHANIC"])).map((u) => u.id);
    for (const id of recipients) {
      const read = await this.prisma.messageRead.findUnique({ where: { conversationId_userId: { conversationId: conv.id, userId: id } } });
      if ((read?.lastReadSeq ?? 0) === conv.lastSeq - 1) {
        await this.notifications.notify([id], {
          type: "chat",
          title: `Pesan baru dari ${user.name}`,
          body: "Buka kasus untuk membalas.",
          link: `/kasus/${c.id}`,
        });
      }
    }
  }

  async list(user: AuthUser, caseId: string, internal: boolean, afterSeq?: number) {
    await this.access.caseOr404(user, caseId);
    if (internal && !this.access.isInternal(user)) throw notFound();
    const conv = await this.conversation(caseId, internal ? "CASE_INTERNAL" : "CASE");
    const messages = await this.prisma.message.findMany({
      where: { conversationId: conv.id, ...(afterSeq ? { seq: { gt: afterSeq } } : {}) },
      orderBy: { seq: "asc" },
      take: 500,
      include: messageInclude,
    });
    const ids = [...new Set(messages.map((m) => m.senderId).filter((x): x is string => !!x))];
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, role: true } });
    const names = new Map(users.map((u) => [u.id, { name: u.name, role: u.role }]));
    const read = await this.prisma.messageRead.findUnique({ where: { conversationId_userId: { conversationId: conv.id, userId: user.id } } });
    // Status dibaca: nomor urut terakhir yang sudah dibaca peserta lain.
    const others = await this.prisma.messageRead.findMany({ where: { conversationId: conv.id, userId: { not: user.id } } });
    return {
      lastSeq: conv.lastSeq,
      myLastRead: read?.lastReadSeq ?? 0,
      othersLastRead: others.reduce((max, r) => Math.max(max, r.lastReadSeq), 0),
      messages: messages.map((m) => this.shape(m, null, names)),
    };
  }

  async markRead(user: AuthUser, caseId: string, internal: boolean, seq: number) {
    await this.access.caseOr404(user, caseId);
    const conv = await this.conversation(caseId, internal ? "CASE_INTERNAL" : "CASE");
    const value = Math.min(seq, conv.lastSeq);
    await this.prisma.messageRead.upsert({
      where: { conversationId_userId: { conversationId: conv.id, userId: user.id } },
      create: { conversationId: conv.id, userId: user.id, lastReadSeq: value },
      update: { lastReadSeq: value },
    });
    this.realtime.toRooms([internal ? `case:${caseId}:internal` : `case:${caseId}`], "chat.receipt", { caseId, internal, userId: user.id, seq: value });
    return { ok: true };
  }

  async unread(user: AuthUser, caseId: string) {
    const convs = await this.prisma.conversation.findMany({ where: { caseId } });
    const result: Record<string, number> = { CASE: 0, CASE_INTERNAL: 0 };
    for (const conv of convs) {
      if (conv.type === "CASE_INTERNAL" && !this.access.isInternal(user)) continue;
      const read = await this.prisma.messageRead.findUnique({ where: { conversationId_userId: { conversationId: conv.id, userId: user.id } } });
      result[conv.type] = Math.max(0, conv.lastSeq - (read?.lastReadSeq ?? 0));
    }
    return result;
  }
}

@Controller("cases/:caseId/messages")
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly state: CaseStateService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Param("caseId") caseId: string, @Query("internal") internal?: string, @Query("after") after?: string) {
    return this.chat.list(user, caseId, internal === "true", after ? Number(after) : undefined);
  }

  @Post()
  async send(@CurrentUser() user: AuthUser, @Param("caseId") caseId: string, @Body(zbody(sendMessageSchema)) input: SendMessageInput) {
    const message = await this.chat.send(user, caseId, input);
    // Klien merespons: WAITING_CLIENT kembali ke REMOTE_ACTIVE.
    if (isClient(user) && !input.internal) {
      const c = await this.prisma.case.findUniqueOrThrow({ where: { id: caseId } });
      if (c.status === "WAITING_CLIENT") await this.state.transition(caseId, "REMOTE_ACTIVE", user, "Klien merespons di chat");
    }
    return message;
  }

  @Post("read")
  read(@CurrentUser() user: AuthUser, @Param("caseId") caseId: string, @Body() body: { seq?: number; internal?: boolean }) {
    return this.chat.markRead(user, caseId, !!body?.internal, Number(body?.seq ?? 0));
  }

  @Get("unread")
  unread(@CurrentUser() user: AuthUser, @Param("caseId") caseId: string) {
    return this.chat.unread(user, caseId);
  }
}
