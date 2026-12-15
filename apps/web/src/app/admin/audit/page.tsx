"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useDeferredValue, useState } from "react";
import p from "@/components/common/page.module.css";
import { Empty, ErrorBox, Field, Loading, PageHead, ui } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";

type Log = {
  id: string;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  caseId: string | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  createdAt: string;
};

const short = (v: unknown) => {
  if (v == null) return "";
  const s = JSON.stringify(v);
  return s.length > 160 ? `${s.slice(0, 160)}...` : s;
};

/** Audit log tidak bisa diubah (NFR keamanan): siapa, kapan, aksi apa, sebelum dan sesudah. */
export default function Audit() {
  const [q, setQ] = useState("");
  const [action, setAction] = useState("");
  const dq = useDeferredValue(q);
  const da = useDeferredValue(action);
  const logs = useQuery({ queryKey: ["audit", dq, da], queryFn: () => api.get<Log[]>(`/admin/audit-logs?q=${encodeURIComponent(dq)}&action=${encodeURIComponent(da)}`) });
  return (
    <>
      <PageHead title="Audit log" sub="Catatan semua perubahan penting. Data ini hanya bisa dibaca." />
      <div className={p.toolbar}>
        <div className={p.search}>
          <Field label="Cari" htmlFor="a-q">
            <input id="a-q" className={ui.input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nama pelaku, ID entitas, atau alasan" />
          </Field>
        </div>
        <Field label="Aksi" htmlFor="a-act">
          <select id="a-act" className={ui.select} value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">Semua</option>
            <option value="case.">Kasus</option>
            <option value="dispatch.">Dispatch</option>
            <option value="approval.">Approval</option>
            <option value="kb.">Knowledge base</option>
            <option value="settings.">Pengaturan</option>
            <option value="user.">Pengguna</option>
            <option value="unit.">Unit</option>
            <option value="demo.">Mode demo</option>
          </select>
        </Field>
      </div>
      {logs.isLoading && <Loading />}
      {logs.isError && <ErrorBox error={logs.error} onRetry={() => void logs.refetch()} />}
      {logs.data?.length === 0 && <Empty title="Tidak ada catatan untuk filter ini" />}
      {logs.data && logs.data.length > 0 && (
        <div className={`${ui.card} ${ui.tableWrap}`}>
          <table className={ui.table}>
            <caption className="sr-only">Audit log</caption>
            <thead>
              <tr>
                <th scope="col">Waktu</th>
                <th scope="col">Pelaku</th>
                <th scope="col">Aksi</th>
                <th scope="col">Entitas</th>
                <th scope="col">Perubahan</th>
              </tr>
            </thead>
            <tbody>
              {logs.data.map((l) => (
                <tr key={l.id}>
                  <td style={{ whiteSpace: "nowrap" }}>{dateTime(l.createdAt)}</td>
                  <td>{l.actorName}</td>
                  <td className={ui.mono}>{l.action}</td>
                  <td>
                    {l.entityType}
                    {l.caseId && (
                      <>
                        <br />
                        <Link href={`/admin/kasus/${l.caseId}`} className={ui.textLink}>
                          Buka kasus
                        </Link>
                      </>
                    )}
                  </td>
                  <td style={{ maxWidth: 420 }}>
                    {l.reason && (
                      <p>
                        <strong style={{ fontWeight: 600 }}>Alasan:</strong> {l.reason}
                      </p>
                    )}
                    {l.before != null && <p className={ui.small}>Sebelum: {short(l.before)}</p>}
                    {l.after != null && <p className={ui.small}>Sesudah: {short(l.after)}</p>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
