"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { AVAILABILITY_LABEL, DISPATCH_STATUS_LABEL, READINESS_LABEL, readinessKeys, SYSTEM_LABEL } from "@mecsher/domain";
import { ReasonDialog } from "@/components/case/Actions";
import { ErrorBox, Field, Loading, Notice, PageHead, PriorityTag, ui } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import type { DispatchField } from "@/lib/dispatch";
import { dateTime } from "@/lib/format";
import { useMe } from "@/lib/session";
import type { MechanicRow } from "@/lib/types";

type Readiness = Record<(typeof readinessKeys)[number], boolean>;

function localInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Penjadwalan dispatch oleh coordinator (AP-05, AP-06): tim, jadwal, checklist kesiapan. */
export default function DispatchDetail() {
  const { id } = useParams<{ id: string }>();
  const me = useMe().data;
  const qc = useQueryClient();
  const d = useQuery({ queryKey: ["dispatch", id], queryFn: () => api.get<DispatchField>(`/dispatches/${id}`) });
  const mechanics = useQuery({ queryKey: ["mechanics"], queryFn: () => api.get<MechanicRow[]>("/admin/mechanics") });
  const [members, setMembers] = useState<string[] | null>(null);
  const [lead, setLead] = useState("");
  const [when, setWhen] = useState(() => localInput(new Date(Date.now() + 2 * 3600e3)));
  const [ready, setReady] = useState<Readiness | null>(null);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [dialog, setDialog] = useState<"cancel" | "manual" | null>(null);

  const schedule = useMutation({
    mutationFn: () =>
      api.post<{ ok: boolean; needsSiteManager: boolean; reasons: string[] }>(`/dispatches/${id}/actions/schedule`, {
        memberIds: chosen,
        leadId: lead || chosen[0],
        scheduledAt: new Date(when).toISOString(),
        readiness: readiness,
        notes,
      }),
    onMutate: () => setError(""),
    onSuccess: (r) => {
      setResult(r.needsSiteManager ? `Tersimpan. Perlu approval Site Manager: ${r.reasons.join(", ")}. PIC klien diminta konfirmasi akses.` : "Tersimpan tanpa approval Site Manager. PIC klien diminta konfirmasi akses.");
      void qc.invalidateQueries({ queryKey: ["dispatch", id] });
      void qc.invalidateQueries({ queryKey: ["dispatches"] });
    },
    onError: (e) => setError(errorText(e)),
  });

  if (d.isLoading || !me) return <Loading />;
  if (d.isError || !d.data) return <ErrorBox error={d.error} onRetry={() => void d.refetch()} />;
  const x = d.data;
  const tz = x.site.timezone;
  const chosen = members ?? x.members.map((m) => m.id);
  const readiness: Readiness = ready ?? (Object.fromEntries(readinessKeys.map((k) => [k, !!x.readiness?.[k]])) as Readiness);
  const editable = ["PROPOSED", "PENDING_APPROVAL", "APPROVED"].includes(x.status) && ["COORDINATOR", "SITE_MANAGER", "SUPER_ADMIN"].includes(me.role);
  const skills = x.recommendation.skills;

  return (
    <div style={{ maxWidth: 980 }}>
      <PageHead title={`Dispatch ${x.caseNo}`} sub={`${x.unit.code} Komatsu ${x.unit.model} · ${x.site.name} · zona ${x.site.travelZone}`} back={{ href: "/admin/dispatch", label: "Dispatch" }}>
        <PriorityTag priority={x.priority} />
        <span className={`${ui.tag} ${ui.statusAction}`}>{DISPATCH_STATUS_LABEL[x.status]}</span>
      </PageHead>
      {result && <Notice tone="ok">{result}</Notice>}
      <div className={ui.stack} style={{ marginTop: 12 }}>
        <section className={ui.card}>
          <div className={ui.band}>Rekomendasi spesialis</div>
          <dl className={ui.facts}>
            <dt>Oleh</dt>
            <dd>{x.recommendation.by}</dd>
            <dt>Diagnosis</dt>
            <dd>{x.recommendation.notes}</dd>
            <dt>Kriteria</dt>
            <dd>{x.recommendation.criteria.join(", ")}</dd>
            <dt>Sistem</dt>
            <dd>{skills.map((k) => SYSTEM_LABEL[k]).join(", ")}</dd>
            <dt>Durasi</dt>
            <dd>{x.recommendation.durationHours} jam</dd>
            {x.recommendation.tools && (
              <>
                <dt>Tools</dt>
                <dd>{x.recommendation.tools}</dd>
              </>
            )}
            {x.recommendation.parts && (
              <>
                <dt>Part</dt>
                <dd>{x.recommendation.parts}</dd>
              </>
            )}
          </dl>
          <div className={ui.actionsStart} style={{ marginTop: 12 }}>
            <Link href={`/admin/kasus/${x.caseId}`} className={ui.secondary}>
              Buka kasus
            </Link>
            {!x.accessConfirmedAt && x.accessDueAt && (
              <button type="button" className={ui.secondary} onClick={() => setDialog("manual")}>
                Catat konfirmasi akses manual
              </button>
            )}
            {!["COMPLETED", "CANCELLED", "EN_ROUTE", "ON_SITE", "WORKING", "WAITING", "TEST_RUN"].includes(x.status) && (
              <button type="button" className={ui.secondary} onClick={() => setDialog("cancel")}>
                Batalkan kunjungan
              </button>
            )}
          </div>
        </section>

        {editable ? (
          <form
            className={ui.card}
            onSubmit={(e) => {
              e.preventDefault();
              if (!chosen.length) return setError("Pilih minimal satu anggota tim.");
              schedule.mutate();
            }}
          >
            <div className={ui.band}>Tim, jadwal, dan kesiapan</div>
            <div className={ui.stack}>
              <fieldset className={ui.field} style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className={ui.label}>Anggota tim</legend>
                <p className={ui.hint}>Tim lebih dari 2 orang, spesialis lintas service site, atau zona C perlu approval Site Manager (AP-06).</p>
                {mechanics.isLoading && <Loading />}
                {mechanics.data?.map((m) => {
                  const fits = m.competencies.filter((c) => c.active && skills.includes(c.system));
                  return (
                    <label key={m.id} className={ui.check}>
                      <input
                        type="checkbox"
                        checked={chosen.includes(m.id)}
                        onChange={(e) => setMembers(e.target.checked ? [...chosen, m.id] : chosen.filter((v) => v !== m.id))}
                      />
                      <span>
                        <strong>
                          {m.name} · L{m.level} · {m.homeSite.code}
                        </strong>{" "}
                        <span className={ui.muted}>
                          {AVAILABILITY_LABEL[m.availability]} · {m.activeCases} kasus aktif
                          {fits.length ? ` · ${fits.map((c) => `${c.modelFamily} ${SYSTEM_LABEL[c.system]} L${c.level}`).join(", ")}` : " · tidak ada kompetensi sistem terkait"}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </fieldset>
              <div className={ui.grid2}>
                <Field label="Pemimpin tim" htmlFor="lead">
                  <select id="lead" className={ui.select} value={lead || chosen[0] || ""} onChange={(e) => setLead(e.target.value)}>
                    {chosen.map((cid) => (
                      <option key={cid} value={cid}>
                        {mechanics.data?.find((m) => m.id === cid)?.name ?? x.members.find((m) => m.id === cid)?.name ?? cid}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Jadwal berangkat (waktu perangkat Anda)" htmlFor="when">
                  <input id="when" type="datetime-local" className={ui.input} value={when} onChange={(e) => setWhen(e.target.value)} />
                </Field>
              </div>
              <fieldset className={ui.field} style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className={ui.label}>Checklist kesiapan</legend>
                {readinessKeys.map((k) => (
                  <label key={k} className={ui.check}>
                    <input type="checkbox" checked={readiness[k]} onChange={(e) => setReady({ ...readiness, [k]: e.target.checked })} />
                    {READINESS_LABEL[k]}
                  </label>
                ))}
              </fieldset>
              <Field label="Catatan untuk tim (opsional)" htmlFor="d-notes">
                <textarea id="d-notes" className={ui.textarea} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>
              {error && (
                <p className={ui.error} role="alert">
                  {error}
                </p>
              )}
              <div className={ui.actionsStart}>
                <button type="submit" className={ui.primary} disabled={schedule.isPending}>
                  {x.status === "PROPOSED" ? "Tetapkan tim dan jadwal" : "Simpan perubahan"}
                </button>
              </div>
            </div>
          </form>
        ) : (
          <section className={ui.card}>
            <div className={ui.band}>Tim dan perjalanan</div>
            <dl className={ui.facts}>
              <dt>Tim</dt>
              <dd>{x.members.map((m) => `${m.name} (L${m.level}${m.isLead ? ", pemimpin" : ""})`).join(", ") || "-"}</dd>
              <dt>Jadwal</dt>
              <dd>{dateTime(x.scheduledAt, tz)}</dd>
              <dt>Berangkat</dt>
              <dd>{dateTime(x.departedAt, tz)}</dd>
              <dt>Tiba</dt>
              <dd>
                {dateTime(x.arrivedAt, tz)}
                {x.checkInDistanceM != null ? ` (${Math.round(x.checkInDistanceM)} m dari titik site)` : ""}
              </dd>
              <dt>Mulai kerja</dt>
              <dd>{dateTime(x.workStartedAt, tz)}</dd>
              <dt>Test run</dt>
              <dd>{x.testRunAt ? `${x.testRunPassed ? "Lolos" : "Gagal"}, ${dateTime(x.testRunAt, tz)}` : "-"}</dd>
              <dt>Selesai</dt>
              <dd>{dateTime(x.completedAt, tz)}</dd>
            </dl>
          </section>
        )}
      </div>

      <ReasonDialog
        open={dialog === "cancel"}
        onClose={() => setDialog(null)}
        caseId={x.caseId}
        title="Batalkan kunjungan"
        text="Kasus kembali ke penanganan remote."
        path={`/dispatches/${id}/actions/cancel`}
        confirm="Batalkan kunjungan"
        tone="danger"
        onDone={() => void d.refetch()}
      />
      <ReasonDialog
        open={dialog === "manual"}
        onClose={() => setDialog(null)}
        caseId={x.caseId}
        title="Catat konfirmasi akses manual"
        text="Dipakai bila PIC tidak merespons dalam SLA dan sudah dihubungi lewat telepon (AP-07)."
        label="Catatan konfirmasi"
        field="notes"
        path={`/dispatches/${id}/actions/manual-access`}
        confirm="Simpan konfirmasi"
        onDone={() => void d.refetch()}
      />
    </div>
  );
}
