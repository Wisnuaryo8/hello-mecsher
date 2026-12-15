"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { Dialog, Empty, ErrorBox, Field, Loading, Notice, PageHead, PriorityTag, Tabs, ui } from "@/components/ui";
import p from "@/components/common/page.module.css";
import { api, errorText } from "@/lib/api";
import { dateTime, relative } from "@/lib/format";
import type { Priority } from "@mecsher/domain";

type Approval = {
  id: string;
  type: "DISPATCH_SITE_MANAGER" | "ADDITIONAL_WORK" | "KB_PUBLISH";
  title: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED";
  caseId: string | null;
  referenceId: string;
  dueAt: string | null;
  createdAt: string;
  decidedAt: string | null;
  snapshot: Record<string, unknown>;
  requestedBy: string;
  ownRequest: boolean;
  actions: { action: string; comment: string | null; at: string; actor: string }[];
};
type Task = { dispatchId: string; caseId: string; caseNo: string; priority: Priority; unit: string; site: string; status: string; kind: "SCHEDULE" | "WAIT_ACCESS" | "WAIT_INTERNAL"; accessDueAt: string | null; createdAt: string };
type Data = { items: Approval[]; tasks: Task[]; pending: number };

const TYPE_LABEL: Record<Approval["type"], string> = {
  DISPATCH_SITE_MANAGER: "Dispatch (Site Manager)",
  ADDITIONAL_WORK: "Pekerjaan tambahan",
  KB_PUBLISH: "Publikasi KB",
};
const STATUS_LABEL: Record<Approval["status"], string> = { PENDING: "Menunggu", APPROVED: "Disetujui", REJECTED: "Ditolak", EXPIRED: "Kedaluwarsa" };
const TASK_LABEL: Record<Task["kind"], string> = { SCHEDULE: "Perlu dijadwalkan", WAIT_ACCESS: "Menunggu konfirmasi akses PIC", WAIT_INTERNAL: "Menunggu approval internal" };

function Snapshot({ s }: { s: Record<string, unknown> }) {
  const entries = Object.entries(s).filter(([, v]) => v !== null && v !== "" && typeof v !== "object") as [string, string | number | boolean][];
  const list = Object.entries(s).filter(([, v]) => Array.isArray(v)) as [string, string[]][];
  const label: Record<string, string> = {
    caseNo: "Kasus",
    unit: "Unit",
    site: "Site",
    scheduledAt: "Jadwal",
    emergencyOverride: "P1 berangkat dulu",
    description: "Deskripsi",
    parts: "Part",
    extraDowntimeHours: "Tambahan downtime (jam)",
    team: "Tim",
    reasons: "Alasan approval",
    author: "Penulis",
    modelFamily: "Model family",
    version: "Versi",
  };
  return (
    <dl className={ui.facts}>
      {entries.map(([k, v]) => (
        <div key={k} style={{ display: "contents" }}>
          <dt>{label[k] ?? k}</dt>
          <dd>{k === "scheduledAt" ? dateTime(String(v)) : typeof v === "boolean" ? (v ? "Ya" : "Tidak") : String(v)}</dd>
        </div>
      ))}
      {list.map(([k, v]) => (
        <div key={k} style={{ display: "contents" }}>
          <dt>{label[k] ?? k}</dt>
          <dd>{v.join(", ")}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Inbox approval maker-checker (Bagian 9): pengaju tidak bisa menyetujui permintaannya sendiri. */
export default function Approvals() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["approvals"], queryFn: () => api.get<Data>("/approvals"), refetchInterval: 20_000 });
  const [tab, setTab] = useState<"pending" | "history">("pending");
  const [deciding, setDeciding] = useState<{ a: Approval; approve: boolean } | null>(null);
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const decide = useMutation({
    mutationFn: () => api.post(`/approvals/${deciding!.a.id}/${deciding!.approve ? "approve" : "reject"}`, { comment }),
    onSuccess: () => {
      setDeciding(null);
      setComment("");
      void qc.invalidateQueries({ queryKey: ["approvals"] });
      void qc.invalidateQueries({ queryKey: ["dispatches"] });
    },
    onError: (e) => setError(errorText(e)),
  });

  const pending = (q.data?.items ?? []).filter((i) => i.status === "PENDING");
  const history = (q.data?.items ?? []).filter((i) => i.status !== "PENDING");
  const tasks = q.data?.tasks ?? [];

  return (
    <>
      <PageHead title="Approval" sub="Permintaan yang menunggu keputusan Anda dan dispatch yang perlu dijadwalkan." />
      {q.isLoading && <Loading />}
      {q.isError && <ErrorBox error={q.error} onRetry={() => void q.refetch()} />}
      {q.data && (
        <>
          <Tabs
            label="Approval"
            value={tab}
            onChange={setTab}
            tabs={[
              { id: "pending", label: "Menunggu", count: q.data.pending },
              { id: "history", label: "Riwayat" },
            ]}
          />
          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} style={{ marginTop: 16 }}>
            {tab === "pending" && (
              <div className={ui.stack}>
                {tasks.length > 0 && (
                  <section>
                    <div className={p.sectionHead}>
                      <h2>Dispatch</h2>
                    </div>
                    <ul className={p.rows}>
                      {tasks.map((t) => (
                        <li key={t.dispatchId}>
                          <Link href={`/admin/dispatch/${t.dispatchId}`} className={p.rowCard} data-breach={t.priority === "P1" && t.kind === "SCHEDULE"}>
                            <div className={p.rowPrio}>
                              <PriorityTag priority={t.priority} short />
                            </div>
                            <div className={p.rowMain}>
                              <p className={p.rowTitle}>
                                {t.unit} · {t.site}
                              </p>
                              <p className={p.rowSub}>{t.caseNo}</p>
                              <div className={p.rowTags}>
                                <span className={`${ui.tag} ${t.kind === "SCHEDULE" ? ui.statusAction : ui.status}`}>{TASK_LABEL[t.kind]}</span>
                              </div>
                            </div>
                            <div className={p.rowSide}>
                              <span className={ui.small}>{t.accessDueAt ? `Batas akses ${dateTime(t.accessDueAt)}` : relative(t.createdAt)}</span>
                            </div>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {pending.length === 0 && tasks.length === 0 && <Empty title="Tidak ada yang menunggu keputusan">Permintaan baru muncul di sini dan sebagai notifikasi.</Empty>}
                {pending.map((a) => (
                  <section key={a.id} className={ui.card}>
                    <div className={ui.cardHead}>
                      <h2>{a.title}</h2>
                      <span className={`${ui.tag} ${ui.statusAction}`}>{TYPE_LABEL[a.type]}</span>
                    </div>
                    <p className={ui.small} style={{ marginBottom: 10 }}>
                      Diajukan {a.requestedBy}, {relative(a.createdAt)}
                      {a.dueAt ? ` · batas ${dateTime(a.dueAt)}` : ""}
                    </p>
                    <Snapshot s={a.snapshot} />
                    <div className={ui.actionsStart} style={{ marginTop: 14 }}>
                      {a.ownRequest ? (
                        <p className={ui.small}>Anda pengaju permintaan ini. Keputusan diambil oleh approver lain.</p>
                      ) : (
                        <>
                          <button type="button" className={ui.primary} onClick={() => setDeciding({ a, approve: true })}>
                            Setujui
                          </button>
                          <button type="button" className={ui.secondary} onClick={() => setDeciding({ a, approve: false })}>
                            Tolak
                          </button>
                        </>
                      )}
                      {a.caseId && (
                        <Link href={`/admin/kasus/${a.caseId}`} className={ui.ghost}>
                          Buka kasus
                        </Link>
                      )}
                      {a.type === "KB_PUBLISH" && (
                        <Link href={`/admin/kb/${a.referenceId}`} className={ui.ghost}>
                          Baca artikel
                        </Link>
                      )}
                    </div>
                  </section>
                ))}
              </div>
            )}
            {tab === "history" &&
              (history.length === 0 ? (
                <Empty title="Belum ada riwayat approval" />
              ) : (
                <div className={`${ui.card} ${ui.tableWrap}`}>
                  <table className={ui.table}>
                    <caption className="sr-only">Riwayat approval</caption>
                    <thead>
                      <tr>
                        <th scope="col">Permintaan</th>
                        <th scope="col">Jenis</th>
                        <th scope="col">Pengaju</th>
                        <th scope="col">Keputusan</th>
                        <th scope="col">Waktu</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.map((a) => {
                        const last = a.actions.at(-1);
                        return (
                          <tr key={a.id}>
                            <td>{a.title}</td>
                            <td>{TYPE_LABEL[a.type]}</td>
                            <td>{a.requestedBy}</td>
                            <td>
                              <span className={`${ui.tag} ${a.status === "APPROVED" ? ui.statusDone : ui.status}`}>{STATUS_LABEL[a.status]}</span>
                              {last && (
                                <>
                                  <br />
                                  <span className={ui.small}>
                                    {last.actor}
                                    {last.comment ? `: ${last.comment}` : ""}
                                  </span>
                                </>
                              )}
                            </td>
                            <td>{dateTime(a.decidedAt)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ))}
          </div>
        </>
      )}
      {deciding && (
        <Dialog open onClose={() => setDeciding(null)} title={deciding.approve ? "Setujui permintaan" : "Tolak permintaan"}>
          <form
            className={ui.stack}
            onSubmit={(e) => {
              e.preventDefault();
              setError("");
              if (!deciding.approve && !comment.trim()) return setError("Alasan wajib diisi untuk menolak.");
              decide.mutate();
            }}
          >
            <p className={ui.dialogText}>{deciding.a.title}</p>
            <Field label={deciding.approve ? "Komentar (opsional)" : "Alasan penolakan"} htmlFor="ap-comment">
              <textarea id="ap-comment" className={ui.textarea} rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
            </Field>
            {error && <Notice tone="danger">{error}</Notice>}
            <div className={ui.actions}>
              <button type="button" className={ui.secondary} onClick={() => setDeciding(null)}>
                Batal
              </button>
              <button type="submit" className={deciding.approve ? ui.primary : ui.danger} disabled={decide.isPending}>
                {deciding.approve ? "Setujui" : "Tolak"}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}
