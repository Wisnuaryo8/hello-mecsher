"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
  ESCALATION_CRITERIA,
  ESCALATION_LABEL,
  MODEL_FAMILIES,
  MODEL_FAMILY_LABEL,
  PRIORITIES,
  PRIORITY_LABEL,
  RESOLUTION_LABEL,
  RESOLUTION_TYPES,
  SYSTEMS,
  SYSTEM_LABEL,
  type EscalationCriterion,
  type ModelFamily,
  type Priority,
  type ResolutionType,
  type SystemArea,
} from "@mecsher/domain";
import { Dialog, Empty, Field, Loading, Notice, ui } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { useFieldSettings } from "@/lib/field";
import { dateTime } from "@/lib/format";
import type { CaseDetail } from "@/lib/types";
import s from "./case.module.css";

function useCaseAction<T = unknown>(caseId: string, onDone?: (r: T) => void) {
  const qc = useQueryClient();
  const [error, setError] = useState("");
  const m = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) => api.post<T>(path, body ?? {}),
    onMutate: () => setError(""),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["case", caseId] });
      void qc.invalidateQueries({ queryKey: ["cases"] });
      void qc.invalidateQueries({ queryKey: ["offers"] });
      void qc.invalidateQueries({ queryKey: ["board"] });
      onDone?.(r);
    },
    onError: (e) => setError(errorText(e)),
  });
  return { run: (path: string, body?: unknown) => m.mutate({ path, body }), busy: m.isPending, error, setError };
}

function Errors({ error }: { error: string }) {
  if (!error) return null;
  return (
    <p className={ui.error} role="alert">
      {error}
    </p>
  );
}

/* ---------- alasan (tolak, batal, stop work, reopen, dll.) ---------- */

export function ReasonDialog({
  open,
  onClose,
  caseId,
  title,
  text,
  label = "Alasan",
  placeholder,
  path,
  confirm,
  tone = "primary",
  field = "reason",
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  caseId: string;
  title: string;
  text?: string;
  label?: string;
  placeholder?: string;
  path: string;
  confirm: string;
  tone?: "primary" | "danger";
  field?: "reason" | "notes";
  onDone?: () => void;
}) {
  const [reason, setReason] = useState("");
  const a = useCaseAction(caseId, () => {
    setReason("");
    onClose();
    onDone?.();
  });
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      {text && <p className={ui.dialogText}>{text}</p>}
      <form
        className={ui.stack}
        onSubmit={(e) => {
          e.preventDefault();
          if (!reason.trim()) return a.setError(`${label} wajib diisi.`);
          a.run(path, { [field]: reason });
        }}
      >
        <Field label={label} htmlFor="reason-input">
          <textarea id="reason-input" className={ui.textarea} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={placeholder} />
        </Field>
        <Errors error={a.error} />
        <div className={ui.actions}>
          <button type="button" className={ui.secondary} onClick={onClose}>
            Batal
          </button>
          <button type="submit" className={tone === "danger" ? ui.danger : ui.primary} disabled={a.busy}>
            {a.busy ? "Memproses..." : confirm}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/* ---------- diagnosis & penyelesaian (CL-01) ---------- */

export function ResolveDialog({ open, onClose, c }: { open: boolean; onClose: () => void; c: CaseDetail }) {
  const [f, setF] = useState({
    resolutionType: "" as ResolutionType | "",
    rootCauseSystem: c.symptomCategory as SystemArea,
    rootCauseComponent: "",
    rootCause: "",
    action: "",
    partsRecommended: "",
    partsUsed: "",
  });
  const a = useCaseAction(c.id, onClose);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((v) => ({ ...v, [k]: e.target.value }));
  return (
    <Dialog open={open} onClose={onClose} title="Diagnosis dan penyelesaian" wide>
      <form
        className={ui.stack}
        onSubmit={(e) => {
          e.preventDefault();
          if (!f.resolutionType) return a.setError("Pilih tipe penyelesaian.");
          if (!f.rootCauseComponent.trim() || !f.rootCause.trim() || !f.action.trim()) return a.setError("Komponen, akar masalah, dan tindakan wajib diisi.");
          a.run(`/cases/${c.id}/actions/resolve`, f);
        }}
      >
        <div className={ui.field}>
          <span className={ui.label} id="res-type">
            Tipe penyelesaian
          </span>
          <div className={ui.choices} role="radiogroup" aria-labelledby="res-type">
            {RESOLUTION_TYPES.filter((t) => t !== "ONSITE_FIX" || c.dispatch).map((t) => (
              <button key={t} type="button" role="radio" aria-checked={f.resolutionType === t} className={ui.choice} onClick={() => setF((v) => ({ ...v, resolutionType: t }))}>
                <strong>{RESOLUTION_LABEL[t]}</strong>
                {t === "TEMP_FIX" && <span>Membuat kasus tindak lanjut P3</span>}
              </button>
            ))}
          </div>
        </div>
        <div className={ui.grid2}>
          <Field label="Sistem" htmlFor="res-sys">
            <select id="res-sys" className={ui.select} value={f.rootCauseSystem} onChange={set("rootCauseSystem")}>
              {SYSTEMS.map((x) => (
                <option key={x} value={x}>
                  {SYSTEM_LABEL[x]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Komponen" htmlFor="res-comp">
            <input id="res-comp" className={ui.input} value={f.rootCauseComponent} onChange={set("rootCauseComponent")} placeholder="Contoh: konektor sensor tekanan pompa" />
          </Field>
        </div>
        <Field label="Akar masalah" htmlFor="res-root">
          <textarea id="res-root" className={ui.textarea} rows={2} value={f.rootCause} onChange={set("rootCause")} />
        </Field>
        <Field label="Tindakan" htmlFor="res-act">
          <textarea id="res-act" className={ui.textarea} rows={2} value={f.action} onChange={set("action")} />
        </Field>
        <div className={ui.grid2}>
          <Field label="Part direkomendasikan" htmlFor="res-pr">
            <input id="res-pr" className={ui.input} value={f.partsRecommended} onChange={set("partsRecommended")} placeholder="Nomor part atau nama" />
          </Field>
          <Field label="Part terpakai" htmlFor="res-pu">
            <input id="res-pu" className={ui.input} value={f.partsUsed} onChange={set("partsUsed")} />
          </Field>
        </div>
        <Errors error={a.error} />
        <div className={ui.actions}>
          <button type="button" className={ui.secondary} onClick={onClose}>
            Batal
          </button>
          <button type="submit" className={ui.primary} disabled={a.busy}>
            {a.busy ? "Menyimpan..." : "Simpan dan minta konfirmasi RFU"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/* ---------- rekomendasi on-site (FR-M-15) ---------- */

export function ProposeOnsiteDialog({ open, onClose, c, mustOnsiteItemId }: { open: boolean; onClose: () => void; c: CaseDetail; mustOnsiteItemId?: string | null }) {
  const field = useFieldSettings();
  const item = mustOnsiteItemId ?? c.mustOnsiteItemId;
  // Pekerjaan wajib on-site mengisi kriteria E1 (AC-04). Dialog dipasang ulang tiap dibuka.
  const [criteria, setCriteria] = useState<EscalationCriterion[]>(() => (item ? ["E1"] : []));
  const [skills, setSkills] = useState<SystemArea[]>([c.symptomCategory]);
  const [tools, setTools] = useState("");
  const [parts, setParts] = useState("");
  const [hours, setHours] = useState("4");
  const [notes, setNotes] = useState("");
  const a = useCaseAction(c.id, onClose);

  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  return (
    <Dialog open={open} onClose={onClose} title="Rekomendasi kunjungan on-site" wide>
      <form
        className={ui.stack}
        onSubmit={(e) => {
          e.preventDefault();
          a.run(`/cases/${c.id}/dispatches`, { criteria, skills, tools, parts, durationHours: Number(hours.replace(",", ".")), notes, mustOnsiteItemId: item || undefined });
        }}
      >
        {item && (
          <Notice tone="hazard">
            Pekerjaan wajib on-site: <strong>{field.data?.mustOnsite.find((m) => m.id === item)?.label ?? "dipilih"}</strong>. Kriteria E1 terisi otomatis.
          </Notice>
        )}
        <fieldset className={ui.field} style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className={ui.label}>Kriteria eskalasi</legend>
          {ESCALATION_CRITERIA.map((k) => (
            <label key={k} className={ui.check}>
              <input type="checkbox" checked={criteria.includes(k)} onChange={() => setCriteria((v) => toggle(v, k))} />
              {k}: {ESCALATION_LABEL[k]}
            </label>
          ))}
        </fieldset>
        <fieldset className={ui.field} style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className={ui.label}>Sistem yang perlu ditangani</legend>
          <div className={s.chips}>
            {SYSTEMS.map((x) => (
              <button key={x} type="button" aria-pressed={skills.includes(x)} className={ui.choice} style={{ minHeight: 44 }} onClick={() => setSkills((v) => toggle(v, x))}>
                <strong style={{ fontSize: 14 }}>{SYSTEM_LABEL[x]}</strong>
              </button>
            ))}
          </div>
        </fieldset>
        <div className={ui.grid3}>
          <Field label="Tools khusus" htmlFor="po-tools">
            <input id="po-tools" className={ui.input} value={tools} onChange={(e) => setTools(e.target.value)} />
          </Field>
          <Field label="Part" htmlFor="po-parts">
            <input id="po-parts" className={ui.input} value={parts} onChange={(e) => setParts(e.target.value)} />
          </Field>
          <Field label="Perkiraan durasi (jam)" htmlFor="po-hours">
            <input id="po-hours" className={ui.input} inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} />
          </Field>
        </div>
        <Field label="Diagnosis singkat" htmlFor="po-notes">
          <textarea id="po-notes" className={ui.textarea} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <Errors error={a.error} />
        <div className={ui.actions}>
          <button type="button" className={ui.secondary} onClick={onClose}>
            Batal
          </button>
          <button type="submit" className={ui.primary} disabled={a.busy}>
            {a.busy ? "Mengirim..." : "Kirim rekomendasi ke coordinator"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/* ---------- RFU + rating (CL-02, CL-05) ---------- */

function Rating({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div className={ui.field}>
      <span className={ui.label} id="rating-label">
        Rating layanan
      </span>
      <div className={s.stars} role="radiogroup" aria-labelledby="rating-label">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} dari 5`} className={s.star} onClick={() => onChange(n)}>
            {n}
          </button>
        ))}
      </div>
      <span className={ui.hint}>1 sangat kurang, 5 sangat baik. Rating hanya terlihat oleh tim internal.</span>
    </div>
  );
}

export function RfuDialog({ open, onClose, c }: { open: boolean; onClose: () => void; c: CaseDetail }) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const a = useCaseAction(c.id, onClose);
  return (
    <Dialog open={open} onClose={onClose} title="Konfirmasi unit siap operasi">
      <p className={ui.dialogText}>
        Pastikan {c.unit.unitCode} sudah dicoba dan beroperasi normal. Bila gejala sama muncul lagi dalam beberapa hari, kasus bisa dibuka kembali.
      </p>
      <form
        className={ui.stack}
        onSubmit={(e) => {
          e.preventDefault();
          if (!rating) return a.setError("Beri rating 1 sampai 5.");
          a.run(`/cases/${c.id}/actions/confirm-rfu`, { rating, comment });
        }}
      >
        <Rating value={rating} onChange={setRating} />
        <Field label="Komentar (opsional)" htmlFor="rfu-comment">
          <textarea id="rfu-comment" className={ui.textarea} rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
        </Field>
        <Errors error={a.error} />
        <div className={ui.actions}>
          <button type="button" className={ui.secondary} onClick={onClose}>
            Batal
          </button>
          <button type="submit" className={ui.primary} disabled={a.busy}>
            {a.busy ? "Menyimpan..." : "Unit siap operasi"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/* ---------- prioritas (AP-03) ---------- */

export function PriorityDialog({ open, onClose, c }: { open: boolean; onClose: () => void; c: CaseDetail }) {
  const [priority, setPriority] = useState<Priority>(c.priority);
  const [reason, setReason] = useState("");
  const a = useCaseAction(c.id, onClose);
  const lowering = PRIORITIES.indexOf(priority) > PRIORITIES.indexOf(c.priority);
  return (
    <Dialog open={open} onClose={onClose} title="Ubah prioritas">
      <form
        className={ui.stack}
        onSubmit={(e) => {
          e.preventDefault();
          if (priority === c.priority) return a.setError("Pilih prioritas yang berbeda.");
          if (lowering && !reason.trim()) return a.setError("Alasan wajib diisi saat menurunkan prioritas.");
          a.run(`/admin/cases/${c.id}/actions/change-priority`, { priority, reason: reason || undefined });
        }}
      >
        <div className={ui.choices} role="radiogroup" aria-label="Prioritas">
          {PRIORITIES.map((p) => (
            <button key={p} type="button" role="radio" aria-checked={priority === p} className={ui.choice} onClick={() => setPriority(p)}>
              <strong>{PRIORITY_LABEL[p]}</strong>
              {p === c.priority && <span>Saat ini</span>}
            </button>
          ))}
        </div>
        <Field label={lowering ? "Alasan penurunan (PIC klien diberi tahu)" : "Alasan (opsional)"} htmlFor="prio-reason">
          <textarea id="prio-reason" className={ui.textarea} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Errors error={a.error} />
        <div className={ui.actions}>
          <button type="button" className={ui.secondary} onClick={onClose}>
            Batal
          </button>
          <button type="submit" className={ui.primary} disabled={a.busy}>
            Simpan prioritas
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/* ---------- assign / second opinion ---------- */

type Candidate = { mechanicId: string; name: string; level: number; homeSite: string; availability: string; activeCases: number; score: number; reasons: string[]; eligible: boolean; ineligibleReason?: string };

export function CandidateDialog({ open, onClose, c, mode }: { open: boolean; onClose: () => void; c: CaseDetail; mode: "assign" | "invite" }) {
  const list = useQuery({ queryKey: ["candidates", c.id], queryFn: () => api.get<Candidate[]>(`/cases/${c.id}/candidates`), enabled: open });
  const [pick, setPick] = useState("");
  const a = useCaseAction(c.id, onClose);
  const path = mode === "assign" ? `/admin/cases/${c.id}/actions/assign` : `/cases/${c.id}/invites`;
  const rows = (list.data ?? []).filter((x) => mode === "assign" || x.mechanicId !== c.specialist?.id);
  return (
    <Dialog open={open} onClose={onClose} title={mode === "assign" ? "Tugaskan spesialis" : "Undang second opinion"} wide>
      <p className={ui.dialogText}>
        {mode === "assign"
          ? "Kandidat diurutkan sesuai aturan matching: kompetensi aktif, ketersediaan, beban, lalu skor."
          : "Spesialis atau Technical Lead yang diundang bisa membaca kasus, chat, dan ikut video call."}
      </p>
      {list.isLoading && <Loading />}
      {list.isError && <p className={ui.error}>{errorText(list.error)}</p>}
      {list.data && rows.length === 0 && <Empty title="Tidak ada kandidat">Belum ada mekanik yang terdaftar.</Empty>}
      <div className={s.list} role="radiogroup" aria-label="Kandidat">
        {rows.map((x) => (
          <button
            key={x.mechanicId}
            type="button"
            role="radio"
            aria-checked={pick === x.mechanicId}
            className={ui.choice}
            onClick={() => setPick(x.mechanicId)}
            disabled={mode === "assign" && !x.eligible}
          >
            <strong>
              {x.name} · L{x.level} · {x.homeSite}
            </strong>
            <span>
              {x.eligible ? `Skor ${x.score}. ${x.reasons.join(", ")}` : (x.ineligibleReason ?? "Tidak memenuhi syarat")} · {x.activeCases} kasus aktif
            </span>
          </button>
        ))}
      </div>
      <Errors error={a.error} />
      <div className={ui.actions}>
        <button type="button" className={ui.secondary} onClick={onClose}>
          Batal
        </button>
        <button type="button" className={ui.primary} disabled={!pick || a.busy} onClick={() => a.run(path, { mechanicId: pick })}>
          {mode === "assign" ? "Tugaskan" : "Undang"}
        </button>
      </div>
    </Dialog>
  );
}

/* ---------- konfirmasi akses site oleh PIC (AP-07) ---------- */

export function AccessDialog({ open, onClose, c }: { open: boolean; onClose: () => void; c: CaseDetail }) {
  const req = c.clientSite.accessRequirements ?? {};
  const [f, setF] = useState({ induction: req.induction ?? "", escort: "", entryPermit: req.permit ?? "", notes: "" });
  const a = useCaseAction(c.id, onClose);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((v) => ({ ...v, [k]: e.target.value }));
  if (!c.dispatch) return null;
  return (
    <Dialog open={open} onClose={onClose} title="Konfirmasi jadwal dan akses site">
      <p className={ui.dialogText}>
        Tim dijadwalkan berangkat {dateTime(c.dispatch.scheduledAt, c.clientSite.timezone)}. Isi info akses agar tim bisa masuk area unit.
      </p>
      <form
        className={ui.stack}
        onSubmit={(e) => {
          e.preventDefault();
          if (!f.induction.trim() || !f.escort.trim()) return a.setError("Info induksi dan pendamping wajib diisi.");
          a.run(`/dispatches/${c.dispatch!.id}/actions/confirm-access`, f);
        }}
      >
        <Field label="Info induksi" htmlFor="acc-ind">
          <input id="acc-ind" className={ui.input} value={f.induction} onChange={set("induction")} />
        </Field>
        <Field label="Pendamping di site (nama dan kontak)" htmlFor="acc-esc">
          <input id="acc-esc" className={ui.input} value={f.escort} onChange={set("escort")} />
        </Field>
        <Field label="Izin masuk" htmlFor="acc-permit">
          <input id="acc-permit" className={ui.input} value={f.entryPermit} onChange={set("entryPermit")} />
        </Field>
        <Field label="Catatan (opsional)" htmlFor="acc-notes">
          <textarea id="acc-notes" className={ui.textarea} rows={2} value={f.notes} onChange={set("notes")} />
        </Field>
        <Errors error={a.error} />
        <div className={ui.actions}>
          <button type="button" className={ui.secondary} onClick={onClose}>
            Batal
          </button>
          <button type="submit" className={ui.primary} disabled={a.busy}>
            Konfirmasi akses
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/* ---------- berita acara digital (FR-K-14) ---------- */

function SignaturePad({ onChange }: { onChange: (dataUrl: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const dirty = useRef(false);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ratio = window.devicePixelRatio || 1;
    cv.width = cv.clientWidth * ratio;
    cv.height = cv.clientHeight * ratio;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#2c2e34";
  }, []);
  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  return (
    <div className={ui.field}>
      <span className={ui.label} id="sign-label">
        Tanda tangan
      </span>
      <canvas
        ref={ref}
        className={s.sign}
        aria-labelledby="sign-label"
        role="img"
        onPointerDown={(e) => {
          drawing.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          const ctx = e.currentTarget.getContext("2d");
          const [x, y] = pos(e);
          ctx?.beginPath();
          ctx?.moveTo(x, y);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const ctx = e.currentTarget.getContext("2d");
          const [x, y] = pos(e);
          ctx?.lineTo(x, y);
          ctx?.stroke();
          dirty.current = true;
        }}
        onPointerUp={(e) => {
          drawing.current = false;
          if (dirty.current) onChange(e.currentTarget.toDataURL("image/png"));
        }}
      />
      <div>
        <button
          type="button"
          className={ui.ghost}
          onClick={() => {
            const cv = ref.current;
            cv?.getContext("2d")?.clearRect(0, 0, cv.width, cv.height);
            dirty.current = false;
            onChange(null);
          }}
        >
          Hapus tanda tangan
        </button>
      </div>
    </div>
  );
}

export function SignReportDialog({ open, onClose, c, me }: { open: boolean; onClose: () => void; c: CaseDetail; me: { name: string } }) {
  const [signerName, setSigner] = useState(me.name);
  const [signature, setSignature] = useState<string | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const a = useCaseAction(c.id, onClose);
  return (
    <Dialog open={open} onClose={onClose} title="Tanda tangan berita acara" wide>
      <p className={ui.dialogText}>
        Dengan menandatangani, Anda menyatakan perbaikan {c.unit.unitCode} sudah dikerjakan dan test run lolos. Kasus akan ditutup dan laporan layanan tersedia.
      </p>
      <form
        className={ui.stack}
        onSubmit={(e) => {
          e.preventDefault();
          if (!signature) return a.setError("Tanda tangan belum dibuat.");
          if (!rating) return a.setError("Beri rating 1 sampai 5.");
          a.run(`/cases/${c.id}/actions/sign-report`, { signerName, signature, rating, comment });
        }}
      >
        <Field label="Nama penanda tangan" htmlFor="sign-name">
          <input id="sign-name" className={ui.input} value={signerName} onChange={(e) => setSigner(e.target.value)} />
        </Field>
        {open && <SignaturePad onChange={setSignature} />}
        <Rating value={rating} onChange={setRating} />
        <Field label="Komentar (opsional)" htmlFor="sign-comment">
          <textarea id="sign-comment" className={ui.textarea} rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
        </Field>
        <Errors error={a.error} />
        <div className={ui.actions}>
          <button type="button" className={ui.secondary} onClick={onClose}>
            Batal
          </button>
          <button type="submit" className={ui.primary} disabled={a.busy}>
            Tanda tangani dan tutup kasus
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/* ---------- draf KB dari kasus (FR-M-18) ---------- */

export function KbDraftDialog({ open, onClose, c, onCreated }: { open: boolean; onClose: () => void; c: CaseDetail; onCreated: (id: string) => void }) {
  const d = c.diagnosis;
  const [f, setF] = useState({
    title: `${c.unit.modelFamily}: ${d?.rootCauseComponent ?? SYSTEM_LABEL[c.symptomCategory]}`,
    modelFamily: c.unit.modelFamily as ModelFamily,
    system: (d?.rootCauseSystem ?? c.symptomCategory) as SystemArea,
    faultCodes: c.faultCodes.join(", "),
    symptoms: c.symptomText,
    steps: [d?.rootCause && `Akar masalah: ${d.rootCause}`, d?.action && `Tindakan: ${d.action}`, ...c.steps.map((x) => `${x.seq}. ${x.instruction}${x.referenceValue ? ` (acuan ${x.referenceValue})` : ""}`)]
      .filter(Boolean)
      .join("\n"),
    safetyNotes: "",
  });
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () =>
      api.post<{ id: string }>("/kb/articles", {
        ...f,
        faultCodes: f.faultCodes
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
        sourceCaseIds: [c.id],
      }),
    onSuccess: (r) => {
      onClose();
      onCreated(r.id);
    },
    onError: (e) => setError(errorText(e)),
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((v) => ({ ...v, [k]: e.target.value }));
  return (
    <Dialog open={open} onClose={onClose} title="Draf artikel knowledge base" wide>
      <p className={ui.dialogText}>Artikel dianonimkan: jangan tulis nama klien atau site. Publikasi direview Technical Lead yang bukan penulis.</p>
      <form
        className={ui.stack}
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Judul" htmlFor="kb-title">
          <input id="kb-title" className={ui.input} value={f.title} onChange={set("title")} />
        </Field>
        <div className={ui.grid3}>
          <Field label="Model family" htmlFor="kb-mf">
            <select id="kb-mf" className={ui.select} value={f.modelFamily} onChange={set("modelFamily")}>
              {MODEL_FAMILIES.map((x) => (
                <option key={x} value={x}>
                  {MODEL_FAMILY_LABEL[x]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Sistem" htmlFor="kb-sys">
            <select id="kb-sys" className={ui.select} value={f.system} onChange={set("system")}>
              {SYSTEMS.map((x) => (
                <option key={x} value={x}>
                  {SYSTEM_LABEL[x]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Kode error (pisahkan koma)" htmlFor="kb-codes">
            <input id="kb-codes" className={ui.input} value={f.faultCodes} onChange={set("faultCodes")} />
          </Field>
        </div>
        <Field label="Gejala" htmlFor="kb-sym">
          <textarea id="kb-sym" className={ui.textarea} rows={2} value={f.symptoms} onChange={set("symptoms")} />
        </Field>
        <Field label="Langkah penanganan" htmlFor="kb-steps">
          <textarea id="kb-steps" className={ui.textarea} rows={6} value={f.steps} onChange={set("steps")} />
        </Field>
        <Field label="Catatan keselamatan" htmlFor="kb-safety">
          <textarea id="kb-safety" className={ui.textarea} rows={2} value={f.safetyNotes} onChange={set("safetyNotes")} />
        </Field>
        <Errors error={error} />
        <div className={ui.actions}>
          <button type="button" className={ui.secondary} onClick={onClose}>
            Batal
          </button>
          <button type="submit" className={ui.primary} disabled={save.isPending}>
            Simpan draf
          </button>
        </div>
      </form>
    </Dialog>
  );
}
