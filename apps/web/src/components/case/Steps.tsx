"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { RISK_LABEL, RISK_LEVELS, type RiskLevel } from "@mecsher/domain";
import { Dialog, Empty, Field, Notice, ui } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { useFieldSettings } from "@/lib/field";
import { dateTime } from "@/lib/format";
import type { CaseDetail, Step } from "@/lib/types";
import s from "./case.module.css";

const RISK_HINT: Record<RiskLevel, string> = {
  VISUAL: "Melihat, membaca, memotret",
  MEASURE: "Ukur tegangan, tekanan, suhu",
  PHYSICAL: "Melepas, memasang, menyetel",
};

/** Langkah terpandu dan gerbang keselamatan (SF-01 s.d. SF-03). */
export function StepsPanel({ c, onMustOnsite }: { c: CaseDetail; onMustOnsite: (itemId: string) => void }) {
  const p = c.permissions;
  const [checklistOpen, setChecklistOpen] = useState(false);
  const pendingPhysical = c.steps.some((x) => x.riskLevel === "PHYSICAL" && x.status === "SENT");
  const show = p.sendSteps || c.steps.length > 0 || p.safetyChecklist;
  if (!show) return null;

  return (
    <section className={ui.card} id="langkah" aria-labelledby="langkah-title">
      <div className={ui.band}>
        <h2 id="langkah-title" style={{ font: "inherit" }}>
          Langkah terpandu
        </h2>
        <small>{c.steps.filter((x) => x.status === "DONE").length + " / " + c.steps.length + " selesai"}</small>
      </div>

      <div className={ui.stack}>
        {c.safetyChecklist ? (
          <Notice tone="ok">
            <strong>Checklist keselamatan selesai.</strong> Dikonfirmasi {c.safetyChecklist.confirmedBy}, {dateTime(c.safetyChecklist.confirmedAt, c.clientSite.timezone)}.
          </Notice>
        ) : p.safetyChecklist ? (
          <Notice>
            <strong>Checklist keselamatan belum diisi.</strong> Langkah kerja fisik baru bisa dikirim spesialis setelah checklist selesai.
            <div style={{ marginTop: 8 }}>
              <button type="button" className={ui.primary} onClick={() => setChecklistOpen(true)}>
                Isi checklist keselamatan
              </button>
            </div>
          </Notice>
        ) : null}

        {c.mustOnsite && (
          <Notice tone="hazard">
            <strong>Pekerjaan wajib on-site.</strong> Langkah fisik untuk pekerjaan ini terkunci dan tidak bisa dipandu remote.
          </Notice>
        )}

        {c.steps.length === 0 ? (
          <Empty title="Belum ada langkah">{p.sendSteps ? "Kirim instruksi terstruktur dengan nilai acuan dan tingkat risiko." : "Spesialis akan mengirim langkah di sini bila perlu."}</Empty>
        ) : (
          <ol className={s.steps}>
            {c.steps.map((st) => (
              <StepItem key={st.id} st={st} canDo={p.doSteps} tz={c.clientSite.timezone} needChecklist={st.riskLevel === "PHYSICAL" && !c.safetyChecklist} />
            ))}
          </ol>
        )}

        {p.sendSteps && <StepForm c={c} onMustOnsite={onMustOnsite} />}
        {pendingPhysical && !c.safetyChecklist && p.safetyChecklist && <p className={ui.hint}>Ada langkah kerja fisik menunggu checklist keselamatan.</p>}
      </div>
      <SafetyChecklistDialog open={checklistOpen} onClose={() => setChecklistOpen(false)} caseId={c.id} />
    </section>
  );
}

function StepItem({ st, canDo, tz, needChecklist }: { st: Step; canDo: boolean; tz: string; needChecklist: boolean }) {
  const qc = useQueryClient();
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const done = st.status === "DONE";
  const send = useMutation({
    mutationFn: () => api.post(`/guided-steps/${st.id}/result`, { result }),
    onSuccess: () => {
      setResult("");
      void qc.invalidateQueries({ queryKey: ["case"] });
    },
    onError: (e) => setError(errorText(e)),
  });
  return (
    <li className={s.step} data-done={done}>
      <span className={s.stepNo} aria-hidden>
        {st.seq}
      </span>
      <div style={{ minWidth: 0 }}>
        <p className={s.stepText}>{st.instruction}</p>
        <div className={s.stepMeta}>
          <span className={`${ui.tag} ${st.riskLevel === "PHYSICAL" ? s.riskPhysical : s.risk}`}>{RISK_LABEL[st.riskLevel]}</span>
          {st.referenceValue && <span className={`${ui.tag} ${s.risk}`}>Nilai acuan: {st.referenceValue}</span>}
          <span className={`${ui.tag} ${done ? ui.statusDone : ui.statusAction}`}>{done ? "Selesai" : "Menunggu hasil"}</span>
        </div>
        {done && (
          <p className={s.result}>
            <b>Hasil:</b> {st.clientResult}
            <br />
            <span className={ui.muted}>
              {st.completedBy}, {dateTime(st.completedAt, tz)}
            </span>
          </p>
        )}
        {!done && canDo && (
          <form
            className={ui.stack}
            style={{ marginTop: 10, gap: 8 }}
            onSubmit={(e) => {
              e.preventDefault();
              setError("");
              if (!result.trim()) return setError("Tulis hasil langkah ini.");
              send.mutate();
            }}
          >
            {needChecklist ? (
              <p className={ui.hint}>Selesaikan checklist keselamatan sebelum menjalankan langkah kerja fisik.</p>
            ) : (
              <>
                <Field label="Hasil" htmlFor={`res-${st.id}`} error={error}>
                  <textarea
                    id={`res-${st.id}`}
                    className={ui.textarea}
                    rows={2}
                    value={result}
                    onChange={(e) => setResult(e.target.value)}
                    placeholder={st.referenceValue ? `Nilai terukur (acuan ${st.referenceValue})` : "Apa yang terlihat atau terukur"}
                  />
                </Field>
                <div>
                  <button type="submit" className={ui.primary} disabled={send.isPending}>
                    {send.isPending ? "Mengirim..." : "Kirim hasil"}
                  </button>
                </div>
              </>
            )}
          </form>
        )}
      </div>
    </li>
  );
}

function StepForm({ c, onMustOnsite }: { c: CaseDetail; onMustOnsite: (itemId: string) => void }) {
  const qc = useQueryClient();
  const field = useFieldSettings();
  const [instruction, setInstruction] = useState("");
  const [ref, setRef] = useState("");
  const [risk, setRisk] = useState<RiskLevel>("VISUAL");
  const [mustItem, setMustItem] = useState("");
  const [error, setError] = useState("");
  const blocked = risk === "PHYSICAL" && !c.permissions.physicalAllowed;

  const send = useMutation({
    mutationFn: () =>
      api.post<{ mustOnsite?: boolean; item?: { id: string } }>(`/cases/${c.id}/guided-steps`, {
        instruction,
        referenceValue: ref || undefined,
        riskLevel: risk,
        mustOnsiteItemId: mustItem || undefined,
      }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["case", c.id] });
      if (r?.mustOnsite) {
        onMustOnsite(r.item?.id ?? mustItem);
        return;
      }
      setInstruction("");
      setRef("");
      setRisk("VISUAL");
    },
    onError: (e) => setError(errorText(e)),
  });

  return (
    <form
      className={ui.cardFlat}
      onSubmit={(e) => {
        e.preventDefault();
        setError("");
        if (!instruction.trim()) return setError("Tulis instruksi langkah.");
        send.mutate();
      }}
    >
      <div className={ui.stack}>
        <h3 style={{ fontWeight: 600, fontSize: 15 }}>Kirim langkah baru</h3>
        <Field label="Instruksi" htmlFor="step-ins">
          <textarea id="step-ins" className={ui.textarea} rows={3} value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="Contoh: ukur tegangan di konektor sensor tekanan pompa" />
        </Field>
        <Field label="Nilai acuan (opsional)" htmlFor="step-ref">
          <input id="step-ref" className={ui.input} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Contoh: 4,5 sampai 5,5 V" />
        </Field>
        <div className={ui.field}>
          <span className={ui.label} id="risk-label">
            Tingkat risiko
          </span>
          <div className={ui.choices} role="radiogroup" aria-labelledby="risk-label">
            {RISK_LEVELS.map((r) => (
              <button key={r} type="button" role="radio" aria-checked={risk === r} className={ui.choice} onClick={() => setRisk(r)}>
                <strong>{RISK_LABEL[r]}</strong>
                <span>{RISK_HINT[r]}</span>
              </button>
            ))}
          </div>
        </div>
        {risk === "PHYSICAL" && (
          <Field label="Menyangkut pekerjaan wajib on-site?" htmlFor="step-must" hint="Bila ya, langkah dikunci dan formulir rekomendasi on-site terbuka (E1).">
            <select id="step-must" className={ui.select} value={mustItem} onChange={(e) => setMustItem(e.target.value)}>
              <option value="">Tidak</option>
              {field.data?.mustOnsite.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </Field>
        )}
        {blocked && !mustItem && <Notice tone="hazard">{c.permissions.physicalBlockedReason ?? "Langkah kerja fisik belum bisa dikirim."}</Notice>}
        {error && (
          <p className={ui.error} role="alert">
            {error}
          </p>
        )}
        <div className={ui.actionsStart}>
          <button type="submit" className={ui.primary} disabled={send.isPending || (blocked && !mustItem)}>
            {send.isPending ? "Mengirim..." : mustItem ? "Tandai wajib on-site" : "Kirim langkah"}
          </button>
        </div>
      </div>
    </form>
  );
}

export function SafetyChecklistDialog({ open, onClose, caseId }: { open: boolean; onClose: () => void; caseId: string }) {
  const qc = useQueryClient();
  const field = useFieldSettings();
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const items = field.data?.checklist.items ?? [];
  const all = items.length > 0 && items.every((i) => checked[i.id]);
  const send = useMutation({
    mutationFn: () => api.post(`/cases/${caseId}/safety-checklists`, { items: items.map((i) => ({ id: i.id, checked: !!checked[i.id] })) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["case", caseId] });
      onClose();
    },
    onError: (e) => setError(errorText(e)),
  });
  return (
    <Dialog open={open} onClose={onClose} title="Checklist keselamatan">
      <p className={ui.dialogText}>Centang semua butir setelah benar-benar dilakukan di unit. Arahan spesialis tetap di bawah izin kerja dan supervisi K3 site Anda.</p>
      {field.isLoading && <p className={ui.hint}>Memuat checklist...</p>}
      <div>
        {items.map((i) => (
          <label key={i.id} className={ui.check}>
            <input type="checkbox" checked={!!checked[i.id]} onChange={(e) => setChecked((v) => ({ ...v, [i.id]: e.target.checked }))} />
            {i.label}
          </label>
        ))}
      </div>
      {error && (
        <p className={ui.error} role="alert">
          {error}
        </p>
      )}
      <div className={ui.actions}>
        <button type="button" className={ui.secondary} onClick={onClose}>
          Batal
        </button>
        <button type="button" className={ui.primary} disabled={!all || send.isPending} onClick={() => send.mutate()}>
          {send.isPending ? "Menyimpan..." : "Konfirmasi checklist"}
        </button>
      </div>
    </Dialog>
  );
}
