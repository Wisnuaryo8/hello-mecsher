"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { CRITICALITY_LABEL, MODEL_FAMILY_LABEL, PRIORITY_LABEL, RESOLUTION_LABEL, STATUS_LABEL, SYSTEM_LABEL, type Priority } from "@mecsher/domain";
import p from "@/components/common/page.module.css";
import { Dialog, Empty, ErrorBox, Field, Loading, PageHead, ui, WarrantyTag } from "@/components/ui";
import { api } from "@/lib/api";
import { dateOnly, number } from "@/lib/format";
import type { CaseSummary, Unit } from "@/lib/types";

export default function UnitsPage() {
  const units = useQuery({ queryKey: ["units"], queryFn: () => api.get<Unit[]>("/units") });
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<Unit | null>(null);
  const term = search.trim().toLowerCase();
  const rows = (units.data ?? []).filter((u) => !term || `${u.unitCode} ${u.model} ${u.serialNo} ${u.clientSite.name}`.toLowerCase().includes(term));

  return (
    <>
      <PageHead title="Unit saya" sub="Unit Komatsu di site Anda, status Garansi Plus, dan riwayat kasus per unit." />
      <div className={p.toolbar}>
        <div className={p.search}>
          <Field label="Cari unit" htmlFor="unit-q">
            <input id="unit-q" className={ui.input} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Kode unit, model, atau nomor seri" />
          </Field>
        </div>
      </div>
      {units.isLoading && <Loading />}
      {units.isError && <ErrorBox error={units.error} onRetry={() => void units.refetch()} />}
      {units.data && rows.length === 0 && <Empty title={term ? "Tidak ada unit yang cocok" : "Belum ada unit"}>Unit didaftarkan oleh Super Admin dari data penjualan.</Empty>}
      {rows.length > 0 && (
        <div className={`${ui.card} ${ui.tableWrap}`}>
          <table className={ui.table}>
            <caption className="sr-only">Daftar unit</caption>
            <thead>
              <tr>
                <th scope="col">Unit</th>
                <th scope="col">Model</th>
                <th scope="col">Site</th>
                <th scope="col">HM</th>
                <th scope="col">Kekritisan</th>
                <th scope="col">Garansi Plus</th>
                <th scope="col">Kasus terbuka</th>
                <th scope="col">
                  <span className="sr-only">Aksi</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong>{u.unitCode}</strong>
                    <br />
                    <span className={ui.muted}>S/N {u.serialNo}</span>
                  </td>
                  <td>
                    Komatsu {u.model}
                    <br />
                    <span className={ui.muted}>{MODEL_FAMILY_LABEL[u.modelFamily]}</span>
                  </td>
                  <td>{u.clientSite.name}</td>
                  <td className={ui.mono}>{number(u.hourMeter)}</td>
                  <td>{CRITICALITY_LABEL[u.criticality]}</td>
                  <td>
                    <WarrantyTag covered={u.warranty.active} label={u.warranty.active ? `Aktif s.d. ${dateOnly(u.warranty.endDate)}` : "Di luar cakupan"} />
                  </td>
                  <td className={ui.mono}>{u.openCases}</td>
                  <td>
                    <div className={ui.row} style={{ flexWrap: "nowrap" }}>
                      <button type="button" className={ui.ghost} onClick={() => setOpen(u)}>
                        Riwayat
                      </button>
                      <Link href={`/klien/lapor?unit=${u.id}`} className={ui.ghost}>
                        Lapor
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <UnitHistory unit={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function UnitHistory({ unit, onClose }: { unit: Unit; onClose: () => void }) {
  const q = useQuery({ queryKey: ["unit-cases", unit.id], queryFn: () => api.get<(CaseSummary & { resolutionType?: string | null })[]>(`/units/${unit.id}/cases`) });
  return (
    <Dialog open onClose={onClose} title={`Riwayat kasus ${unit.unitCode}`} wide>
      {q.isLoading && <Loading />}
      {q.isError && <ErrorBox error={q.error} />}
      {q.data && q.data.length === 0 && <Empty title="Belum ada kasus untuk unit ini" />}
      <ul className={p.rows}>
        {q.data?.map((c) => (
          <li key={c.id}>
            <Link href={`/klien/kasus/${c.id}`} className={p.rowCard} style={{ gridTemplateColumns: "minmax(0,1fr) auto" }} onClick={onClose}>
              <div className={p.rowMain}>
                <p className={p.rowTitle}>
                  {c.caseNo} · {SYSTEM_LABEL[c.symptomCategory]}
                </p>
                <p className={p.rowSub}>{c.symptomText}</p>
              </div>
              <div className={p.rowSide}>
                <span className={ui.small}>{PRIORITY_LABEL[c.priority as Priority]}</span>
                <span className={ui.small}>{c.resolutionType ? RESOLUTION_LABEL[c.resolutionType as keyof typeof RESOLUTION_LABEL] : STATUS_LABEL[c.status]}</span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
