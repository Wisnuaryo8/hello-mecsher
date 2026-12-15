"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AVAILABILITIES, AVAILABILITY_LABEL, MODEL_FAMILY_LABEL, UNIT_STATUS_LABEL, type Availability } from "@mecsher/domain";
import { ReasonDialog } from "@/components/case/Actions";
import { CaseRows } from "@/components/common/CaseRows";
import p from "@/components/common/page.module.css";
import { Empty, ErrorBox, Loading, Notice, PageHead, PriorityTag, SlaCountdown, ui } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { useMe } from "@/lib/session";
import type { CaseSummary, Offer } from "@/lib/types";

const AVAIL_HINT: Record<Availability, string> = {
  AVAILABLE: "Menerima penawaran kasus",
  BUSY: "Tidak ditawari kasus baru",
  ON_CALL: "Siaga untuk kasus mendesak",
  OFFLINE: "Tidak ditawari kasus",
};

export default function MekanikHome() {
  const me = useMe().data;
  const qc = useQueryClient();
  const router = useRouter();
  const offers = useQuery({ queryKey: ["offers"], queryFn: () => api.get<Offer[]>("/specialist/offers"), refetchInterval: 15_000 });
  const cases = useQuery({ queryKey: ["cases", "open"], queryFn: () => api.get<CaseSummary[]>("/cases?open=true"), refetchInterval: 30_000 });
  const [decline, setDecline] = useState<string | null>(null);
  const [error, setError] = useState("");
  const setAvail = useMutation({
    mutationFn: (availability: Availability) => api.post("/me/availability", { availability }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["me"] }),
    onError: (e) => setError(errorText(e)),
  });
  const accept = useMutation({
    mutationFn: (caseId: string) => api.post(`/cases/${caseId}/actions/accept`).then(() => caseId),
    onSuccess: (caseId) => {
      void qc.invalidateQueries({ queryKey: ["offers"] });
      router.push(`/mekanik/kasus/${caseId}`);
    },
    onError: (e) => {
      setError(errorText(e));
      void qc.invalidateQueries({ queryKey: ["offers"] });
    },
  });
  if (!me) return <Loading />;
  const current = me.mechanic?.availability ?? "OFFLINE";

  return (
    <>
      <PageHead title={`Halo, ${me.name}`} sub={me.mechanic ? `${me.serviceSite?.name ?? me.mechanic.homeServiceSite} · L${me.mechanic.level}` : undefined} />

      <section className={ui.card} aria-labelledby="avail-title" style={{ marginBottom: 20 }}>
        <div className={ui.cardHead}>
          <h2 id="avail-title">Status saya</h2>
        </div>
        <div className={ui.choices} role="radiogroup" aria-labelledby="avail-title">
          {AVAILABILITIES.map((a) => (
            <button key={a} type="button" role="radio" aria-checked={current === a} className={ui.choice} disabled={setAvail.isPending} onClick={() => setAvail.mutate(a)}>
              <strong>{AVAILABILITY_LABEL[a]}</strong>
              <span>{AVAIL_HINT[a]}</span>
            </button>
          ))}
        </div>
      </section>

      {error && <Notice tone="danger">{error}</Notice>}

      <div className={p.sectionHead}>
        <h2>Penawaran kasus</h2>
        {offers.data?.some((o) => o.priority === "P1") && <span className={ui.small}>Bunyi berulang untuk penawaran P1 sampai dibuka</span>}
      </div>
      {offers.isLoading && <Loading />}
      {offers.isError && <ErrorBox error={offers.error} onRetry={() => void offers.refetch()} />}
      {offers.data?.length === 0 && <Empty title="Tidak ada penawaran">Penawaran baru muncul di sini secara real-time saat status Anda Tersedia atau On-call.</Empty>}
      <ul className={p.rows}>
        {offers.data?.map((o) => (
          <li key={o.caseId}>
            <div className={p.rowCard} data-breach={o.priority === "P1"}>
              <div className={p.rowPrio}>
                <PriorityTag priority={o.priority} short />
                <span className={ui.small}>{UNIT_STATUS_LABEL[o.unitStatus]}</span>
              </div>
              <div className={p.rowMain}>
                <Link href={`/mekanik/kasus/${o.caseId}`} className={p.rowTitle}>
                  {o.unit} · {o.symptom}
                </Link>
                <p className={p.rowSub}>
                  {o.caseNo} · {o.site}, {o.client} · {MODEL_FAMILY_LABEL[o.modelFamily]}
                </p>
                <p className={p.rowSub}>
                  {o.symptomText}
                  {o.faultCodes.length ? ` · ${o.faultCodes.join(", ")}` : ""}
                </p>
                <p className={ui.small} style={{ marginTop: 4 }}>
                  {o.warrantyLabel}
                </p>
              </div>
              <div className={p.rowSide}>
                {o.expiresAt && <SlaCountdown sla={{ target: "ACCEPT", dueAt: o.expiresAt }} startedAt={o.offeredAt} />}
                <div className={ui.row} style={{ justifyContent: "flex-end" }}>
                  <button type="button" className={ui.secondary} onClick={() => setDecline(o.caseId)}>
                    Tolak
                  </button>
                  <button type="button" className={ui.primary} disabled={accept.isPending} onClick={() => accept.mutate(o.caseId)}>
                    Terima
                  </button>
                </div>
              </div>
            </div>
          </li>
        ))}
      </ul>

      <div className={p.sectionHead} style={{ marginTop: 26 }}>
        <h2>Kasus aktif saya</h2>
        <Link href="/mekanik/kasus" className={ui.ghost}>
          Semua kasus
        </Link>
      </div>
      <CaseRows
        cases={cases.data?.filter((c) => !offers.data?.some((o) => o.caseId === c.id))}
        loading={cases.isLoading}
        error={cases.error}
        onRetry={() => void cases.refetch()}
        hrefFor={(c) => `/mekanik/kasus/${c.id}`}
        empty={{ title: "Tidak ada kasus aktif", text: "Kasus yang Anda terima atau diundang sebagai second opinion tampil di sini." }}
      />

      {decline && (
        <ReasonDialog
          open
          onClose={() => setDecline(null)}
          caseId={decline}
          title="Tolak penawaran"
          text="Kasus akan ditawarkan ke kandidat berikutnya."
          path={`/cases/${decline}/actions/decline`}
          confirm="Tolak kasus"
          placeholder="Contoh: sedang menangani kasus P1 lain"
        />
      )}
    </>
  );
}
