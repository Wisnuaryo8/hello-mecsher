import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { Response } from "express";

/** Error API dalam format RFC 9457 (Problem Details). */
export class Problem extends HttpException {
  constructor(status: number, title: string, detail?: string, extra?: Record<string, unknown>) {
    super({ type: "about:blank", title, status, detail, ...extra }, status);
  }
}

export const notFound = (detail = "Data tidak ditemukan.") => new Problem(404, "Tidak ditemukan", detail);
export const forbidden = (detail = "Anda tidak punya akses untuk tindakan ini.") => new Problem(403, "Akses ditolak", detail);
export const conflict = (detail: string) => new Problem(409, "Konflik", detail);
export const badRequest = (detail: string, errors?: Record<string, string>) =>
  new Problem(400, "Permintaan tidak valid", detail, errors ? { errors } : undefined);
export const unauthorized = (detail = "Silakan login terlebih dahulu.") => new Problem(401, "Belum login", detail);

@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger("ProblemFilter");

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: Record<string, unknown> = { type: "about:blank", title: "Terjadi kesalahan di server", status };

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const response = exception.getResponse();
      if (typeof response === "object" && response && "title" in response) {
        body = response;
      } else {
        const message = typeof response === "string" ? response : (response as { message?: unknown }).message;
        body = { type: "about:blank", title: exception.name, status, detail: Array.isArray(message) ? message.join(", ") : message };
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === "P2025") {
        status = 404;
        body = { type: "about:blank", title: "Tidak ditemukan", status, detail: "Data tidak ditemukan." };
      } else if (exception.code === "P2002") {
        status = 409;
        body = { type: "about:blank", title: "Konflik", status, detail: "Data dengan nilai yang sama sudah ada." };
      } else {
        this.logger.error(exception.message);
      }
    } else {
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    }

    res.status(status).type("application/problem+json").json(body);
  }
}
