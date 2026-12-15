"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { DISPATCH_STATUS_LABEL, READINESS_LABEL, readinessKeys, type DispatchStatus } from "@mecsher/domain";
import { ErrorBox, Field, Glyph, Loading, Notice, PageHead, PriorityTag, ui } from "@/components/ui";
import { api, compressImage, errorText, fileUrl, upload } from "@/lib/api";
import { ACCESS_LABEL, type DispatchField } from "@/lib/dispatch";
import { dateTime } from "@/lib/format";
import { useSocketEvent } from "@/lib/socket";
import s from "@/components/case/case.module.css";

const FLOW: { status: DispatchStatus[]; label: string }[] = [
  { status: ["APPROVED", "PREPARING"], label: "Persiapan" },
  { status: ["EN_ROUTE"], label: "Perjalanan" },
  { status: ["ON_SITE"], label: "Check-in, JSA, LOTO" },
  { status: ["WORKING", "WAITING"], label: "Pengerjaan" },
  { status: ["TEST_RUN"], label: "Test run" },
  { status: ["COMPLETED"], label: "Berita acara" },
];

const PHOTO_KIND = { BEFORE: "Sebelum", AFTER: "Sesudah", PART: "Part", OTHER: "Lainnya" } as const;

export default function FieldMode() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["dispatch", id], queryFn: () => api.get<DispatchField>(`/dispatches/${id}`) });
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  useSocketEvent<{ dispatchId: string }>("dispatch.status_changed", (p) => {
    if (p.dispatchId === id) void q.refetch();
  });
  const act = useMutation({
    mutationFn: ({ action, body }: { action: string; body?: unknown }) => api.post<{ distanceM?: number | null }>(`/dispatches/${id}/${action}`, body ?? {}),
    onMutate: () => setError(""),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["dispatch", id] });
      void qc.invalidateQueries({ queryKey: ["dispatches"] });
    },
    onError: (e) => setError(errorText(e)),
  });

  if (q.isLoading) return <Loading label="Memuat kunjungan" />;
  if (q.isError || !q.data) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const d = q.data;
  const tz = d.site.timezone;
  const stage = FLOW.findIndex((f) => f.status.includes(d.status));
  const run = (action: string, body?: unknown) => act.mutate({ action, body });

  function checkIn() {
    if (!("geolocation" in navigator)) return run("actions/check-in", {});
    setInfo("Mengambil lokasi perangkat...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setInfo("");
        run("actions/check-in", { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy });
      },
      () => {
        setInfo("Lokasi tidak tersedia. Check-in tetap dicatat tanpa koordinat.");
        run("actions/check-in", {});
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  return (
    <div style={{ maxWidth: 860 }}>
      <PageHead title={`${d.unit.code} · ${d.site.name}`} sub={`${d.caseNo} · Komatsu ${d.unit.model} · S/N ${d.unit.serialNo}`} back={{ href: "/mekanik/lapangan", label: "Mode lapangan" }}>
        <PriorityTag priority={d.priority} />
      </PageHead>

      <ol className={ui.row} aria-label="Tahap kunjungan" style={{ marginBottom: 18 }}>
        {FLOW.map((f, i) => (
          <li key={f.label} className={`${ui.tag} ${i < stage || d.status === "COMPLETED" ? ui.statusDone : i === stage ? ui.statusAction : ui.status}`} aria-current={i === stage ? "step" : undefined}>
            {i + 1}. {f.label}
          </li>
        ))}
      </ol>

      {error && <Notice tone="danger">{error}</Notice>}
      {info && <Notice>{info}</Notice>}

      <div className={ui.stack} style={{ marginTop: 12 }}>
        <section className={ui.card}>
          <div className={ui.band}>
            <span>{DISPATCH_STATUS_LABEL[d.status]}</span>
            <small>{d.scheduledAt ? `Jadwal ${dateTime(d.scheduledAt, tz)}` : ""}</small>
          </div>

          {(d.status === "PROPOSED" || d.status === "PENDING_APPROVAL") && <p className={ui.small}>Menunggu coordinator menetapkan tim dan jadwal, serta konfirmasi akses dari PIC klien.</p>}

          {(d.status === "APPROVED" || d.status === "PREPARING") && (
            <div className={ui.stack}>
              <p className={ui.label}>Checklist kesiapan (diisi coordinator)</p>
              <ul>
                {readinessKeys.map((k) => (
                  <li key={k} className={ui.check} style={{ minHeight: 32, padding: "4px 0" }}>
                    <span aria-hidden style={{ width: 22, color: d.readiness?.[k] ? "var(--ok)" : "var(--danger)", fontWeight: 700 }}>
                      {d.readiness?.[k] ? "✓" : "!"}
                    </span>
                    {READINESS_LABEL[k]}
                    <span className="sr-only">{d.readiness?.[k] ? "siap" : "belum siap"}</span>
                  </li>
                ))}
              </ul>
              <div className={ui.actionsStart}>
                {d.status === "APPROVED" && (
                  <button type="button" className={`${ui.primary} ${ui.big}`} disabled={act.isPending} onClick={() => run("actions/prepare")}>
                    Mulai persiapan
                  </button>
                )}
                {d.status === "PREPARING" && (
                  <button type="button" className={`${ui.primary} ${ui.big}`} disabled={act.isPending} onClick={() => run("actions/depart")}>
                    Berangkat sekarang
                  </button>
                )}
                <a href={d.mapsUrl} target="_blank" rel="noreferrer" className={`${ui.secondary} ${ui.big}`}>
                  <Glyph name="dispatch" size={20} />
                  Buka peta lokasi
                </a>
              </div>
            </div>
          )}

          {d.status === "EN_ROUTE" && (
            <div className={ui.stack}>
              <p className={ui.small}>Berangkat {dateTime(d.departedAt, tz)}. Check-in saat tiba di lokasi unit. Lokasi perangkat dicatat (radius tidak memblokir di prototype).</p>
              <div className={ui.actionsStart}>
                <button type="button" className={`${ui.primary} ${ui.big}`} disabled={act.isPending} onClick={checkIn}>
                  Check-in di lokasi
                </button>
                <a href={d.mapsUrl} target="_blank" rel="noreferrer" className={`${ui.secondary} ${ui.big}`}>
                  Buka peta
                </a>
              </div>
            </div>
          )}

          {d.status === "ON_SITE" && <StartWork busy={act.isPending} onStart={(b) => run("actions/start-work", b)} arrived={dateTime(d.arrivedAt, tz)} distance={d.checkInDistanceM} />}

          {d.status === "WORKING" && <Working d={d} busy={act.isPending} run={run} />}

          {d.status === "WAITING" && (
            <div className={ui.stack}>
              <p className={ui.small}>Menunggu part atau persetujuan pekerjaan tambahan dari coordinator.</p>
              <div>
                <button type="button" className={ui.primary} disabled={act.isPending} onClick={() => run("actions/resume-work")}>
                  Lanjutkan pengerjaan
                </button>
              </div>
            </div>
          )}

          {d.status === "TEST_RUN" && (
            <div className={ui.stack}>
              <Notice tone="ok">
                <strong>Test run lolos.</strong> {d.testRunNotes}
              </Notice>
              <p className={ui.small}>Isi diagnosis dengan tipe Perbaikan on-site di layar kasus. Setelah itu PIC atau mekanik klien menandatangani berita acara untuk menutup kasus.</p>
              <div>
                <Link href={`/mekanik/kasus/${d.caseId}`} className={`${ui.primary} ${ui.big}`}>
                  Isi diagnosis di layar kasus
                </Link>
              </div>
            </div>
          )}

          {d.status === "COMPLETED" && (
            <div className={ui.stack}>
              <Notice tone="ok">Berita acara ditandatangani {dateTime(d.completedAt, tz)}. Kasus ditutup.</Notice>
              <div>
                <Link href={`/laporan/${d.caseId}`} className={ui.secondary}>
                  Laporan layanan
                </Link>
              </div>
            </div>
          )}
        </section>

        <section className={ui.card}>
          <div className={ui.cardHead}>
            <h2>Info site dan tim</h2>
            <Link href={`/mekanik/kasus/${d.caseId}`} className={ui.ghost}>
              Layar kasus
            </Link>
          </div>
          <dl className={ui.facts}>
            <dt>Tim</dt>
            <dd>{d.members.map((m) => `${m.name} (L${m.level}${m.isLead ? ", pemimpin" : ""})`).join(", ")}</dd>
            <dt>Rekomendasi</dt>
            <dd>
              {d.recommendation.notes} ({d.recommendation.by})
            </dd>
            {d.recommendation.tools && (
              <>
                <dt>Tools</dt>
                <dd>{d.recommendation.tools}</dd>
              </>
            )}
            {d.recommendation.parts && (
              <>
                <dt>Part</dt>
                <dd>{d.recommendation.parts}</dd>
              </>
            )}
            {Object.entries(d.site.accessRequirements)
              .filter(([, v]) => v)
              .map(([k, v]) => (
              <div key={k} style={{ display: "contents" }}>
                <dt>{ACCESS_LABEL[k] ?? k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
            {d.accessInfo && (
              <>
                <dt>Akses dari PIC</dt>
                <dd>{Object.values(d.accessInfo).filter(Boolean).join(" · ")}</dd>
              </>
            )}
            <dt>Kontak ERT</dt>
            <dd>{d.site.ertContact}</dd>
          </dl>
        </section>

        {d.photos.length > 0 && (
          <section className={ui.card}>
            <div className={ui.cardHead}>
              <h2>Foto pekerjaan</h2>
            </div>
            <div className={s.thumbs}>
              {d.photos.map((ph) => (
                <a key={ph.id} href={fileUrl(ph.url)} target="_blank" rel="noreferrer" aria-label={`Foto ${PHOTO_KIND[ph.kind]}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- uploads served by the API */}
                  <img src={fileUrl(ph.url)} alt="" width={84} height={84} loading="lazy" />
                </a>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

function StartWork({ busy, onStart, arrived, distance }: { busy: boolean; onStart: (b: { jsa: true; ptw: true; loto: true }) => void; arrived: string; distance: number | null }) {
  const [c, setC] = useState({ jsa: false, ptw: false, loto: false });
  return (
    <div className={ui.stack}>
      <p className={ui.small}>
        Tiba {arrived}
        {distance != null ? `, ${Math.round(distance)} m dari titik site` : ""}. Konfirmasi prosedur K3 site klien sebelum mulai bekerja.
      </p>
      <label className={ui.check}>
        <input type="checkbox" checked={c.jsa} onChange={(e) => setC({ ...c, jsa: e.target.checked })} />
        JSA sudah dibahas bersama pendamping site
      </label>
      <label className={ui.check}>
        <input type="checkbox" checked={c.ptw} onChange={(e) => setC({ ...c, ptw: e.target.checked })} />
        Izin kerja (PTW) berlaku
      </label>
      <label className={ui.check}>
        <input type="checkbox" checked={c.loto} onChange={(e) => setC({ ...c, loto: e.target.checked })} />
        LOTO terpasang sesuai prosedur klien
      </label>
      <div>
        <button type="button" className={`${ui.primary} ${ui.big}`} disabled={busy || !c.jsa || !c.ptw || !c.loto} onClick={() => onStart({ jsa: true, ptw: true, loto: true })}>
          Mulai pengerjaan
        </button>
      </div>
    </div>
  );
}

function Working({ d, busy, run }: { d: DispatchField; busy: boolean; run: (action: string, body?: unknown) => void }) {
  const [kind, setKind] = useState<keyof typeof PHOTO_KIND>("BEFORE");
  const [uploading, setUploading] = useState(false);
  const [photoErr, setPhotoErr] = useState("");
  const [work, setWork] = useState({ description: "", parts: "", extraDowntimeHours: "1" });
  const [test, setTest] = useState<{ passed: boolean | null; notes: string }>({ passed: null, notes: "" });

  async function addPhoto(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setPhotoErr("");
    try {
      const up = await upload(await compressImage(file), file.name);
      run("photos", { attachmentId: up.id, kind });
    } catch (e) {
      setPhotoErr(errorText(e));
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className={ui.stack}>
      <div className={ui.cardFlat}>
        <div className={ui.stack}>
          <h3 style={{ fontWeight: 600, fontSize: 15 }}>Foto sebelum dan sesudah</h3>
          <div className={ui.row}>
            <Field label="Jenis foto" htmlFor="ph-kind">
              <select id="ph-kind" className={ui.select} value={kind} onChange={(e) => setKind(e.target.value as keyof typeof PHOTO_KIND)}>
                {Object.entries(PHOTO_KIND).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <label className={ui.secondary} style={{ alignSelf: "flex-end" }}>
              <Glyph name="camera" size={18} />
              {uploading ? "Mengunggah..." : "Ambil foto"}
              <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => void addPhoto(e.target.files?.[0])} />
            </label>
          </div>
          {photoErr && <p className={ui.error}>{photoErr}</p>}
          <p className={ui.hint}>{d.photos.length} foto tersimpan.</p>
        </div>
      </div>

      <form
        className={ui.cardFlat}
        onSubmit={(e) => {
          e.preventDefault();
          if (!work.description.trim()) return;
          run("additional-work", { ...work, extraDowntimeHours: Number(work.extraDowntimeHours.replace(",", ".")) });
          setWork({ description: "", parts: "", extraDowntimeHours: "1" });
        }}
      >
        <div className={ui.stack}>
          <h3 style={{ fontWeight: 600, fontSize: 15 }}>Pekerjaan tambahan (AP-09)</h3>
          <p className={ui.hint}>Temuan di luar rencana. Coordinator menyetujui part dan waktu, PIC diberi tahu perkiraan downtime tambahan.</p>
          <Field label="Deskripsi" htmlFor="aw-desc">
            <textarea id="aw-desc" className={ui.textarea} rows={2} value={work.description} onChange={(e) => setWork({ ...work, description: e.target.value })} />
          </Field>
          <div className={ui.grid2}>
            <Field label="Part" htmlFor="aw-parts">
              <input id="aw-parts" className={ui.input} value={work.parts} onChange={(e) => setWork({ ...work, parts: e.target.value })} />
            </Field>
            <Field label="Tambahan downtime (jam)" htmlFor="aw-hours">
              <input id="aw-hours" className={ui.input} inputMode="decimal" value={work.extraDowntimeHours} onChange={(e) => setWork({ ...work, extraDowntimeHours: e.target.value })} />
            </Field>
          </div>
          <div>
            <button type="submit" className={ui.secondary} disabled={busy || !work.description.trim()}>
              Ajukan pekerjaan tambahan
            </button>
          </div>
          {d.additionalWork.length > 0 && (
            <ul className={s.list}>
              {d.additionalWork.map((w) => (
                <li key={w.id} className={s.listItem}>
                  {w.description} · {w.status === "PENDING" ? "menunggu" : w.status === "APPROVED" ? "disetujui" : "ditolak"}
                </li>
              ))}
            </ul>
          )}
        </div>
      </form>

      <form
        className={ui.cardFlat}
        onSubmit={(e) => {
          e.preventDefault();
          if (test.passed === null || !test.notes.trim()) return;
          run("actions/test-run", { passed: test.passed, notes: test.notes });
        }}
      >
        <div className={ui.stack}>
          <h3 style={{ fontWeight: 600, fontSize: 15 }}>Test run</h3>
          <div className={ui.choices} role="radiogroup" aria-label="Hasil test run">
            <button type="button" role="radio" aria-checked={test.passed === true} className={ui.choice} onClick={() => setTest({ ...test, passed: true })}>
              <strong>Lolos</strong>
              <span>Unit beroperasi normal</span>
            </button>
            <button type="button" role="radio" aria-checked={test.passed === false} className={ui.choice} onClick={() => setTest({ ...test, passed: false })}>
              <strong>Gagal</strong>
              <span>Kembali ke pengerjaan</span>
            </button>
          </div>
          <Field label="Catatan test run" htmlFor="tr-notes">
            <textarea id="tr-notes" className={ui.textarea} rows={2} value={test.notes} onChange={(e) => setTest({ ...test, notes: e.target.value })} placeholder="Contoh: siklus boom 5 kali, tekanan normal" />
          </Field>
          <div>
            <button type="submit" className={ui.primary} disabled={busy || test.passed === null || !test.notes.trim()}>
              Simpan hasil test run
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
