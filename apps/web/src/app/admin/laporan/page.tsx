"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { PRIORITY_LABEL } from "@mecsher/domain";
import p from "@/components/common/page.module.css";
import { ErrorBox, Field, Loading, PageHead, ui } from "@/components/ui";
import { api } from "@/lib/api";
import { duration } from "@/lib/format";
import { mins, pct, type Summary } from "@/lib/report";

/** KPI prototype (DRD Bagian 21). Semua angka dihitung dari kasus di sistem untuk cakupan peran Anda. */
export default function Reports() {
  const [days, setDays] = useState("30");
  const q = useQuery({ queryKey: ["summary", days], queryFn: () => api.get<Summary>(`/reports/summary?days=${days}`) });
  const max = Math.max(1, ...(q.data?.downtimeByUnit.map((d) => d.minutes) ?? [1]));
  return (
    <>
      <PageHead title="Laporan" sub="Ringkasan kinerja layanan dari data kasus. Bila belum ada kasus selesai, nilai ditampilkan sebagai belum ada data.">
        <Field label="Periode" htmlFor="r-days">
          <select id="r-days" className={ui.select} value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="7">7 hari</option>
            <option value="30">30 hari</option>
            <option value="90">90 hari</option>
            <option value="365">365 hari</option>
          </select>
        </Field>
        <button type="button" className={ui.secondary} onClick={() => window.print()}>
          Cetak
        </button>
      </PageHead>
      {q.isLoading && <Loading />}
      {q.isError && <ErrorBox error={q.error} onRetry={() => void q.refetch()} />}
      {q.data && (
        <>
          <div className={p.stats}>
            <div className={p.stat}>
              <span>Total kasus</span>
              <strong>{q.data.total}</strong>
            </div>
            <div className={p.stat}>
              <span>Terbuka</span>
              <strong>{q.data.open}</strong>
            </div>
            <div className={p.stat}>
              <span>Ditutup</span>
              <strong>{q.data.closed}</strong>
            </div>
            <div className={p.stat}>
              <span>Kepatuhan SLA penerimaan</span>
              <strong style={{ fontSize: q.data.slaCompliance == null ? 15 : undefined }}>{pct(q.data.slaCompliance)}</strong>
            </div>
          </div>
          <div className={p.twoCol}>
            <section className={ui.card}>
              <div className={ui.band}>Kinerja</div>
              <dl className={ui.facts}>
                <dt>Selesai tanpa kunjungan</dt>
                <dd>{pct(q.data.remoteResolutionRate)}</dd>
                <dt>Median waktu penerimaan</dt>
                <dd>{mins(q.data.medianAcceptMinutes)}</dd>
                <dt>Median respons pertama</dt>
                <dd>{mins(q.data.medianFirstResponseMinutes)}</dd>
                <dt>Median MTTR</dt>
                <dd>{mins(q.data.medianMttrMinutes)}</dd>
                <dt>Kasus dibuka kembali</dt>
                <dd>{pct(q.data.reopenRate)}</dd>
                <dt>Rata-rata rating klien</dt>
                <dd>{q.data.avgRating == null ? "belum ada data" : `${q.data.avgRating.toFixed(1)} dari 5`}</dd>
                <dt>Timer SLA terukur</dt>
                <dd>{q.data.slaMeasured}</dd>
              </dl>
            </section>
            <section className={ui.card}>
              <div className={ui.band}>Per prioritas</div>
              <dl className={ui.facts}>
                {q.data.byPriority.map((b) => (
                  <div key={b.priority} style={{ display: "contents" }}>
                    <dt>{PRIORITY_LABEL[b.priority]}</dt>
                    <dd className={ui.mono}>{b.count}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
          <section className={ui.card} style={{ marginTop: 16 }}>
            <div className={ui.band}>Downtime per unit</div>
            {q.data.downtimeByUnit.length === 0 ? (
              <p className={ui.small}>Belum ada downtime tercatat di periode ini.</p>
            ) : (
              <ul className={ui.stack}>
                {q.data.downtimeByUnit.map((d) => (
                  <li key={d.unit}>
                    <div className={ui.row} style={{ justifyContent: "space-between" }}>
                      <strong style={{ fontWeight: 600 }}>{d.unit}</strong>
                      <span className={ui.small}>
                        {duration(d.minutes)} · {d.cases} kasus
                      </span>
                    </div>
                    <div className={p.bar} aria-hidden>
                      <span style={{ width: `${(d.minutes / max) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </>
  );
}
