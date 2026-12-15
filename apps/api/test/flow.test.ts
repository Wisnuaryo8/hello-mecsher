/**
 * Uji integrasi alur utama terhadap acceptance criteria DRD Lampiran C.
 * Butuh PostgreSQL lokal berjalan (npm run db). Data demo di-reset di awal uji.
 * App diimpor dari hasil build (dist) karena NestJS butuh metadata dekorator.
 */
import "reflect-metadata";
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { resolve } from "node:path";
import { config } from "dotenv";

config({ path: resolve(__dirname, "..", ".env") });
process.env.DEMO_MODE = "true";

type Json = Record<string, any>;

let base = "";
let close: () => Promise<void> = async () => undefined;

class Client {
  cookie = "";
  constructor(readonly email: string) {}

  async req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; data: Json }> {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { "content-type": "application/json", cookie: this.cookie, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0];
    const text = await res.text();
    return { status: res.status, data: text ? (JSON.parse(text) as Json) : {} };
  }

  async ok(method: string, path: string, body?: unknown, headers?: Record<string, string>) {
    const r = await this.req(method, path, body, headers);
    assert.ok(r.status < 300, `${method} ${path} -> ${r.status} ${JSON.stringify(r.data)}`);
    return r.data;
  }

  async login() {
    await this.ok("POST", "/auth/login", { email: this.email, password: process.env.DEMO_PASSWORD ?? "demo1234" });
    return this;
  }
}

const as = async (name: string) => new Client(`${name}@demo.test`).login();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until<T>(fn: () => Promise<T>, check: (v: T) => boolean, ms = 15000) {
  const start = Date.now();
  let last: T = await fn();
  while (!check(last)) {
    if (Date.now() - start > ms) throw new Error(`Timeout menunggu kondisi. Nilai terakhir: ${JSON.stringify(last).slice(0, 400)}`);
    await sleep(400);
    last = await fn();
  }
  return last;
}

async function unitId(c: Client, code: string) {
  const units = (await c.ok("GET", "/units")) as unknown as Json[];
  const u = units.find((x) => x.unitCode === code);
  assert.ok(u, `unit ${code} tidak terlihat oleh ${c.email}`);
  return u.id as string;
}

const report = (unit: string, unitStatus: string, symptomCategory: string, text = "Gejala uji") => ({
  unitId: unit,
  emergency: false,
  unitStatus,
  safetyFlag: false,
  symptomCategory,
  symptomText: text,
  faultCodes: ["E-TEST"],
  hourMeter: 0,
  attachmentIds: [],
});

before(async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { resetDemoData } = await import("../dist/demo/demo-data");
  const prisma = new PrismaClient();
  await resetDemoData(prisma);
  await prisma.$disconnect();

  const { NestFactory } = await import("@nestjs/core");
  const { AppModule } = await import("../dist/app.module");
  const cookieParser = (await import("cookie-parser")).default;
  const app = await NestFactory.create(AppModule, { logger: ["error"] });
  app.setGlobalPrefix("api/v1");
  app.use(cookieParser());
  await app.listen(0);
  const addr = app.getHttpServer().address() as { port: number };
  base = `http://127.0.0.1:${addr.port}/api/v1`;
  close = () => app.close();
});

after(async () => close());

describe("Babak 1: breakdown selesai remote", () => {
  let caseId = "";

  test("AC-01: STOP pada unit kekritisan A jadi P1 dan ditawarkan paralel", async () => {
    const rudi = await as("rudi");
    const c = await rudi.ok("POST", "/cases", report(await unitId(rudi, "EX-05"), "STOP", "HYDRAULIC"), { "idempotency-key": "uji-ac01" });
    caseId = c.id;
    assert.equal(c.priority, "P1");
    assert.equal(c.warrantyCovered, true);
    assert.match(c.warrantyLabel, /Garansi Plus aktif s\.d\. 31-03-2028/);

    const again = await rudi.ok("POST", "/cases", report(await unitId(rudi, "EX-05"), "STOP", "HYDRAULIC"), { "idempotency-key": "uji-ac01" });
    assert.equal(again.id, caseId, "Idempotency-Key yang sama tidak membuat kasus ganda");

    const andi = await as("andi");
    const sari = await as("sari");
    const offersA = (await andi.ok("GET", "/specialist/offers")) as unknown as Json[];
    const offersS = (await sari.ok("GET", "/specialist/offers")) as unknown as Json[];
    assert.ok(offersA.some((o) => o.caseId === caseId));
    assert.ok(offersS.some((o) => o.caseId === caseId));

    await andi.ok("POST", `/cases/${caseId}/actions/accept`);
    const late = await sari.req("POST", `/cases/${caseId}/actions/accept`);
    assert.ok([404, 409].includes(late.status));
    const after = (await sari.ok("GET", "/specialist/offers")) as unknown as Json[];
    assert.ok(!after.some((o) => o.caseId === caseId), "penawaran Sari hilang");
    const detail = await rudi.ok("GET", `/cases/${caseId}`);
    assert.equal(detail.status, "REMOTE_ACTIVE");
    assert.equal(detail.specialist.name, "Andi");
  });

  test("Chat: pesan ganda dicegah clientMsgId, respons pertama tercatat", async () => {
    const andi = await as("andi");
    const rudi = await as("rudi");
    await andi.ok("POST", `/cases/${caseId}/messages`, { clientMsgId: "msg-uji-0001", body: "Tolong foto konektor sensor." });
    await andi.ok("POST", `/cases/${caseId}/messages`, { clientMsgId: "msg-uji-0001", body: "Tolong foto konektor sensor." });
    const list = await rudi.ok("GET", `/cases/${caseId}/messages`);
    assert.equal(list.messages.filter((m: Json) => m.clientMsgId === "msg-uji-0001").length, 1);
    const internal = await rudi.req("GET", `/cases/${caseId}/messages?internal=true`);
    assert.equal(internal.status, 404, "klien tidak melihat catatan internal");
    const d = await andi.ok("GET", `/cases/${caseId}`);
    assert.ok(d.firstResponseAt);
  });

  test("AC-03: langkah kerja fisik ditolak sebelum checklist keselamatan", async () => {
    const andi = await as("andi");
    const rudi = await as("rudi");
    await andi.ok("POST", `/cases/${caseId}/guided-steps`, { instruction: "Ukur tegangan sensor", referenceValue: "4,5 sampai 5,5 V", riskLevel: "MEASURE" });
    const blocked = await andi.req("POST", `/cases/${caseId}/guided-steps`, { instruction: "Lepas konektor", riskLevel: "PHYSICAL" });
    assert.equal(blocked.status, 409);
    assert.match(blocked.data.detail, /checklist keselamatan/i);

    const d = await rudi.ok("GET", `/cases/${caseId}`);
    await rudi.ok("POST", `/guided-steps/${d.steps[0].id}/result`, { result: "4,9 V" });
    const settings = await (await as("admin")).ok("GET", "/admin/settings");
    const items = settings.safety_checklist.items.map((i: Json) => ({ id: i.id, checked: true }));
    const partial = await rudi.req("POST", `/cases/${caseId}/safety-checklists`, { items: items.slice(1) });
    assert.equal(partial.status, 400);
    await rudi.ok("POST", `/cases/${caseId}/safety-checklists`, { items });
    await andi.ok("POST", `/cases/${caseId}/guided-steps`, { instruction: "Lepas dan bersihkan konektor", riskLevel: "PHYSICAL" });
  });

  test("CL-03: TEMP_FIX membuat kasus tindak lanjut P3, lalu RFU menutup kasus", async () => {
    const andi = await as("andi");
    const rudi = await as("rudi");
    await andi.ok("POST", `/cases/${caseId}/actions/resolve`, {
      resolutionType: "TEMP_FIX",
      rootCauseSystem: "ELECTRICAL",
      rootCauseComponent: "Konektor sensor tekanan",
      rootCause: "Korosi pada pin konektor",
      action: "Konektor dibersihkan dan diberi grease",
    });
    const d = await rudi.ok("GET", `/cases/${caseId}`);
    assert.equal(d.status, "AWAITING_CONFIRMATION");
    assert.equal(d.followUps.length, 1);
    const follow = await rudi.ok("GET", `/cases/${d.followUps[0].id}`);
    assert.equal(follow.priority, "P3");
    await rudi.ok("POST", `/cases/${caseId}/actions/confirm-rfu`, { rating: 5, comment: "" });
    const closed = await rudi.ok("GET", `/cases/${caseId}`);
    assert.equal(closed.status, "CLOSED");
    const rep = await rudi.ok("GET", `/cases/${caseId}/service-report`);
    assert.ok(rep.downtimeMinutes >= 0);
  });

  test("CL-04: reopen dalam 7 hari diutamakan ke spesialis yang sama", async () => {
    const rudi = await as("rudi");
    const andi = await as("andi");
    await rudi.ok("POST", `/cases/${caseId}/actions/reopen`, { reason: "Gejala sama muncul lagi" });
    const offers = (await andi.ok("GET", "/specialist/offers")) as unknown as Json[];
    assert.ok(offers.some((o) => o.caseId === caseId), "spesialis sebelumnya ditawari lebih dulu");
    await andi.ok("POST", `/cases/${caseId}/actions/accept`);
    const d = await rudi.ok("GET", `/cases/${caseId}`);
    assert.equal(d.status, "REMOTE_ACTIVE");
    assert.equal(d.reopenCount, 1);
    await andi.ok("POST", `/cases/${caseId}/actions/resolve`, {
      resolutionType: "REMOTE_FIX",
      rootCauseSystem: "ELECTRICAL",
      rootCauseComponent: "Konektor sensor tekanan",
      rootCause: "Konektor diganti",
      action: "Konektor baru dipasang",
    });
    await rudi.ok("POST", `/cases/${caseId}/actions/confirm-rfu`, { rating: 5, comment: "" });
  });
});

describe("Babak 2: eskalasi ke on-site", () => {
  let caseId = "";
  let dispatchId = "";

  test("AC-07: sertifikat kedaluwarsa tidak termasuk kandidat", async () => {
    const rudi = await as("rudi");
    const c = await rudi.ok("POST", "/cases", report(await unitId(rudi, "DT-101"), "DERATE", "HYDRAULIC", "Kebocoran oli di area suspension cylinder"));
    caseId = c.id;
    assert.equal(c.priority, "P2");
    const dewi = await as("dewi");
    const cands = (await dewi.ok("GET", `/cases/${caseId}/candidates`)) as unknown as Json[];
    const budi = cands.find((x) => x.name === "Budi");
    assert.equal(budi?.eligible, false);
    assert.match(budi?.ineligibleReason, /kedaluwarsa/);
  });

  test("AC-04: wajib on-site mengunci langkah fisik dan membuka rekomendasi dengan E1", async () => {
    const dewi = await as("dewi");
    const sari = await as("sari");
    await dewi.ok("POST", `/admin/cases/${caseId}/actions/assign`, { mechanicId: (await sari.ok("GET", "/auth/me")).id });
    const res = await sari.ok("POST", `/cases/${caseId}/guided-steps`, { instruction: "Periksa seal suspension cylinder", riskLevel: "PHYSICAL", mustOnsiteItemId: "stored-energy" });
    assert.equal(res.mustOnsite, true);
    const d = await sari.ok("GET", `/cases/${caseId}`);
    assert.equal(d.permissions.physicalAllowed, false);
    const locked = await sari.req("POST", `/cases/${caseId}/guided-steps`, { instruction: "Buka valve", riskLevel: "PHYSICAL" });
    assert.equal(locked.status, 409);
    const p = await sari.ok("POST", `/cases/${caseId}/dispatches`, { criteria: ["E3"], skills: ["HYDRAULIC"], durationHours: 6, notes: "Seal suspension cylinder bocor" });
    dispatchId = p.id;
    const after = await sari.ok("GET", `/cases/${caseId}`);
    assert.equal(after.status, "ONSITE_PROPOSED");
    assert.ok(after.dispatch.recommendation.criteria.includes("E1"));
  });

  test("AC-05: tim 2 orang site utama tanpa approval; anggota ketiga memicu approval Site Manager", async () => {
    const dewi = await as("dewi");
    const mech = (await dewi.ok("GET", "/admin/mechanics")) as unknown as Json[];
    const id = (n: string) => mech.find((m) => m.name === n)!.id as string;
    const base = { leadId: id("Andi"), scheduledAt: new Date(Date.now() + 3_600_000).toISOString(), readiness: { team: true }, notes: "" };
    const r1 = await dewi.ok("POST", `/dispatches/${dispatchId}/actions/schedule`, { ...base, memberIds: [id("Andi"), id("Budi")] });
    assert.equal(r1.needsSiteManager, false);
    const r2 = await dewi.ok("POST", `/dispatches/${dispatchId}/actions/schedule`, { ...base, memberIds: [id("Andi"), id("Budi"), id("Rina")] });
    assert.equal(r2.needsSiteManager, true);
    const joko = await as("joko");
    const inbox = await joko.ok("GET", "/approvals");
    const req = inbox.items.find((i: Json) => i.referenceId === dispatchId && i.status === "PENDING");
    assert.ok(req, "approval muncul di Approval Inbox Site Manager");
    await joko.ok("POST", `/approvals/${req.id}/approve`, { comment: "" });
  });

  test("AP-07 dan siklus dispatch sampai berita acara", async () => {
    const hendra = await as("hendra");
    await hendra.ok("POST", `/dispatches/${dispatchId}/actions/confirm-access`, { induction: "Induksi 08:00 di pos", escort: "Pak Hendra" });
    const d1 = await hendra.ok("GET", `/cases/${caseId}`);
    assert.equal(d1.status, "ONSITE_SCHEDULED");
    const andi = await as("andi");
    await andi.ok("POST", `/dispatches/${dispatchId}/actions/prepare`);
    await andi.ok("POST", `/dispatches/${dispatchId}/actions/depart`);
    await andi.ok("POST", `/dispatches/${dispatchId}/actions/check-in`, { lat: -0.512, lng: 117.153 });
    await andi.ok("POST", `/dispatches/${dispatchId}/actions/start-work`, { jsa: true, ptw: true, loto: true });
    await andi.ok("POST", `/dispatches/${dispatchId}/actions/test-run`, { passed: true, notes: "Tidak ada kebocoran setelah 15 menit" });
    const sari = await as("sari");
    await sari.ok("POST", `/cases/${caseId}/actions/resolve`, {
      resolutionType: "ONSITE_FIX",
      rootCauseSystem: "HYDRAULIC",
      rootCauseComponent: "Seal suspension cylinder",
      rootCause: "Seal aus",
      action: "Seal diganti on-site",
    });
    const png = "data:image/png;base64,iVBORw0KGgo=";
    await hendra.ok("POST", `/cases/${caseId}/actions/sign-report`, { signerName: "Hendra", signature: png, rating: 4, comment: "" });
    const done = await hendra.ok("GET", `/cases/${caseId}`);
    assert.equal(done.status, "CLOSED");
    assert.equal(done.dispatch.status, "COMPLETED");
  });
});

describe("Babak 3 dan 4: pengetahuan, Garansi Plus, isolasi data", () => {
  test("AC-09: penulis tidak bisa mempublikasikan artikelnya sendiri", async () => {
    const andi = await as("andi");
    const a = await andi.ok("POST", "/kb/articles", {
      title: "PC2000: konektor sensor tekanan korosi",
      modelFamily: "PC",
      system: "ELECTRICAL",
      faultCodes: ["E-TEST"],
      symptoms: "Gerakan hidrolik lambat, kode E-TEST muncul",
      steps: "Periksa dan bersihkan konektor",
    });
    const self = await andi.req("POST", `/kb/articles/${a.id}/actions/publish`);
    assert.equal(self.status, 403);
    await andi.ok("POST", `/kb/articles/${a.id}/actions/submit`);
    const rina = await as("rina");
    const inbox = await rina.ok("GET", "/approvals");
    const req = inbox.items.find((i: Json) => i.referenceId === a.id);
    await rina.ok("POST", `/approvals/${req.id}/approve`, { comment: "" });
    const rudi = await as("rudi");
    const c = await rudi.ok("POST", "/cases", report(await unitId(rudi, "EX-12"), "RUNNING", "ELECTRICAL", "Konektor sensor korosi"));
    assert.ok(c.kbSuggestions.some((k: Json) => k.id === a.id), "saran KB (L0) muncul untuk gejala serupa");
  });

  test("AC-02: unit dengan Garansi Plus berakhir tetap dilaporkan dan diberi label", async () => {
    const maya = await as("maya");
    const c = await maya.ok("POST", "/cases", report(await unitId(maya, "GR-01"), "RUNNING", "ENGINE"));
    assert.equal(c.warrantyCovered, false);
    assert.match(c.warrantyLabel, /Di luar cakupan Garansi Plus/);
  });

  test("AC-08: PIC klien lain mendapat 404", async () => {
    const rudi = await as("rudi");
    const mine = (await rudi.ok("GET", "/cases")) as unknown as Json[];
    const maya = await as("maya");
    const r = await maya.req("GET", `/cases/${mine[0].id}`);
    assert.equal(r.status, 404);
    const units = (await maya.ok("GET", "/units")) as unknown as Json[];
    assert.ok(units.every((u) => u.clientSite.name === "Site Demo Jalan Hauling"));
  });
});

describe("Mode demo dan timer SLA", () => {
  test("AC-11: faktor waktu 60x, P1 tanpa penerimaan masuk antrean coordinator", async () => {
    const admin = await as("admin");
    await admin.ok("PUT", "/admin/demo/time-scale", { scale: 60 });
    const andi = await as("andi");
    const sari = await as("sari");
    for (const s of [andi, sari]) {
      const offers = (await s.ok("GET", "/specialist/offers")) as unknown as Json[];
      for (const o of offers) await s.ok("POST", `/cases/${o.caseId}/actions/decline`, { reason: "uji" });
    }
    const rudi = await as("rudi");
    const c = await rudi.ok("POST", "/cases", report(await unitId(rudi, "EX-05"), "STOP", "HYDRAULIC"));
    assert.equal(c.priority, "P1");
    // Target penerimaan P1 5 menit / 60 = 5 detik waktu nyata.
    const d = await until(
      () => rudi.ok("GET", `/cases/${c.id}`),
      (x) => x.status === "COORDINATOR_QUEUE",
      20000,
    );
    assert.equal(d.status, "COORDINATOR_QUEUE");
    const breached = await until(
      () => admin.ok("GET", `/cases/${c.id}`),
      (x) => x.timers.some((t: Json) => t.target === "ACCEPT" && t.breachedAt),
      20000,
    );
    assert.ok(breached);
    await admin.ok("PUT", "/admin/demo/time-scale", { scale: 1 });
  });
});
