import { PrismaClient } from "@prisma/client";
import { resetDemoData } from "../src/demo/demo-data";

const prisma = new PrismaClient();

resetDemoData(prisma)
  .then(async () => {
    const counts = await Promise.all([prisma.user.count(), prisma.unit.count(), prisma.competency.count()]);
    console.log(`Data demo terisi: ${counts[0]} pengguna, ${counts[1]} unit, ${counts[2]} kompetensi.`);
  })
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
