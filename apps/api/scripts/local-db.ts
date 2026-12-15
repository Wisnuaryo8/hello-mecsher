/**
 * PostgreSQL lokal tanpa Docker dan tanpa instalasi sistem.
 * Binari PostgreSQL datang dari paket npm `embedded-postgres` dan data disimpan di `apps/api/.pgdata`.
 *
 *   npm run db:start            menyalakan database (biarkan terminal terbuka)
 *   npm run db:setup            sekali saja: inisialisasi, buat tabel, isi data demo
 *
 * Di server dengan Docker, pakai `infra/docker-compose.yml` dan lewati skrip ini.
 */
import { execSync } from "node:child_process";
import { copyFileSync, existsSync } from "node:fs";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";

const root = path.resolve(__dirname, "..");
const envFile = path.join(root, ".env");
if (!existsSync(envFile)) copyFileSync(path.join(root, ".env.example"), envFile);
// eslint-disable-next-line @typescript-eslint/no-require-imports
require("dotenv").config({ path: envFile });

const url = new URL(process.env.DATABASE_URL ?? "postgresql://mecsher:mecsher@localhost:54329/mecsher");
const dataDir = path.join(root, ".pgdata");

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: decodeURIComponent(url.username),
  password: decodeURIComponent(url.password),
  port: Number(url.port || 5432),
  persistent: true,
  onLog: () => undefined,
  onError: (message: unknown) => {
    const text = String(message ?? "").trim();
    if (text) console.error(`[postgres] ${text}`);
  },
});

async function main() {
  const setup = process.argv.includes("--setup");
  const fresh = !existsSync(path.join(dataDir, "PG_VERSION"));
  if (fresh) {
    console.log("Menginisialisasi PostgreSQL lokal di", dataDir);
    await pg.initialise();
  }
  await pg.start();
  const dbName = url.pathname.replace(/^\//, "") || "mecsher";
  if (fresh) await pg.createDatabase(dbName);
  console.log(`PostgreSQL berjalan di localhost:${url.port}, database "${dbName}".`);

  if (setup) {
    const run = (cmd: string) => execSync(cmd, { cwd: root, stdio: "inherit", env: process.env });
    run("npx prisma db push --skip-generate");
    run("npx tsx prisma/seed.ts");
    await pg.stop();
    console.log("Selesai. Jalankan `npm run db` lalu `npm run dev:api` dan `npm run dev:web`.");
    return;
  }

  const stop = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on("SIGINT", () => void stop());
  process.on("SIGTERM", () => void stop());
  console.log("Tekan Ctrl+C untuk mematikan database.");
}

main().catch(async (error: unknown) => {
  console.error(error);
  try {
    await pg.stop();
  } catch {
    /* sudah mati */
  }
  process.exit(1);
});
