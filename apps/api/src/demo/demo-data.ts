import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import type { PrismaClient } from "@prisma/client";
import {
  CERT_LEVEL_LABEL_DEFAULT,
  DEFAULT_MATCHING,
  DEFAULT_MUST_ONSITE,
  DEFAULT_PARAMS,
  DEFAULT_SAFETY_CHECKLIST,
  DEFAULT_SLA,
  PRIORITY_MATRIX,
} from "@mecsher/domain";

/**
 * Data demo dari DRD Lampiran B. Semua nama perusahaan, lokasi, dan orang fiktif.
 * Nilai yang tidak ada di DRD (nomor seri, tahun, HM, koordinat, tanggal mulai Garansi Plus)
 * diberi awalan DEMO atau dicatat di README sebagai nilai demo.
 */

export const DEMO_PASSWORD = "demo1234";

export const DEMO_ACCOUNTS = [
  { email: "rudi@demo.test", name: "Rudi", label: "Mekanik Klien, Pit Utara" },
  { email: "yusuf@demo.test", name: "Yusuf", label: "Mekanik Mitra, Pit Selatan" },
  { email: "hendra@demo.test", name: "Hendra", label: "PIC Klien, PT Tambang Demo Nusantara" },
  { email: "maya@demo.test", name: "Maya", label: "PIC Klien, PT Kontraktor Demo Borneo" },
  { email: "andi@demo.test", name: "Andi", label: "Spesialis L3, Balikpapan" },
  { email: "sari@demo.test", name: "Sari", label: "Spesialis L3, Jakarta" },
  { email: "budi@demo.test", name: "Budi", label: "Mekanik Senior L2, Balikpapan" },
  { email: "rina@demo.test", name: "Rina", label: "Technical Lead L4, Balikpapan" },
  { email: "dewi@demo.test", name: "Dewi", label: "Service Coordinator, Balikpapan" },
  { email: "joko@demo.test", name: "Joko", label: "Site Manager, Balikpapan" },
  { email: "admin@demo.test", name: "Admin Demo", label: "Super Admin, HQ" },
] as const;

const DEFAULT_SETTINGS: Record<string, unknown> = {
  demo_time_scale: 1,
  priority_matrix: PRIORITY_MATRIX,
  sla_table: DEFAULT_SLA,
  matching: DEFAULT_MATCHING,
  params: DEFAULT_PARAMS,
  must_onsite_list: DEFAULT_MUST_ONSITE,
  safety_checklist: { version: 1, items: DEFAULT_SAFETY_CHECKLIST },
  cert_levels: CERT_LEVEL_LABEL_DEFAULT,
};

function qrToken() {
  return randomBytes(9).toString("base64url");
}

function addYears(date: string, years: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d;
}

/** Menghapus semua data lalu mengisi ulang data demo. Dipakai oleh seed dan Mode Demo. */
export async function resetDemoData(prisma: PrismaClient, opts: { keepTimeScale?: number } = {}) {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) {
    const list = tables.map((t) => `"public"."${t.tablename}"`).join(", ");
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
  }
  await seedDemoData(prisma);
  if (opts.keepTimeScale && opts.keepTimeScale > 1) {
    await prisma.systemSetting.update({ where: { key: "demo_time_scale" }, data: { value: opts.keepTimeScale } });
  }
}

export async function seedDemoData(prisma: PrismaClient) {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await prisma.systemSetting.upsert({ where: { key }, create: { key, value: value as object }, update: { value: value as object } });
  }

  const [bpn, smd, jkt] = await Promise.all([
    prisma.serviceSite.create({ data: { code: "BPN", name: "Service Site Balikpapan", timezone: "Asia/Makassar", serviceCalendar: "BUSINESS_HOURS" } }),
    prisma.serviceSite.create({ data: { code: "SMD", name: "Service Site Samarinda", timezone: "Asia/Makassar", serviceCalendar: "BUSINESS_HOURS" } }),
    prisma.serviceSite.create({ data: { code: "JKT", name: "Service Site Jakarta", timezone: "Asia/Jakarta", serviceCalendar: "H24" } }),
  ]);

  const tdn = await prisma.clientCompany.create({ data: { name: "PT Tambang Demo Nusantara" } });
  const kdb = await prisma.clientCompany.create({ data: { name: "PT Kontraktor Demo Borneo" } });

  const access = {
    induction: "Induksi K3 site klien sebelum masuk area tambang",
    mcu: "MCU berlaku",
    ppe: "Helm, kacamata, sepatu safety, rompi reflektif",
    permit: "Izin masuk dari PIC klien",
  };

  // Koordinat adalah nilai demo, hanya untuk mencatat jarak check-in.
  const pitUtara = await prisma.clientSite.create({
    data: {
      clientId: tdn.id,
      name: "Site Demo Pit Utara",
      lat: -0.512,
      lng: 117.153,
      timezone: "Asia/Makassar",
      primaryServiceSiteId: bpn.id,
      backupServiceSiteId: smd.id,
      travelZone: "B",
      cameraPolicy: "VIDEO",
      ertContact: "ERT Site Demo Pit Utara: [nomor darurat site klien]",
      accessRequirements: access,
    },
  });
  const pitSelatan = await prisma.clientSite.create({
    data: {
      clientId: tdn.id,
      name: "Site Demo Pit Selatan",
      lat: -0.861,
      lng: 117.041,
      timezone: "Asia/Makassar",
      primaryServiceSiteId: smd.id,
      backupServiceSiteId: bpn.id,
      travelZone: "A",
      cameraPolicy: "PHOTO_ONLY",
      ertContact: "ERT Site Demo Pit Selatan: [nomor darurat site klien]",
      accessRequirements: access,
    },
  });
  const hauling = await prisma.clientSite.create({
    data: {
      clientId: kdb.id,
      name: "Site Demo Jalan Hauling",
      lat: -1.143,
      lng: 116.902,
      timezone: "Asia/Makassar",
      primaryServiceSiteId: bpn.id,
      backupServiceSiteId: smd.id,
      travelZone: "A",
      cameraPolicy: "VIDEO",
      ertContact: "ERT Site Demo Jalan Hauling: [nomor darurat site klien]",
      accessRequirements: access,
    },
  });

  const units: {
    code: string;
    family: "PC" | "HD" | "HM" | "D" | "WA" | "GD" | "ELECTRIC_DRIVE";
    model: string;
    site: string;
    crit: "A" | "B" | "C";
    end: string;
    hm: number;
  }[] = [
    { code: "EX-05", family: "PC", model: "PC2000", site: pitUtara.id, crit: "A", end: "2028-03-31", hm: 6120 },
    { code: "EX-12", family: "PC", model: "PC1250", site: pitUtara.id, crit: "A", end: "2028-06-30", hm: 4870 },
    { code: "DT-101", family: "HD", model: "HD785", site: pitUtara.id, crit: "A", end: "2027-12-31", hm: 9310 },
    { code: "ET-01", family: "ELECTRIC_DRIVE", model: "830E", site: pitUtara.id, crit: "A", end: "2028-12-31", hm: 3205 },
    { code: "DT-205", family: "HM", model: "HM400", site: pitSelatan.id, crit: "B", end: "2027-08-31", hm: 7740 },
    { code: "DZ-03", family: "D", model: "D375A", site: pitSelatan.id, crit: "B", end: "2027-10-31", hm: 8015 },
    { code: "WL-02", family: "WA", model: "WA600", site: hauling.id, crit: "B", end: "2028-04-30", hm: 5530 },
    { code: "GR-01", family: "GD", model: "GD825A", site: hauling.id, crit: "C", end: "2026-09-30", hm: 11080 },
  ];

  for (const [i, u] of units.entries()) {
    const end = new Date(`${u.end}T00:00:00Z`);
    await prisma.unit.create({
      data: {
        clientSiteId: u.site,
        unitCode: u.code,
        modelFamily: u.family,
        model: u.model,
        serialNo: `DEMO-${u.model}-${String(i + 1).padStart(4, "0")}`,
        year: addYears(u.end, -3).getUTCFullYear(),
        hourMeter: u.hm,
        criticality: u.crit,
        qrToken: qrToken(),
        warranties: {
          create: {
            warrantyNo: `GP-DEMO-${String(i + 1).padStart(4, "0")}`,
            startDate: addYears(u.end, -3),
            endDate: end,
            source: "SALES_IMPORT",
          },
        },
      },
    });
  }

  const user = (data: {
    name: string;
    email: string;
    role: "CLIENT_MECHANIC" | "CLIENT_PIC" | "SPECIALIST" | "TECH_LEAD" | "COORDINATOR" | "SITE_MANAGER" | "SUPER_ADMIN";
    clientId?: string;
    serviceSiteId?: string;
    scopeSiteIds?: string[];
    isPartner?: boolean;
    organization: string;
  }) =>
    prisma.user.create({
      data: { ...data, passwordHash, scopeSiteIds: data.scopeSiteIds ?? [] },
    });

  await user({
    name: "Rudi",
    email: "rudi@demo.test",
    role: "CLIENT_MECHANIC",
    clientId: tdn.id,
    scopeSiteIds: [pitUtara.id],
    organization: "PT Tambang Demo Nusantara (Pit Utara)",
  });
  await user({
    name: "Yusuf",
    email: "yusuf@demo.test",
    role: "CLIENT_MECHANIC",
    clientId: tdn.id,
    scopeSiteIds: [pitSelatan.id],
    isPartner: true,
    organization: "Subkontraktor PT Tambang Demo Nusantara",
  });
  await user({
    name: "Hendra",
    email: "hendra@demo.test",
    role: "CLIENT_PIC",
    clientId: tdn.id,
    scopeSiteIds: [pitUtara.id, pitSelatan.id],
    organization: "PT Tambang Demo Nusantara",
  });
  await user({
    name: "Maya",
    email: "maya@demo.test",
    role: "CLIENT_PIC",
    clientId: kdb.id,
    scopeSiteIds: [hauling.id],
    organization: "PT Kontraktor Demo Borneo",
  });

  const andi = await user({ name: "Andi", email: "andi@demo.test", role: "SPECIALIST", serviceSiteId: bpn.id, organization: bpn.name });
  const sari = await user({ name: "Sari", email: "sari@demo.test", role: "SPECIALIST", serviceSiteId: jkt.id, organization: jkt.name });
  const budi = await user({ name: "Budi", email: "budi@demo.test", role: "SPECIALIST", serviceSiteId: bpn.id, organization: bpn.name });
  const rina = await user({ name: "Rina", email: "rina@demo.test", role: "TECH_LEAD", serviceSiteId: bpn.id, organization: bpn.name });
  await user({ name: "Dewi", email: "dewi@demo.test", role: "COORDINATOR", serviceSiteId: bpn.id, organization: bpn.name });
  await user({ name: "Joko", email: "joko@demo.test", role: "SITE_MANAGER", serviceSiteId: bpn.id, organization: bpn.name });
  await user({ name: "Admin Demo", email: "admin@demo.test", role: "SUPER_ADMIN", organization: "HQ" });

  const profile = (userId: string, siteId: string, level: number, no: string) =>
    prisma.mechanicProfile.create({ data: { userId, homeServiceSiteId: siteId, level, employeeNo: no, availability: "AVAILABLE" } });
  await profile(andi.id, bpn.id, 3, "DEMO-BPN-001");
  await profile(sari.id, jkt.id, 3, "DEMO-JKT-001");
  await profile(budi.id, bpn.id, 2, "DEMO-BPN-002");
  await profile(rina.id, bpn.id, 4, "DEMO-BPN-003");

  const validUntil = new Date("2027-12-31T00:00:00Z");
  let certNo = 1;
  const cert = (
    mechanicId: string,
    families: ("PC" | "HD" | "D")[],
    systems: ("ELECTRICAL" | "HYDRAULIC" | "ENGINE" | "POWERTRAIN" | "UNDERCARRIAGE")[],
    level: number,
    until = validUntil,
  ) =>
    Promise.all(
      families.flatMap((modelFamily) =>
        systems.map((system) =>
          prisma.competency.create({
            data: { mechanicId, modelFamily, system, level, validUntil: until, certificateNo: `CERT-DEMO-${String(certNo++).padStart(3, "0")}` },
          }),
        ),
      ),
    );
  await cert(andi.id, ["PC", "HD"], ["ELECTRICAL", "HYDRAULIC"], 3);
  await cert(sari.id, ["PC", "HD"], ["HYDRAULIC", "ENGINE"], 3);
  await cert(budi.id, ["HD", "D"], ["POWERTRAIN", "UNDERCARRIAGE"], 2);
  // Sertifikat hidrolik Budi sudah kedaluwarsa (untuk AC-07).
  await cert(budi.id, ["HD"], ["HYDRAULIC"], 2, new Date("2026-06-30T00:00:00Z"));

  // Roster on-call contoh untuk minggu berjalan (jam 19:00 sampai 07:00 WITA = 11:00 sampai 23:00 UTC).
  const today = new Date();
  const base = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), 11, 0, 0);
  const day = 24 * 60 * 60 * 1000;
  const rotation = [andi.id, budi.id, andi.id, budi.id, andi.id, budi.id, andi.id];
  for (let i = 0; i < 7; i++) {
    await prisma.onCallShift.create({
      data: { mechanicId: rotation[i], serviceSiteId: bpn.id, startAt: new Date(base + i * day), endAt: new Date(base + i * day + 12 * 60 * 60 * 1000) },
    });
  }

  // Artikel KB awal: isinya placeholder sampai diganti konten dari Technical Lead (Lampiran B).
  const placeholder = "[Konten dari Technical Lead. Artikel ini placeholder dari data demo.]";
  const articles: { title: string; modelFamily: "PC" | "HD"; system: "HYDRAULIC" | "ELECTRICAL" | "ENGINE" | "BRAKE_STEERING" }[] = [
    { title: "PC: gerakan hidrolik lambat", modelFamily: "PC", system: "HYDRAULIC" },
    { title: "PC: konektor sensor longgar atau korosi", modelFamily: "PC", system: "ELECTRICAL" },
    { title: "HD: engine overheat", modelFamily: "HD", system: "ENGINE" },
    { title: "HD: rem parkir tidak lepas", modelFamily: "HD", system: "BRAKE_STEERING" },
  ];
  for (const a of articles) {
    await prisma.kbArticle.create({
      data: {
        ...a,
        faultCodes: [],
        symptoms: placeholder,
        steps: placeholder,
        safetyNotes: placeholder,
        status: "PUBLISHED",
        isPlaceholder: true,
        authorId: rina.id,
        reviewerId: rina.id,
        sourceCaseIds: [],
        publishedAt: new Date(),
      },
    });
  }
}
