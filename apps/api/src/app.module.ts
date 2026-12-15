import { Controller, Get, Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { MasterController, ClientUsersController } from "./admin/master.controller";
import { OpsController } from "./admin/ops.controller";
import { DemoController, FieldSettingsController, SettingsController } from "./admin/settings.controller";
import { AuthController } from "./auth/auth.controller";
import { CaseStateService, SlaService } from "./cases/case-state.service";
import { CasesController } from "./cases/cases.controller";
import { CasesService } from "./cases/cases.service";
import { ChatController, ChatService } from "./cases/chat";
import { MatchingService } from "./cases/matching.service";
import { StepsService } from "./cases/steps.service";
import { AccessService } from "./common/access.service";
import { AuditService } from "./common/audit.service";
import { Public } from "./common/auth";
import { AuthGuard } from "./common/auth.guard";
import { NotificationsController, NotificationsService } from "./common/notifications";
import { PrismaService } from "./common/prisma.service";
import { ProblemFilter } from "./common/problem";
import { RealtimeGateway, RealtimeService } from "./common/realtime";
import { SettingsService } from "./common/settings.service";
import { ApprovalsController, DispatchController } from "./dispatch/dispatch.controller";
import { DispatchService } from "./dispatch/dispatch.service";
import { FilesController } from "./files/files.controller";
import { KbController, KbService } from "./kb/kb.service";
import { MeshProvider, SessionsController } from "./sessions/sessions.controller";
import { UnitsController } from "./units/units.controller";
import { SlaWorker } from "./worker/sla.worker";

@Controller("health")
class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get()
  async health() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { ok: true, demoMode: process.env.DEMO_MODE === "true" };
  }
}

@Module({
  controllers: [
    HealthController,
    AuthController,
    CasesController,
    ChatController,
    UnitsController,
    FilesController,
    SessionsController,
    DispatchController,
    ApprovalsController,
    KbController,
    OpsController,
    MasterController,
    ClientUsersController,
    SettingsController,
    FieldSettingsController,
    DemoController,
    NotificationsController,
  ],
  providers: [
    PrismaService,
    AccessService,
    AuditService,
    SettingsService,
    RealtimeService,
    RealtimeGateway,
    NotificationsService,
    SlaService,
    CaseStateService,
    ChatService,
    MatchingService,
    KbService,
    CasesService,
    StepsService,
    DispatchService,
    MeshProvider,
    SlaWorker,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: ProblemFilter },
  ],
})
export class AppModule {}
