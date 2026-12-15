import { Controller, Get, Param, Post, Res, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { randomBytes } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import type { Response } from "express";
import { CurrentUser, type AuthUser } from "../common/auth";
import { PrismaService } from "../common/prisma.service";
import { badRequest, notFound } from "../common/problem";

/**
 * Penyimpanan file lokal untuk prototype (pengganti object storage S3/MinIO, DRD 17.2).
 * Kunci file acak 24 byte sehingga URL tidak bisa ditebak.
 */
export const UPLOAD_DIR = resolve(process.env.UPLOAD_DIR ?? join(process.cwd(), "uploads"));
const MAX_BYTES = 60 * 1024 * 1024;
const ALLOWED = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm|quicktime)|audio\/(webm|mpeg|mp4|ogg|wav)|application\/pdf)$/;

@Controller()
export class FilesController {
  constructor(private readonly prisma: PrismaService) {
    if (!existsSync(UPLOAD_DIR)) mkdirSync(UPLOAD_DIR, { recursive: true });
  }

  @Post("uploads")
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: MAX_BYTES } }))
  async upload(@CurrentUser() user: AuthUser, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw badRequest("File belum dipilih.");
    const mime = file.mimetype.split(";")[0];
    if (!ALLOWED.test(mime)) throw badRequest("Jenis file tidak didukung. Gunakan foto, video, rekaman suara, atau PDF.");
    const ext = extname(file.originalname)
      .toLowerCase()
      .replace(/[^.a-z0-9]/g, "")
      .slice(0, 6);
    const key = `${randomBytes(24).toString("base64url")}${ext}`;
    writeFileSync(join(UPLOAD_DIR, key), file.buffer);
    const a = await this.prisma.attachment.create({
      data: { key, fileName: file.originalname.slice(0, 200), mime, size: file.size, uploadedById: user.id },
    });
    return { id: a.id, url: `/files/${a.key}`, fileName: a.fileName, mime: a.mime, size: a.size };
  }

  @Get("files/:key")
  async file(@Param("key") key: string, @Res() res: Response) {
    const a = await this.prisma.attachment.findUnique({ where: { key } });
    const path = join(UPLOAD_DIR, key);
    if (!a || !existsSync(path)) throw notFound("File tidak ditemukan.");
    res.setHeader("Content-Type", a.mime);
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(a.fileName)}"`);
    createReadStream(path).pipe(res);
  }
}
