"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { DISPATCH_STATUS_LABEL } from "@mecsher/domain";
import p from "@/components/common/page.module.css";
import { Empty, ErrorBox, Loading, PageHead, PriorityTag, ui } from "@/components/ui";
import { api } from "@/lib/api";
import type { DispatchRow } from "@/lib/dispatch";
import { dateTime } from "@/lib/format";

/** Mode Lapangan: daftar kunjungan on-site yang melibatkan saya. */
export default function FieldList() {
  const q = useQuery({ queryKey: ["dispatches", "mine"], queryFn: () => api.get<DispatchRow[]>("/dispatches?open=true"), refetchInterval: 30_000 });
  return (
    <>
      <PageHead title="Mode lapangan" sub="Kunjungan on-site Anda: checklist kesiapan, check-in, JSA/LOTO, foto, test run, dan berita acara." />
      {q.isLoading && <Loading />}
      {q.isError && <ErrorBox error={q.error} onRetry={() => void q.refetch()} />}
      {q.data?.length === 0 && <Empty title="Tidak ada kunjungan aktif">Kunjungan muncul di sini setelah coordinator menetapkan Anda di tim dispatch.</Empty>}
      <ul className={p.rows}>
        {q.data?.map((d) => (
          <li key={d.id}>
            <Link href={`/mekanik/lapangan/${d.id}`} className={p.rowCard}>
              <div className={p.rowPrio}>
                <PriorityTag priority={d.case.priority} short />
                <span className={ui.small}>Zona {d.travelZone}</span>
              </div>
              <div className={p.rowMain}>
                <p className={p.rowTitle}>
                  {d.unit} · {d.site}
                </p>
                <p className={p.rowSub}>
                  {d.case.caseNo} · Tim: {d.members.map((m) => m.name + (m.isLead ? " (pemimpin)" : "")).join(", ") || "belum ditetapkan"}
                </p>
                <div className={p.rowTags}>
                  <span className={`${ui.tag} ${ui.statusAction}`}>{DISPATCH_STATUS_LABEL[d.status]}</span>
                </div>
              </div>
              <div className={p.rowSide}>
                <span className={ui.small}>{d.scheduledAt ? `Berangkat ${dateTime(d.scheduledAt)}` : "Belum dijadwalkan"}</span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
