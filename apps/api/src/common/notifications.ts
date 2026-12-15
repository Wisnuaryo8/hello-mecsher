import { Body, Controller, Get, Injectable, Param, Post } from "@nestjs/common";
import { CurrentUser, type AuthUser } from "./auth";
import { PrismaService } from "./prisma.service";
import { RealtimeService } from "./realtime";

type NotifyInput = {
  type: string;
  title: string;
  body: string;
  link?: string;
  urgent?: boolean;
  /** Juga dikirim lewat email (di prototype masuk ke kotak keluar email, terlihat di Mode Demo). */
  email?: boolean;
};

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  async notify(users: { id: string; email?: string }[] | string[], input: NotifyInput) {
    const list = (users as (string | { id: string; email?: string })[]).map((u) => (typeof u === "string" ? { id: u } : u));
    const unique = [...new Map(list.map((u) => [u.id, u])).values()];
    if (!unique.length) return;
    for (const u of unique) {
      const n = await this.prisma.notification.create({
        data: { userId: u.id, type: input.type, title: input.title, body: input.body, link: input.link, urgent: !!input.urgent },
      });
      this.realtime.toUsers([u.id], "notification.new", n);
    }
    if (input.email) {
      const withEmail = await this.prisma.user.findMany({ where: { id: { in: unique.map((u) => u.id) } }, select: { email: true } });
      await this.prisma.emailOutbox.createMany({
        data: withEmail.map((u) => ({
          to: u.email,
          subject: `[Hello MecSher] ${input.title}`,
          body: `${input.body}${input.link ? `\n\nBuka: ${input.link}` : ""}`,
        })),
      });
    }
  }

  async email(to: string[], subject: string, body: string) {
    if (!to.length) return;
    await this.prisma.emailOutbox.createMany({ data: to.map((t) => ({ to: t, subject: `[Hello MecSher] ${subject}`, body })) });
  }
}

@Controller("notifications")
export class NotificationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@CurrentUser() user: AuthUser) {
    const [items, unread] = await Promise.all([
      this.prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 50 }),
      this.prisma.notification.count({ where: { userId: user.id, readAt: null } }),
    ]);
    return { items, unread };
  }

  @Post(":id/read")
  async read(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    await this.prisma.notification.updateMany({ where: { id, userId: user.id, readAt: null }, data: { readAt: new Date() } });
    return { ok: true };
  }

  @Post("read-all")
  async readAll(@CurrentUser() user: AuthUser, @Body() _body: unknown) {
    await this.prisma.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
    return { ok: true };
  }
}
