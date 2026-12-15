import "./env";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import cookieParser from "cookie-parser";
import { AppModule } from "./app.module";
import { webOrigins } from "./common/realtime";

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ["error", "warn", "log"] });
  app.setGlobalPrefix("api/v1");
  app.use(cookieParser());
  app.enableCors({ origin: webOrigins(), credentials: true });
  app.set("trust proxy", 1);
  app.useBodyParser("json", { limit: "2mb" });

  // Dokumen OpenAPI dari controller. Bentuk body request didefinisikan skema Zod di @mecsher/domain.
  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle("Hello MecSher API")
      .setDescription("Prototype dukungan breakdown alat berat Komatsu.")
      .setVersion("0.1.0")
      .addCookieAuth("mecsher_session")
      .build(),
  );
  SwaggerModule.setup("api/docs", app, doc);

  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port, "0.0.0.0");
  console.log(`Hello MecSher API: http://localhost:${port}/api/v1 (OpenAPI di /api/docs)`);
}

void bootstrap();
