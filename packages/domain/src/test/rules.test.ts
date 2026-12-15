import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addServiceMinutes,
  canTransition,
  computePriority,
  isPriorityRaise,
  warrantyActive,
} from "../index";

test("matriks prioritas 8.1", () => {
  assert.equal(computePriority("STOP", "A", false).priority, "P1");
  assert.equal(computePriority("STOP", "C", false).priority, "P2");
  assert.equal(computePriority("DERATE", "A", false).priority, "P2");
  assert.equal(computePriority("RUNNING", "C", false).priority, "P4");
  assert.equal(computePriority("CONSULT", "A", false).priority, "P4");
});

test("bendera keselamatan selalu P1", () => {
  assert.equal(computePriority("RUNNING", "C", true).priority, "P1");
});

test("naik dan turun prioritas", () => {
  assert.equal(isPriorityRaise("P3", "P1"), true);
  assert.equal(isPriorityRaise("P1", "P3"), false);
});

test("transisi status kasus mengikuti 9.3", () => {
  assert.equal(canTransition("NEW", "AWAITING_SPECIALIST"), true);
  assert.equal(canTransition("CLOSED", "REMOTE_ACTIVE"), false);
  assert.equal(canTransition("AWAITING_CONFIRMATION", "CLOSED"), true);
});

test("Garansi Plus: tanggal dan batas HM", () => {
  const w = { startDate: "2024-04-01", endDate: "2028-03-31", hmLimit: null };
  assert.equal(warrantyActive(w, 5000, new Date("2026-12-15T00:00:00Z")), true);
  assert.equal(warrantyActive({ ...w, endDate: "2026-09-30" }, 5000, new Date("2026-12-15T00:00:00Z")), false);
  assert.equal(warrantyActive({ ...w, hmLimit: 4000 }, 5000, new Date("2026-12-15T00:00:00Z")), false);
});

test("SLA 24/7 berjalan terus dan dipercepat faktor demo", () => {
  const start = new Date("2026-12-15T02:00:00Z");
  const due = addServiceMinutes(start, 5, { timeZone: "Asia/Makassar", aroundTheClock: true, scale: 10 });
  assert.equal(due.getTime() - start.getTime(), 30_000);
});

test("SLA jam kerja berhenti di luar 07:00 sampai 19:00 waktu site", () => {
  // 18:50 WITA = 10:50 UTC. 30 menit SLA: 10 menit hari ini, 20 menit besok mulai 07:00 WITA.
  const start = new Date("2026-12-15T10:50:00Z");
  const due = addServiceMinutes(start, 30, { timeZone: "Asia/Makassar", aroundTheClock: false });
  assert.equal(due.toISOString(), "2026-12-15T23:20:00.000Z");
});
