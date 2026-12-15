"use client";

import Link from "next/link";
import { DISPATCH_STATUS_LABEL, STATUS_LABEL, SYSTEM_LABEL, UNIT_STATUS_LABEL } from "@mecsher/domain";
import { Empty, ErrorBox, Loading, PriorityTag, SlaCountdown, StatusTag, ui, WarrantyTag } from "@/components/ui";
import { dateTime } from "@/lib/format";
import type { CaseSummary } from "@/lib/types";
import p from "./page.module.css";

/** Daftar kasus sebagai kartu baris. Status, prioritas, dan sisa SLA selalu terlihat (DRD 10.1). */
export function CaseRows({
  cases,
  hrefFor,
  clientView = false,
  empty,
  loading,
  error,
  onRetry,
}: {
  cases: CaseSummary[] | undefined;
  hrefFor: (c: CaseSummary) => string;
  clientView?: boolean;
  empty: { title: string; text?: string };
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
}) {
  if (loading) return <Loading label="Memuat kasus" />;
  if (error) return <ErrorBox error={error} onRetry={onRetry} />;
  if (!cases?.length) return <Empty title={empty.title}>{empty.text}</Empty>;
  return (
    <ul className={p.rows}>
      {cases.map((c) => {
        const status = clientView && c.statusText ? c.statusText.replace("{countdown}", "").replace(/,\s*respons dalam\s*$/, "") : STATUS_LABEL[c.status];
        return (
          <li key={c.id}>
            <Link href={hrefFor(c)} className={p.rowCard} data-breach={c.breached && c.status !== "CLOSED"}>
              <div className={p.rowPrio}>
                <PriorityTag priority={c.priority} short />
                <span className={ui.small}>{UNIT_STATUS_LABEL[c.unitStatus]}</span>
              </div>
              <div className={p.rowMain}>
                <p className={p.rowTitle}>
                  {c.unit.unitCode} {c.unit.model} · {SYSTEM_LABEL[c.symptomCategory]}
                </p>
                <p className={p.rowSub}>
                  {c.caseNo} · {c.clientSite.name}
                  {!clientView && ` · ${c.client.name}`} · {c.symptomText}
                </p>
                <div className={p.rowTags}>
                  <StatusTag status={c.status} text={status} />
                  {!c.warrantyCovered && <WarrantyTag covered={false} label="Di luar cakupan Garansi Plus" />}
                  {c.dispatchStatus && <span className={`${ui.tag} ${ui.status}`}>Kunjungan: {DISPATCH_STATUS_LABEL[c.dispatchStatus]}</span>}
                  {c.stopWorkActive && <span className={`${ui.tag} ${ui.statusWarn}`}>Stop work</span>}
                  {c.outsideServiceHours && <span className={`${ui.tag} ${ui.status}`}>Di luar jam layanan</span>}
                </div>
              </div>
              <div className={p.rowSide}>
                {c.sla && c.status !== "CLOSED" && c.status !== "CANCELLED" ? <SlaCountdown sla={c.sla} /> : <span className={ui.small}>{dateTime(c.updatedAt, c.clientSite.timezone)}</span>}
                <span className={ui.small}>{c.specialist ? `Spesialis: ${c.specialist.name}` : "Belum ada spesialis"}</span>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
