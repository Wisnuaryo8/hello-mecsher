"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  computePriority,
  createCaseSchema,
  DEFAULT_SLA,
  slaMinutes,
  SYSTEMS,
  SYSTEM_LABEL,
  UNIT_STATUSES,
  UNIT_STATUS_HINT,
  UNIT_STATUS_LABEL,
  type SystemArea,
  type UnitStatus,
} from "@mecsher/domain";
import { QrScanner, tokenFromQr } from "@/components/common/QrScanner";
import { ErrorBox, Field, Glyph, Loading, Notice, PageHead, PriorityTag, ui, WarrantyTag } from "@/components/ui";
import { api, ApiError, compressImage, errorText, fileUrl, newId, upload } from "@/lib/api";
import { useFieldSettings } from "@/lib/field";
import { duration, number } from "@/lib/format";
import { useMe } from "@/lib/session";
import type { Unit } from "@/lib/types";
import w from "./lapor.module.css";

type Evidence = { key: string; name: string; mime: string; preview: string | null; id?: string; state: "uploading" | "done" | "failed" };
type Draft = {
  step: number;
  unitId: string;
  emergency: boolean | null;
  unitStatus: UnitStatus | "";
  safetyFlag: boolean;
  symptomCategory: SystemArea | "";
  symptomText: string;
  faultCodes: string[];
  hourMeter: string;
  files: Evidence[];
  idempotencyKey: string;
  queued?: boolean;
};

const STEPS = ["Unit", "Keselamatan", "Status unit", "Gejala", "Bukti", "Kirim"];
const blank = (): Draft => ({
  step: 0,
  unitId: "",
  emergency: null,
  unitStatus: "",
  safetyFlag: false,
  symptomCategory: "",
  symptomText: "",
  faultCodes: [],
  hourMeter: "",
  files: [],
  idempotencyKey: newId(),
});

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <ReportWizard />
    </Suspense>
  );
}

function ReportWizard() {
  const me = useMe().data;
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const field = useFieldSettings();
  const units = useQuery({ queryKey: ["units"], queryFn: () => api.get<Unit[]>("/units") });
  const storageKey = me ? `mecsher-draft-${me.id}` : "";
  const [d, setD] = useState<Draft>(blank);
  const [restored, setRestored] = useState(false);
  const [scanning, setScanning] = useState(params.get("scan") === "1");
  const [qrError, setQrError] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const loaded = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Draf tersimpan di browser bila sinyal hilang (FR-K-20).
  useEffect(() => {
    if (!storageKey || loaded.current) return;
    loaded.current = true;
    const raw = localStorage.getItem(storageKey);
    if (raw && !params.get("qr")) {
      try {
        const saved = JSON.parse(raw) as Draft;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time restore from localStorage after mount
        setD({ ...saved, files: saved.files.filter((f) => f.state === "done").map((f) => ({ ...f, preview: f.mime.startsWith("image/") && f.id ? f.preview : null })) });
        setRestored(true);
      } catch {
        localStorage.removeItem(storageKey);
      }
    }
  }, [storageKey, params]);

  useEffect(() => {
    if (!storageKey || !loaded.current) return;
    if (d.unitId || d.symptomText) localStorage.setItem(storageKey, JSON.stringify(d));
  }, [d, storageKey]);

  const unit = units.data?.find((u) => u.id === d.unitId);
  const update = (patch: Partial<Draft>) => setD((v) => ({ ...v, ...patch }));
  const go = (step: number) => {
    setError("");
    update({ step });
    requestAnimationFrame(() => headingRef.current?.focus());
  };

  const pickUnit = useCallback((u: Unit) => setD((v) => ({ ...v, unitId: u.id, hourMeter: v.unitId === u.id && v.hourMeter ? v.hourMeter : String(u.hourMeter), step: 1 })), []);

  const resolveQr = useCallback(
    async (text: string) => {
      try {
        const u = await api.get<Unit>(`/units/by-qr/${encodeURIComponent(tokenFromQr(text))}`);
        setQrError("");
        pickUnit(u);
      } catch (e) {
        setQrError(errorText(e));
      }
      setScanning(false);
    },
    [pickUnit],
  );

  // Dari halaman Unit Saya: /klien/lapor?unit=ID langsung memilih unit.
  const unitParam = params.get("unit");
  useEffect(() => {
    if (!unitParam) return;
    api
      .get<Unit>(`/units/${unitParam}`)
      .then(pickUnit)
      .catch(() => undefined);
  }, [unitParam, pickUnit]);

  const qrParam = params.get("qr");
  useEffect(() => {
    if (!qrParam) return;
    api
      .get<Unit>(`/units/by-qr/${encodeURIComponent(tokenFromQr(qrParam))}`)
      .then(pickUnit)
      .catch((e: unknown) => setQrError(errorText(e)));
  }, [qrParam, pickUnit]);

  async function addFiles(list: FileList | null) {
    if (!list) return;
    const max = field.data?.maxAttachments ?? 10;
    const room = max - d.files.length;
    if (room <= 0) return setError(`Maksimal ${max} file.`);
    const picked = Array.from(list).slice(0, room);
    const items: Evidence[] = picked.map((f) => ({ key: newId(), name: f.name, mime: f.type, preview: f.type.startsWith("image/") || f.type.startsWith("video/") ? URL.createObjectURL(f) : null, state: "uploading" }));
    setD((v) => ({ ...v, files: [...v.files, ...items] }));
    await Promise.all(
      picked.map(async (f, i) => {
        const key = items[i].key;
        try {
          if (f.size > 60 * 1024 * 1024) throw new Error("File lebih dari 60 MB.");
          const up = await upload(await compressImage(f), f.name);
          setD((v) => ({ ...v, files: v.files.map((x) => (x.key === key ? { ...x, id: up.id, state: "done", preview: x.mime.startsWith("image/") ? fileUrl(up.url) : x.preview } : x)) }));
        } catch {
          setD((v) => ({ ...v, files: v.files.map((x) => (x.key === key ? { ...x, state: "failed" } : x)) }));
        }
      }),
    );
  }

  const submit = useCallback(async () => {
    setError("");
    const input = {
      unitId: d.unitId,
      emergency: !!d.emergency,
      unitStatus: d.unitStatus,
      safetyFlag: d.safetyFlag,
      symptomCategory: d.symptomCategory,
      symptomText: d.symptomText,
      faultCodes: d.faultCodes,
      hourMeter: d.hourMeter,
      attachmentIds: d.files.filter((f) => f.state === "done" && f.id).map((f) => f.id!),
    };
    const parsed = createCaseSchema.safeParse(input);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Periksa kembali isian laporan.");
    setSending(true);
    try {
      const c = await api.post<{ id: string }>("/cases", parsed.data, { "idempotency-key": d.idempotencyKey });
      localStorage.removeItem(storageKey);
      void qc.invalidateQueries({ queryKey: ["cases"] });
      router.replace(`/klien/kasus/${c.id}`);
    } catch (e) {
      setSending(false);
      if (e instanceof ApiError && e.status === 0) {
        setD((v) => ({ ...v, queued: true }));
        setError("");
      } else setError(errorText(e));
    }
  }, [d, qc, router, storageKey]);

  // Kirim otomatis saat sinyal kembali.
  useEffect(() => {
    if (!d.queued) return;
    const retry = () => void submit();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [d.queued, submit]);

  if (!me) return <Loading />;

  const priority = unit && d.unitStatus ? computePriority(d.unitStatus, unit.criticality, d.safetyFlag) : null;
  const acceptMin = priority ? slaMinutes(DEFAULT_SLA, "ACCEPT", priority.priority, "A") : null;
  const site = me.sites.find((s) => s.id === unit?.clientSite.id) ?? me.sites[0];
  const uploading = d.files.some((f) => f.state === "uploading");

  const canNext = [
    !!d.unitId,
    d.emergency !== null,
    !!d.unitStatus,
    !!d.symptomCategory && d.symptomText.trim().length > 0 && d.hourMeter !== "",
    !uploading,
    true,
  ][d.step];

  function addCode() {
    const v = codeInput.trim().toUpperCase();
    if (v && !d.faultCodes.includes(v) && d.faultCodes.length < 10) update({ faultCodes: [...d.faultCodes, v] });
    setCodeInput("");
  }

  return (
    <div className={w.panel}>
      <PageHead title="Lapor kerusakan" sub={unit ? `${unit.unitCode} Komatsu ${unit.model}, ${unit.clientSite.name}` : "Pilih unit yang bermasalah."} />

      {restored && (
        <Notice>
          Draf laporan sebelumnya dipulihkan.{" "}
          <button
            type="button"
            className={ui.textLink}
            onClick={() => {
              localStorage.removeItem(storageKey);
              setD(blank());
              setRestored(false);
            }}
          >
            Mulai laporan baru
          </button>
        </Notice>
      )}
      {d.queued && (
        <Notice tone="danger">
          <strong>Sinyal hilang.</strong> Laporan tersimpan di perangkat ini dan dikirim otomatis saat online kembali. Jangan tutup halaman ini.{" "}
          <button type="button" className={ui.textLink} onClick={() => void submit()}>
            Coba kirim sekarang
          </button>
        </Notice>
      )}

      <div style={{ marginTop: 16 }}>
        <div className={w.progress} aria-hidden>
          {STEPS.map((s, i) => (
            <span key={s} data-on={i <= d.step} />
          ))}
        </div>
        <p className={w.stepLabel}>
          Langkah {d.step + 1} dari {STEPS.length}
        </p>
      </div>

      <form
        className={w.body}
        onSubmit={(e) => {
          e.preventDefault();
          if (d.step < STEPS.length - 1) {
            if (canNext) go(d.step + 1);
          } else void submit();
        }}
      >
        <h2 ref={headingRef} tabIndex={-1} style={{ fontWeight: 600, fontSize: 20, outline: "none" }}>
          {STEPS[d.step]}
        </h2>

        {/* 1. Unit */}
        {d.step === 0 && (
          <>
            {scanning ? (
              <QrScanner onResult={(t) => void resolveQr(t)} onCancel={() => setScanning(false)} />
            ) : (
              <div>
                <button type="button" className={`${ui.primary} ${ui.big}`} onClick={() => setScanning(true)}>
                  <Glyph name="qr" size={22} />
                  Scan QR di unit
                </button>
              </div>
            )}
            {qrError && <Notice tone="danger">{qrError}</Notice>}
            {!scanning && (
              <>
                <p className={ui.label}>Atau pilih unit</p>
                {units.isLoading && <Loading />}
                {units.isError && <ErrorBox error={units.error} onRetry={() => void units.refetch()} />}
                {units.data?.length === 0 && <p className={ui.hint}>Belum ada unit di site Anda. Hubungi PIC klien.</p>}
                <div className={w.units} role="radiogroup" aria-label="Unit">
                  {units.data?.map((u) => (
                    <button key={u.id} type="button" role="radio" aria-checked={d.unitId === u.id} className={w.unitTile} onClick={() => pickUnit(u)}>
                      <strong>{u.unitCode}</strong>
                      <span>
                        Komatsu {u.model} · {u.clientSite.name}
                      </span>
                      <WarrantyTag covered={u.warranty.active} label={u.warranty.active ? "Garansi Plus aktif" : "Di luar cakupan Garansi Plus"} />
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        )}

        {/* 2. Keselamatan */}
        {d.step === 1 && (
          <>
            <p className={ui.dialogText}>Ada cedera, api, atau bahaya langsung di lokasi unit?</p>
            <div className={w.danger} role="radiogroup" aria-label="Bahaya langsung">
              <button type="button" role="radio" aria-checked={d.emergency === true} className={`${w.bigChoice} ${w.bigChoiceDanger}`} onClick={() => update({ emergency: true })}>
                <strong>Ya, ada bahaya</strong>
                <span>Cedera, api, atau kondisi berbahaya</span>
              </button>
              <button type="button" role="radio" aria-checked={d.emergency === false} className={w.bigChoice} onClick={() => update({ emergency: false })}>
                <strong>Tidak ada</strong>
                <span>Lanjut melapor kerusakan</span>
              </button>
            </div>
            {d.emergency && (
              <Notice tone="danger">
                <strong>Jalankan prosedur darurat site sekarang.</strong> Hentikan unit, amankan area, dan hubungi ERT.
                <br />
                {site?.ertContact}
                <br />
                Laporan tetap bisa dikirim. Aplikasi hanya menampilkan kontak dan mencatat.
              </Notice>
            )}
          </>
        )}

        {/* 3. Status unit */}
        {d.step === 2 && (
          <>
            <div className={ui.choices} role="radiogroup" aria-label="Status unit">
              {UNIT_STATUSES.map((st) => (
                <button key={st} type="button" role="radio" aria-checked={d.unitStatus === st} className={ui.choice} onClick={() => update({ unitStatus: st })}>
                  <strong>{UNIT_STATUS_LABEL[st]}</strong>
                  <span>{UNIT_STATUS_HINT[st]}</span>
                </button>
              ))}
            </div>
            <label className={ui.check}>
              <input type="checkbox" checked={d.safetyFlag} onChange={(e) => update({ safetyFlag: e.target.checked })} />
              Ada kebocoran besar, overheat ekstrem, atau rem/kemudi tidak berfungsi
            </label>
            {d.safetyFlag && (
              <Notice tone="danger">
                <strong>Hentikan dan amankan unit.</strong> Turunkan attachment, matikan engine, cabut kunci, dan jauhkan orang dari unit. Laporan otomatis menjadi P1.
              </Notice>
            )}
          </>
        )}

        {/* 4. Gejala */}
        {d.step === 3 && (
          <>
            <div className={ui.field}>
              <span className={ui.label} id="sym-cat">
                Kategori gejala
              </span>
              <div className={ui.choices} role="radiogroup" aria-labelledby="sym-cat">
                {SYSTEMS.map((x) => (
                  <button key={x} type="button" role="radio" aria-checked={d.symptomCategory === x} className={ui.choice} style={{ minHeight: 52 }} onClick={() => update({ symptomCategory: x })}>
                    <strong>{SYSTEM_LABEL[x]}</strong>
                  </button>
                ))}
              </div>
            </div>
            <Field label="Deskripsi gejala" htmlFor="sym-text" hint="Apa yang terjadi, sejak kapan, dan dalam kondisi apa.">
              <textarea id="sym-text" className={ui.textarea} rows={4} value={d.symptomText} onChange={(e) => update({ symptomText: e.target.value })} placeholder="Contoh: boom turun perlahan saat ditahan, muncul setelah ganti shift" />
            </Field>
            <div className={ui.field}>
              <label className={ui.label} htmlFor="codes">
                Kode error di monitor (opsional)
              </label>
              <div className={ui.row}>
                <input
                  id="codes"
                  className={ui.input}
                  style={{ maxWidth: 220 }}
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === ",") {
                      e.preventDefault();
                      addCode();
                    }
                  }}
                  placeholder="Contoh: E-02"
                />
                <button type="button" className={ui.secondary} onClick={addCode} disabled={!codeInput.trim()}>
                  Tambah kode
                </button>
              </div>
              {d.faultCodes.length > 0 && (
                <div className={w.chipInput}>
                  {d.faultCodes.map((c) => (
                    <span key={c} className={w.chip}>
                      {c}
                      <button type="button" aria-label={`Hapus kode ${c}`} onClick={() => update({ faultCodes: d.faultCodes.filter((x) => x !== c) })}>
                        <Glyph name="close" size={14} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
            <Field label="Hour meter (HM)" htmlFor="hm" hint={unit ? `HM terakhir tercatat ${number(unit.hourMeter)}` : undefined}>
              <input id="hm" className={ui.input} style={{ maxWidth: 220 }} inputMode="numeric" value={d.hourMeter} onChange={(e) => update({ hourMeter: e.target.value.replace(/[^\d]/g, "") })} />
            </Field>
          </>
        )}

        {/* 5. Bukti */}
        {d.step === 4 && (
          <>
            <p className={ui.dialogText}>Foto, video, atau rekaman suara mesin. Opsional, maksimal {field.data?.maxAttachments ?? 10} file. Foto dikompres di HP sebelum dikirim.</p>
            <div className={w.files}>
              {d.files.map((f) => (
                <div key={f.key} className={w.file}>
                  {f.preview && f.mime.startsWith("image/") ? (
                    // eslint-disable-next-line @next/next/no-img-element -- local preview or uploaded file
                    <img src={f.preview} alt={f.name} width={110} height={110} />
                  ) : f.preview && f.mime.startsWith("video/") ? (
                    <video src={f.preview} muted width={110} height={110} />
                  ) : (
                    <p>{f.name}</p>
                  )}
                  <button type="button" className={w.fileRemove} aria-label={`Hapus ${f.name}`} onClick={() => update({ files: d.files.filter((x) => x.key !== f.key) })}>
                    <Glyph name="close" size={16} />
                  </button>
                  {f.state !== "done" && <span className={w.fileState}>{f.state === "uploading" ? "Mengunggah..." : "Gagal. Hapus lalu coba lagi"}</span>}
                </div>
              ))}
              {d.files.length < (field.data?.maxAttachments ?? 10) && (
                <label className={w.addFile}>
                  <Glyph name="camera" size={26} />
                  Tambah foto atau video
                  <input type="file" accept="image/*,video/*,audio/*" multiple className="sr-only" onChange={(e) => void addFiles(e.target.files)} />
                </label>
              )}
            </div>
          </>
        )}

        {/* 6. Kirim */}
        {d.step === 5 && unit && (
          <>
            <div className={w.summaryPrio}>
              {priority && <PriorityTag priority={priority.priority} />}
              <span className={ui.small}>
                Perkiraan prioritas dari status unit dan kekritisan {unit.criticality}
                {acceptMin ? `. Target penerimaan oleh spesialis ${duration(acceptMin)}.` : "."} Prioritas final ditetapkan sistem.
              </span>
            </div>
            <dl className={ui.facts}>
              <dt>Unit</dt>
              <dd>
                {unit.unitCode} · Komatsu {unit.model} · S/N {unit.serialNo}
              </dd>
              <dt>Site</dt>
              <dd>{unit.clientSite.name}</dd>
              <dt>Garansi Plus</dt>
              <dd>
                <WarrantyTag covered={unit.warranty.active} label={unit.warranty.active ? unit.warranty.label : "Di luar cakupan Garansi Plus"} />
              </dd>
              <dt>Bahaya langsung</dt>
              <dd>{d.emergency ? "Ya" : "Tidak"}</dd>
              <dt>Status unit</dt>
              <dd>
                {d.unitStatus && UNIT_STATUS_LABEL[d.unitStatus]}
                {d.safetyFlag && ", bendera keselamatan"}
              </dd>
              <dt>Gejala</dt>
              <dd>
                {d.symptomCategory && SYSTEM_LABEL[d.symptomCategory]}: {d.symptomText}
              </dd>
              <dt>Kode error</dt>
              <dd>{d.faultCodes.join(", ") || "-"}</dd>
              <dt>HM</dt>
              <dd>{d.hourMeter ? number(Number(d.hourMeter)) : "-"}</dd>
              <dt>Bukti</dt>
              <dd>{d.files.filter((f) => f.state === "done").length} file</dd>
            </dl>
            {!unit.warranty.active && <Notice>Unit di luar cakupan Garansi Plus. Laporan tetap dibuat, dan coordinator menentukan tindak lanjut.</Notice>}
          </>
        )}

        {error && (
          <p className={ui.error} role="alert">
            {error}
          </p>
        )}

        <div className={w.footer}>
          {d.step > 0 ? (
            <button type="button" className={ui.secondary} onClick={() => go(d.step - 1)}>
              Kembali
            </button>
          ) : (
            <span />
          )}
          {d.step < STEPS.length - 1 ? (
            <button type="submit" className={ui.primary} disabled={!canNext}>
              Lanjut
            </button>
          ) : (
            <button type="submit" className={`${ui.primary} ${ui.big}`} disabled={sending || uploading}>
              {sending ? "Mengirim..." : "Kirim laporan"}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
