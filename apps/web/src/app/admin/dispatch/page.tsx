"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { DISPATCH_STATUS_LABEL } from "@mecsher/domain";
import { Empty, ErrorBox, Loading, PageHead, PriorityTag, Tabs, ui } from "@/components/ui";
import { api } from "@/lib/api";
import type { DispatchRow } from "@/lib/dispatch";
import { dateTime } from "@/lib/format";

export default function DispatchList() {
  const [tab, setTab] = useState<"open" | "all">("open");
  const q = useQuery({ queryKey: ["dispatches", tab], queryFn: () => api.get<DispatchRow[]>(`/dispatches${tab === "open" ? "?open=true" : ""}`), refetchInterval: 30_000 });
  return (
    <>
      <PageHead title="Dispatch" sub="Kunjungan on-site: penjadwalan tim, approval Site Manager, konfirmasi akses PIC, dan status perjalanan." />
      <Tabs
        label="Filter dispatch"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "open", label: "Berjalan" },
          { id: "all", label: "Semua" },
        ]}
      />
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} style={{ marginTop: 16 }}>
        {q.isLoading && <Loading />}
        {q.isError && <ErrorBox error={q.error} onRetry={() => void q.refetch()} />}
        {q.data?.length === 0 && <Empty title="Tidak ada dispatch">Rekomendasi on-site dari spesialis muncul di sini untuk dijadwalkan.</Empty>}
        {q.data && q.data.length > 0 && (
          <div className={`${ui.card} ${ui.tableWrap}`} style={{ padding: 8 }}>
            <table className={ui.table}>
              <caption className="sr-only">Daftar dispatch</caption>
              <thead>
                <tr>
                  <th scope="col">Prioritas</th>
                  <th scope="col">Kasus dan unit</th>
                  <th scope="col">Site</th>
                  <th scope="col">Status</th>
                  <th scope="col">Tim</th>
                  <th scope="col">Jadwal</th>
                  <th scope="col">Akses PIC</th>
                </tr>
              </thead>
              <tbody>
                {q.data.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <PriorityTag priority={d.case.priority} short />
                    </td>
                    <td>
                      <Link href={`/admin/dispatch/${d.id}`} className={ui.textLink}>
                        {d.case.caseNo}
                      </Link>
                      <br />
                      {d.unit}
                    </td>
                    <td>
                      {d.site}
                      <br />
                      <span className={ui.muted}>Zona {d.travelZone}</span>
                    </td>
                    <td>
                      <span className={`${ui.tag} ${d.status === "PROPOSED" ? ui.statusAction : ui.status}`}>{DISPATCH_STATUS_LABEL[d.status]}</span>
                      {d.needsSiteManager && !d.siteManagerApprovedAt && (
                        <>
                          <br />
                          <span className={ui.small}>Perlu approval Site Manager{d.emergencyOverride ? " (P1 berangkat dulu)" : ""}</span>
                        </>
                      )}
                    </td>
                    <td>{d.members.map((m) => m.name + (m.isLead ? "*" : "")).join(", ") || <span className={ui.muted}>Belum ditetapkan</span>}</td>
                    <td>{d.scheduledAt ? dateTime(d.scheduledAt) : "-"}</td>
                    <td>{d.accessConfirmedAt ? (d.confirmationMode === "MANUAL" ? "Manual" : "Dikonfirmasi") : d.accessDueAt ? `Menunggu, batas ${dateTime(d.accessDueAt)}` : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className={ui.hint} style={{ padding: "8px 10px" }}>
              * pemimpin tim
            </p>
          </div>
        )}
      </div>
    </>
  );
}
