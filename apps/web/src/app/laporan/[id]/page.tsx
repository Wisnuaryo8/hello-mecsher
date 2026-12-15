"use client";

import { useQuery } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { useParams } from "next/navigation";
import { MODEL_FAMILY_LABEL, PRIORITY_LABEL, SYSTEM_LABEL, UNIT_STATUS_LABEL } from "@mecsher/domain";
import { ErrorBox, Loading, ui } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { dateTime, duration, number } from "@/lib/format";
import { casePath, useMe } from "@/lib/session";
import type { CaseDetail } from "@/lib/types";
import s from "./report.module.css";

type Report = CaseDetail & { breakdownStartedAt: string; downtimeMinutes: number; signature: string | null; signerName: string | null; signedAt: string | null; generatedAt: string };

/** Laporan layanan siap cetak (FR-K-12): ringkasan kasus, diagnosis, tindakan, downtime, dan tanda tangan. */
export default function ServiceReport() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const q = useQuery({ queryKey: ["service-report", id], queryFn: () => api.get<Report>(`/cases/${id}/service-report`), enabled: !!me.data });

  if (me.isLoading || q.isLoading) return <Loading label="Menyiapkan laporan" />;
  if (me.data === null)
    return (
      <main className={s.page}>
        <p className={ui.dialogText}>Masuk dulu untuk membuka laporan ini.</p>
        <Link className={ui.primary} href={`/login?next=/laporan/${id}`}>
          Masuk
        </Link>
      </main>
    );
  if (q.isError || !q.data)
    return (
      <main className={s.page}>
        <ErrorBox error={q.error instanceof ApiError && q.error.status === 409 ? new Error("Laporan layanan tersedia setelah perbaikan selesai.") : q.error} onRetry={() => void q.refetch()} />
      </main>
    );

  const r = q.data;
  const tz = r.clientSite.timezone;
  const back = me.data ? casePath(me.data.role, r.id) : "/";
  const done = r.steps.filter((st) => st.status === "DONE");

  return (
    <main className={s.page}>
      <div className={s.bar}>
        <Link href={back} className={ui.secondary}>
          Kembali ke kasus
        </Link>
        <button type="button" className={ui.primary} onClick={() => window.print()}>
          Cetak atau simpan PDF
        </button>
      </div>

      <header className={s.head}>
        <div>
          <Image src="/images/ut-logo.webp" alt="United Tractors" width={180} height={36} priority />
          <h1>Laporan layanan</h1>
          <p className={ui.small}>Hello MecSher · dukungan breakdown unit Komatsu bergaransi Plus</p>
        </div>
        <div className={s.meta}>
          <strong>{r.caseNo}</strong>
          Dibuat {dateTime(r.generatedAt, tz)}
          <br />
          {PRIORITY_LABEL[r.priority]}
        </div>
      </header>

      <section className={s.section}>
        <h2>Unit dan lokasi</h2>
        <dl className={s.grid}>
          <div>
            <dt>Unit</dt>
            <dd>
              {r.unit.unitCode} · Komatsu {r.unit.model}
            </dd>
          </div>
          <div>
            <dt>Nomor seri</dt>
            <dd>{r.unit.serialNo}</dd>
          </div>
          <div>
            <dt>Model family</dt>
            <dd>{MODEL_FAMILY_LABEL[r.unit.modelFamily]}</dd>
          </div>
          <div>
            <dt>Hour meter saat lapor</dt>
            <dd>{number(r.hourMeter)}</dd>
          </div>
          <div>
            <dt>Klien</dt>
            <dd>{r.client.name}</dd>
          </div>
          <div>
            <dt>Site</dt>
            <dd>{r.clientSite.name}</dd>
          </div>
          <div>
            <dt>Garansi Plus</dt>
            <dd>{r.warrantyLabel}</dd>
          </div>
          <div>
            <dt>Service site</dt>
            <dd>{r.serviceSite.name}</dd>
          </div>
        </dl>
      </section>

      <section className={s.section}>
        <h2>Laporan kerusakan</h2>
        <dl className={s.grid}>
          <div>
            <dt>Status unit</dt>
            <dd>{UNIT_STATUS_LABEL[r.unitStatus]}</dd>
          </div>
          <div>
            <dt>Sistem</dt>
            <dd>{SYSTEM_LABEL[r.symptomCategory]}</dd>
          </div>
          <div>
            <dt>Dilaporkan</dt>
            <dd>
              {dateTime(r.createdAt, tz)}
              {r.reporter ? ` oleh ${r.reporter.name}` : ""}
            </dd>
          </div>
          <div>
            <dt>Kode error</dt>
            <dd>{r.faultCodes.join(", ") || "-"}</dd>
          </div>
        </dl>
        <p className={s.text}>{r.symptomText}</p>
      </section>

      <section className={s.section}>
        <h2>Diagnosis dan tindakan</h2>
        {r.diagnosis ? (
          <dl className={s.grid}>
            <div>
              <dt>Tipe penyelesaian</dt>
              <dd>{r.diagnosis.resolutionLabel}</dd>
            </div>
            <div>
              <dt>Spesialis</dt>
              <dd>{r.specialist ? `${r.specialist.name} (L${r.specialist.level})` : "-"}</dd>
            </div>
            <div>
              <dt>Sistem penyebab</dt>
              <dd>{r.diagnosis.rootCauseSystem ? SYSTEM_LABEL[r.diagnosis.rootCauseSystem] : "-"}</dd>
            </div>
            <div>
              <dt>Komponen</dt>
              <dd>{r.diagnosis.rootCauseComponent ?? "-"}</dd>
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
              <dt>Akar masalah</dt>
              <dd>{r.diagnosis.rootCause ?? "-"}</dd>
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
              <dt>Tindakan</dt>
              <dd>{r.diagnosis.action ?? "-"}</dd>
            </div>
            <div>
              <dt>Part digunakan</dt>
              <dd>{r.diagnosis.partsUsed || "-"}</dd>
            </div>
            <div>
              <dt>Part direkomendasikan</dt>
              <dd>{r.diagnosis.partsRecommended || "-"}</dd>
            </div>
          </dl>
        ) : (
          <p className={s.text}>Diagnosis belum diisi.</p>
        )}
        {done.length > 0 && (
          <>
            <h2 style={{ marginTop: 14 }}>Langkah terpandu yang dikerjakan</h2>
            <ol className={s.steps}>
              {done.map((st) => (
                <li key={st.id}>
                  {st.instruction}
                  {st.clientResult ? ` Hasil: ${st.clientResult}` : ""}
                </li>
              ))}
            </ol>
          </>
        )}
        {r.dispatch && (
          <p className={s.text} style={{ marginTop: 10 }}>
            Kunjungan on-site oleh {r.dispatch.members.map((m) => m.name).join(", ")}
            {r.dispatch.arrivedAt ? `, tiba ${dateTime(r.dispatch.arrivedAt, tz)}` : ""}
            {r.dispatch.testRunPassed ? ". Test run lolos." : "."}
          </p>
        )}
      </section>

      <section className={s.section}>
        <h2>Waktu dan downtime</h2>
        <dl className={s.grid}>
          <div>
            <dt>Unit mulai breakdown</dt>
            <dd>{dateTime(r.breakdownStartedAt, tz)}</dd>
          </div>
          <div>
            <dt>Respons pertama spesialis</dt>
            <dd>{dateTime(r.firstResponseAt, tz)}</dd>
          </div>
          <div>
            <dt>Perbaikan selesai</dt>
            <dd>{dateTime(r.resolvedAt, tz)}</dd>
          </div>
          <div>
            <dt>Ready for use (RFU)</dt>
            <dd>{dateTime(r.rfuAt, tz)}</dd>
          </div>
          <div>
            <dt>Total downtime</dt>
            <dd>{duration(r.downtimeMinutes)}</dd>
          </div>
          <div>
            <dt>Rating klien</dt>
            <dd>{r.rating ? `${r.rating} dari 5` : "-"}</dd>
          </div>
        </dl>
      </section>

      <div className={s.sign}>
        <div className={s.signBox}>
          {r.signature && (
            // eslint-disable-next-line @next/next/no-img-element -- signature is a data URL captured on the canvas
            <img src={r.signature} alt={`Tanda tangan ${r.signerName ?? "klien"}`} width={360} height={80} />
          )}
          <strong>{r.signerName ?? "Belum ditandatangani"}</strong>
          <br />
          Pihak klien{r.signedAt ? `, ${dateTime(r.signedAt, tz)}` : ""}
        </div>
        <div className={s.signBox}>
          <div style={{ height: 80 }} />
          <strong>{r.specialist?.name ?? "-"}</strong>
          <br />
          Spesialis penanggung jawab
        </div>
      </div>

      <p className={s.foot}>Layanan diberikan tanpa biaya untuk unit dengan Garansi Plus aktif. Dokumen ini dibuat otomatis dari catatan kasus di Hello MecSher.</p>
    </main>
  );
}
