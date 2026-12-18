"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";
import { DISPATCH_STATUS_LABEL, PRIORITY_RANK, STATUS_LABEL, SYSTEM_LABEL, type Priority } from "@mecsher/domain";
import p from "@/components/common/page.module.css";
import { Empty, ErrorBox, Field, Loading, PageHead, PriorityTag, SlaCountdown, StatusTag, ui, useNow, WarrantyTag } from "@/components/ui";
import { api } from "@/lib/api";
import { relative } from "@/lib/format";
import type { CaseSummary } from "@/lib/types";

type Board = {
  items: CaseSummary[];
  stats: { open: number; P1: number; P2: number; P3: number; P4: number; queue: number; breached: number; onsite: number; outsideWarranty: number };
  timeScale: number;
};
type Filter = "all" | Priority | "queue" | "breached" | "onsite" | "outsideWarranty";

/** Papan kasus live (FR-A-01): urut prioritas lalu sisa SLA, diperbarui real-time tanpa refresh. */
export default function LiveBoard() {
  const q = useQuery({ queryKey: ["board"], queryFn: () => api.get<Board>("/admin/board"), refetchInterval: 20_000 });
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const now = useNow(5000);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (q.data?.items ?? [])
      .filter((c) => {
        if (filter === "all") return true;
        if (filter === "queue") return c.status === "COORDINATOR_QUEUE";
        if (filter === "breached") return c.breached;
        if (filter === "onsite") return !!c.dispatchStatus;
        if (filter === "outsideWarranty") return !c.warrantyCovered;
        return c.priority === filter;
      })
      .filter((c) => !term || `${c.caseNo} ${c.unit.unitCode} ${c.client.name} ${c.clientSite.name} ${c.specialist?.name ?? ""}`.toLowerCase().includes(term))
      .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || (a.sla ? new Date(a.sla.dueAt).getTime() : Infinity) - (b.sla ? new Date(b.sla.dueAt).getTime() : Infinity));
  }, [q.data, filter, search]);

  const st = q.data?.stats;
  // hazard: something is critical at a site. action: the coordinator has work waiting.
  const tiles: { id: Filter; label: string; value: number | undefined; mark?: "hazard" | "action" }[] = [
    { id: "all", label: "Kasus terbuka", value: st?.open },
    { id: "P1", label: "P1 Kritis", value: st?.P1, mark: st?.P1 ? "hazard" : undefined },
    { id: "P2", label: "P2 Tinggi", value: st?.P2 },
    { id: "queue", label: "Antrean coordinator", value: st?.queue, mark: st?.queue ? "action" : undefined },
    { id: "breached", label: "SLA terlewat", value: st?.breached, mark: st?.breached ? "hazard" : undefined },
    { id: "onsite", label: "Dispatch berjalan", value: st?.onsite },
    { id: "outsideWarranty", label: "Di luar Garansi Plus", value: st?.outsideWarranty },
  ];

  return (
    <>
      <PageHead title="Papan kasus live" sub="Diurutkan prioritas lalu sisa SLA. Baris bergaris kuning-hitam berarti SLA sudah terlewat.">
        {q.data && q.data.timeScale > 1 && <span className={`${ui.tag} ${ui.statusAction}`}>Faktor waktu demo {q.data.timeScale}x</span>}
      </PageHead>
      {q.isLoading && <Loading />}
      {q.isError && <ErrorBox error={q.error} onRetry={() => void q.refetch()} />}
      {q.data && (
        <>
          <div className={p.stats} role="group" aria-label="Filter cepat">
            {tiles.map((t) => (
              <button key={t.id} type="button" className={`${p.stat} ${t.mark === "hazard" ? p.statHazard : t.mark === "action" ? p.statAction : ""}`} aria-pressed={filter === t.id} onClick={() => setFilter(t.id)}>
                <span>{t.label}</span>
                <strong>{t.value ?? 0}</strong>
              </button>
            ))}
          </div>
          <div className={p.toolbar}>
            <div className={p.search}>
              <Field label="Cari" htmlFor="b-q">
                <input id="b-q" className={ui.input} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nomor kasus, unit, klien, site, atau spesialis" />
              </Field>
            </div>
          </div>
          {rows.length === 0 ? (
            <Empty title={q.data.items.length ? "Tidak ada kasus untuk filter ini" : "Tidak ada kasus terbuka"}>Kasus baru muncul otomatis di papan ini.</Empty>
          ) : (
            <div className={`${ui.card} ${ui.tableWrap}`} style={{ padding: 8 }}>
              <table className={ui.table}>
                <caption className="sr-only">Kasus terbuka</caption>
                <thead>
                  <tr>
                    <th scope="col">Prioritas</th>
                    <th scope="col">Kasus dan unit</th>
                    <th scope="col">Klien dan site</th>
                    <th scope="col">Status</th>
                    <th scope="col">Spesialis</th>
                    <th scope="col">Sisa SLA</th>
                    <th scope="col">Garansi Plus</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c) => {
                    const left = c.sla ? new Date(c.sla.dueAt).getTime() - now : null;
                    return (
                      <tr key={c.id} data-sla={c.breached ? "breach" : left !== null && left < 5 * 60_000 && !c.sla?.pausedAt ? "near" : undefined}>
                        <td>
                          <PriorityTag priority={c.priority} short />
                        </td>
                        <td>
                          <Link href={`/admin/kasus/${c.id}`} className={ui.textLink}>
                            {c.caseNo}
                          </Link>
                          <br />
                          {c.unit.unitCode} {c.unit.model} · {SYSTEM_LABEL[c.symptomCategory]}
                        </td>
                        <td>
                          {c.client.name}
                          <br />
                          <span className={ui.muted}>
                            {c.clientSite.name} · {c.clientSite.serviceSite}
                          </span>
                        </td>
                        <td>
                          <StatusTag status={c.status} text={STATUS_LABEL[c.status]} />
                          {c.dispatchStatus && (
                            <>
                              <br />
                              <span className={ui.small}>Dispatch: {DISPATCH_STATUS_LABEL[c.dispatchStatus]}</span>
                            </>
                          )}
                          {c.stopWorkActive && (
                            <>
                              <br />
                              <span className={`${ui.tag} ${ui.hazardTag}`}>Stop work</span>
                            </>
                          )}
                        </td>
                        <td>{c.specialist?.name ?? (c.offers?.length ? `Ditawarkan: ${c.offers.map((o) => o.name).join(", ")}` : <span className={ui.muted}>Belum ada</span>)}</td>
                        <td>
                          {c.sla ? <SlaCountdown sla={c.sla} /> : <span className={ui.muted}>-</span>}
                          <br />
                          <span className={ui.small}>dibuat {relative(c.createdAt)}</span>
                        </td>
                        <td>
                          <WarrantyTag covered={c.warrantyCovered} label={c.warrantyCovered ? "Aktif" : "Di luar cakupan"} />
                          {c.outsideServiceHours && (
                            <>
                              <br />
                              <span className={ui.small}>Di luar jam layanan</span>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}
