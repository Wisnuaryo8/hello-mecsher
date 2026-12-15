"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { PRIORITY_LABEL } from "@mecsher/domain";
import { CaseRows } from "@/components/common/CaseRows";
import p from "@/components/common/page.module.css";
import { ErrorBox, Field, Loading, PageHead, ui } from "@/components/ui";
import { api } from "@/lib/api";
import { duration } from "@/lib/format";
import { mins, pct, type Summary } from "@/lib/report";
import type { CaseSummary } from "@/lib/types";

export default function PicDashboard() {
  const [days, setDays] = useState("30");
  const sum = useQuery({ queryKey: ["summary", days], queryFn: () => api.get<Summary>(`/reports/summary?days=${days}`) });
  const open = useQuery({ queryKey: ["cases", "open"], queryFn: () => api.get<CaseSummary[]>("/cases?open=true") });
  const maxDown = Math.max(1, ...(sum.data?.downtimeByUnit.map((d) => d.minutes) ?? [1]));

  return (
    <>
      <PageHead title="Dashboard armada" sub="Kasus terbuka, downtime per unit, dan waktu perbaikan untuk site Anda.">
        <Field label="Periode" htmlFor="days">
          <select id="days" className={ui.select} value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="7">7 hari</option>
            <option value="30">30 hari</option>
            <option value="90">90 hari</option>
          </select>
        </Field>
      </PageHead>
      {sum.isLoading && <Loading />}
      {sum.isError && <ErrorBox error={sum.error} onRetry={() => void sum.refetch()} />}
      {sum.data && (
        <>
          <div className={p.stats}>
            <div className={p.stat}>
              <span>Kasus terbuka</span>
              <strong>{sum.data.open}</strong>
            </div>
            <div className={p.stat}>
              <span>Kasus {sum.data.days} hari</span>
              <strong>{sum.data.total}</strong>
            </div>
            <div className={p.stat}>
              <span>MTTR median (lapor sampai RFU)</span>
              <strong style={{ fontSize: sum.data.medianMttrMinutes == null ? 15 : undefined }}>{mins(sum.data.medianMttrMinutes)}</strong>
            </div>
            <div className={p.stat}>
              <span>Selesai tanpa kunjungan</span>
              <strong style={{ fontSize: sum.data.remoteResolutionRate == null ? 15 : undefined }}>{pct(sum.data.remoteResolutionRate)}</strong>
            </div>
          </div>
          <div className={p.twoCol}>
            <section className={ui.card}>
              <div className={ui.band}>Downtime per unit</div>
              {sum.data.downtimeByUnit.length === 0 ? (
                <p className={ui.small}>Belum ada downtime tercatat di periode ini.</p>
              ) : (
                <ul className={ui.stack}>
                  {sum.data.downtimeByUnit.map((d) => (
                    <li key={d.unit}>
                      <div className={ui.row} style={{ justifyContent: "space-between" }}>
                        <strong style={{ fontWeight: 600 }}>{d.unit}</strong>
                        <span className={ui.small}>
                          {duration(d.minutes)} · {d.cases} kasus
                        </span>
                      </div>
                      <div className={p.bar} aria-hidden>
                        <span style={{ width: `${(d.minutes / maxDown) * 100}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className={ui.card}>
              <div className={ui.band}>Kasus per prioritas</div>
              <dl className={ui.facts}>
                {sum.data.byPriority.map((b) => (
                  <div key={b.priority} style={{ display: "contents" }}>
                    <dt>{PRIORITY_LABEL[b.priority]}</dt>
                    <dd className={ui.mono}>{b.count}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
        </>
      )}
      <div className={p.sectionHead} style={{ marginTop: 22 }}>
        <h2>Kasus terbuka</h2>
      </div>
      <CaseRows cases={open.data} clientView loading={open.isLoading} error={open.error} hrefFor={(c) => `/klien/kasus/${c.id}`} empty={{ title: "Tidak ada kasus terbuka" }} />
    </>
  );
}
