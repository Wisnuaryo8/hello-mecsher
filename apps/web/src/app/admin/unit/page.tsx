"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CRITICALITIES, CRITICALITY_LABEL, MODEL_FAMILIES, MODEL_FAMILY_LABEL, type Criticality, type ModelFamily } from "@mecsher/domain";
import p from "@/components/common/page.module.css";
import { Dialog, Empty, ErrorBox, Field, Loading, Notice, PageHead, ui, WarrantyTag } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { dateOnly, number } from "@/lib/format";
import { useMe } from "@/lib/session";
import type { Unit } from "@/lib/types";

type SiteOpt = { id: string; name: string; client: string };
type ImportResult = { created: number; updated: number; errors: { line: number; message: string }[] };

const CSV_EXAMPLE = "site,unit_code,model_family,model,serial_no,year,hour_meter,criticality\nSite Demo Pit Utara,EX-09,PC,PC1250-11,DEMO-PC1250-0009,2023,6400,A";

/** Unit, Garansi Plus, stiker QR, dan impor CSV (FR-A-09, FR-A-10). */
export default function Units() {
  const me = useMe().data;
  const q = useQuery({ queryKey: ["units"], queryFn: () => api.get<Unit[]>("/units") });
  const clients = useQuery({
    queryKey: ["clients"],
    queryFn: () => api.get<{ name: string; sites: { id: string; name: string }[] }[]>("/admin/clients"),
    enabled: me?.role === "SUPER_ADMIN",
  });
  const [search, setSearch] = useState("");
  const [edit, setEdit] = useState<Unit | "new" | null>(null);
  const [warranty, setWarranty] = useState<Unit | null>(null);
  const [qr, setQr] = useState<Unit | null>(null);
  const [csv, setCsv] = useState(false);
  const admin = me?.role === "SUPER_ADMIN";
  const sites: SiteOpt[] = (clients.data ?? []).flatMap((c) => c.sites.map((s) => ({ id: s.id, name: s.name, client: c.name })));
  const term = search.trim().toLowerCase();
  const rows = (q.data ?? []).filter((u) => !term || `${u.unitCode} ${u.model} ${u.serialNo} ${u.clientSite.name}`.toLowerCase().includes(term));

  return (
    <>
      <PageHead title="Unit dan Garansi Plus" sub="Unit Komatsu milik klien. Hanya unit dengan Garansi Plus aktif yang dilayani gratis.">
        {admin && (
          <>
            <button type="button" className={ui.secondary} onClick={() => setCsv(true)}>
              Impor CSV
            </button>
            <button type="button" className={ui.primary} onClick={() => setEdit("new")}>
              Tambah unit
            </button>
          </>
        )}
      </PageHead>
      <div className={p.toolbar}>
        <div className={p.search}>
          <Field label="Cari unit" htmlFor="au-q">
            <input id="au-q" className={ui.input} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Kode unit, model, nomor seri, atau site" />
          </Field>
        </div>
      </div>
      {q.isLoading && <Loading />}
      {q.isError && <ErrorBox error={q.error} onRetry={() => void q.refetch()} />}
      {q.data && rows.length === 0 && <Empty title="Tidak ada unit" />}
      {rows.length > 0 && (
        <div className={`${ui.card} ${ui.tableWrap}`}>
          <table className={ui.table}>
            <caption className="sr-only">Unit</caption>
            <thead>
              <tr>
                <th scope="col">Unit</th>
                <th scope="col">Model</th>
                <th scope="col">Site</th>
                <th scope="col">HM</th>
                <th scope="col">Kekritisan</th>
                <th scope="col">Garansi Plus</th>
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
                    <span className={ui.muted}>
                      {MODEL_FAMILY_LABEL[u.modelFamily]} · {u.year}
                    </span>
                  </td>
                  <td>{u.clientSite.name}</td>
                  <td className={ui.mono}>{number(u.hourMeter)}</td>
                  <td>{CRITICALITY_LABEL[u.criticality]}</td>
                  <td>
                    <WarrantyTag covered={u.warranty.active} label={u.warranty.active ? `Aktif s.d. ${dateOnly(u.warranty.endDate)}` : "Di luar cakupan"} />
                  </td>
                  <td>
                    <div className={ui.row} style={{ flexWrap: "nowrap" }}>
                      <button type="button" className={ui.ghost} onClick={() => setQr(u)}>
                        QR
                      </button>
                      {admin && (
                        <>
                          <button type="button" className={ui.ghost} onClick={() => setWarranty(u)}>
                            Garansi
                          </button>
                          <button type="button" className={ui.ghost} onClick={() => setEdit(u)}>
                            Ubah
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {edit && <UnitDialog unit={edit === "new" ? null : edit} sites={sites} onClose={() => setEdit(null)} />}
      {warranty && <WarrantyDialog unit={warranty} onClose={() => setWarranty(null)} />}
      {csv && <CsvDialog onClose={() => setCsv(false)} />}
      {qr && (
        <Dialog open onClose={() => setQr(null)} title={`Stiker QR ${qr.unitCode}`}>
          <div className={ui.stack} style={{ alignItems: "center", textAlign: "center" }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- PNG generated by the API */}
            <img src={`/api/v1/units/${qr.id}/qr.png?origin=${encodeURIComponent(window.location.origin)}`} alt={`Kode QR unit ${qr.unitCode}`} width={240} height={240} />
            <p className={ui.dialogText}>
              <strong>{qr.unitCode}</strong> · Komatsu {qr.model} · S/N {qr.serialNo}
            </p>
            <p className={ui.small}>Pindai dari Portal Klien untuk langsung melapor kerusakan unit ini. Tempel di kabin operator.</p>
            <a className={ui.secondary} href={`/api/v1/units/${qr.id}/qr.png?origin=${encodeURIComponent(window.location.origin)}`} download={`qr-${qr.unitCode}.png`}>
              Unduh PNG
            </a>
          </div>
        </Dialog>
      )}
    </>
  );
}

function UnitDialog({ unit, sites, onClose }: { unit: Unit | null; sites: SiteOpt[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    clientSiteId: unit?.clientSite.id ?? sites[0]?.id ?? "",
    unitCode: unit?.unitCode ?? "",
    modelFamily: (unit?.modelFamily ?? "PC") as ModelFamily,
    model: unit?.model ?? "",
    serialNo: unit?.serialNo ?? "",
    year: String(unit?.year ?? new Date().getFullYear()),
    hourMeter: String(unit?.hourMeter ?? 0),
    criticality: (unit?.criticality ?? "B") as Criticality,
  });
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => (unit ? api.put(`/admin/units/${unit.id}`, f) : api.post("/admin/units", f)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["units"] });
      onClose();
    },
    onError: (e) => setError(errorText(e)),
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog open onClose={onClose} title={unit ? `Ubah ${unit.unitCode}` : "Tambah unit"} wide>
      <form
        className={ui.stack}
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Site klien" htmlFor="u-site">
          <select id="u-site" className={ui.select} value={f.clientSiteId} onChange={set("clientSiteId")}>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.client} · {s.name}
              </option>
            ))}
          </select>
        </Field>
        <div className={ui.grid3}>
          <Field label="Kode unit" htmlFor="u-code">
            <input id="u-code" className={ui.input} value={f.unitCode} onChange={set("unitCode")} />
          </Field>
          <Field label="Model family" htmlFor="u-fam">
            <select id="u-fam" className={ui.select} value={f.modelFamily} onChange={set("modelFamily")}>
              {MODEL_FAMILIES.map((m) => (
                <option key={m} value={m}>
                  {MODEL_FAMILY_LABEL[m]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Model" htmlFor="u-model">
            <input id="u-model" className={ui.input} value={f.model} onChange={set("model")} placeholder="PC2000-11" />
          </Field>
          <Field label="Nomor seri" htmlFor="u-sn">
            <input id="u-sn" className={ui.input} value={f.serialNo} onChange={set("serialNo")} />
          </Field>
          <Field label="Tahun" htmlFor="u-year">
            <input id="u-year" className={ui.input} inputMode="numeric" value={f.year} onChange={set("year")} />
          </Field>
          <Field label="Hour meter" htmlFor="u-hm">
            <input id="u-hm" className={ui.input} inputMode="numeric" value={f.hourMeter} onChange={set("hourMeter")} />
          </Field>
        </div>
        <Field label="Kekritisan" htmlFor="u-crit">
          <select id="u-crit" className={ui.select} value={f.criticality} onChange={set("criticality")}>
            {CRITICALITIES.map((c) => (
              <option key={c} value={c}>
                {CRITICALITY_LABEL[c]}
              </option>
            ))}
          </select>
        </Field>
        {error && (
          <p className={ui.error} role="alert">
            {error}
          </p>
        )}
        <div className={ui.actions}>
          <button type="button" className={ui.secondary} onClick={onClose}>
            Batal
          </button>
          <button type="submit" className={ui.primary} disabled={save.isPending}>
            Simpan unit
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function WarrantyDialog({ unit, onClose }: { unit: Unit; onClose: () => void }) {
  const qc = useQueryClient();
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ warrantyNo: "", startDate: today, endDate: "", hmLimit: "" });
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api.post(`/admin/units/${unit.id}/warranties`, { ...f, hmLimit: f.hmLimit ? Number(f.hmLimit) : null }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["units"] });
      onClose();
    },
    onError: (e) => setError(errorText(e)),
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog open onClose={onClose} title={`Garansi Plus ${unit.unitCode}`}>
      <form
        className={ui.stack}
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Notice>
          Status saat ini: {unit.warranty.active ? `aktif sampai ${dateOnly(unit.warranty.endDate)}` : "di luar cakupan"}. Integrasi otomatis dengan sistem garansi dikerjakan setelah prototype; di sini garansi dicatat manual.
        </Notice>
        <Field label="Nomor Garansi Plus" htmlFor="w-no">
          <input id="w-no" className={ui.input} value={f.warrantyNo} onChange={set("warrantyNo")} />
        </Field>
        <div className={ui.grid3}>
          <Field label="Mulai" htmlFor="w-start">
            <input id="w-start" type="date" className={ui.input} value={f.startDate} onChange={set("startDate")} />
          </Field>
          <Field label="Berakhir" htmlFor="w-end">
            <input id="w-end" type="date" className={ui.input} value={f.endDate} onChange={set("endDate")} />
          </Field>
          <Field label="Batas HM (opsional)" htmlFor="w-hm">
            <input id="w-hm" className={ui.input} inputMode="numeric" value={f.hmLimit} onChange={set("hmLimit")} />
          </Field>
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
          <button type="submit" className={ui.primary} disabled={save.isPending}>
            Simpan garansi
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function CsvDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [csv, setCsv] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState("");
  const run = useMutation({
    mutationFn: () => api.post<ImportResult>("/admin/units/import", { csv }),
    onSuccess: (r) => {
      setResult(r);
      void qc.invalidateQueries({ queryKey: ["units"] });
    },
    onError: (e) => setError(errorText(e)),
  });
  return (
    <Dialog open onClose={onClose} title="Impor unit dari CSV" wide>
      <div className={ui.stack}>
        <p className={ui.small}>Baris pertama berisi nama kolom. Kolom site berisi nama site klien persis. Unit yang sudah ada (site dan kode unit sama) diperbarui.</p>
        <pre className={ui.mono} style={{ background: "var(--surface)", padding: 10, borderRadius: 6, overflowX: "auto", fontSize: 12 }}>
          {CSV_EXAMPLE}
        </pre>
        <label className={ui.secondary} style={{ alignSelf: "flex-start" }}>
          Pilih file .csv
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void e.target.files?.[0]?.text().then(setCsv)} />
        </label>
        <Field label="Isi CSV" htmlFor="csv">
          <textarea id="csv" className={ui.textarea} rows={6} value={csv} onChange={(e) => setCsv(e.target.value)} style={{ fontFamily: "var(--font-mono, monospace)" }} />
        </Field>
        {error && <Notice tone="danger">{error}</Notice>}
        {result && (
          <Notice tone={result.errors.length ? "danger" : "ok"}>
            {result.created} unit baru, {result.updated} diperbarui, {result.errors.length} baris gagal.
            {result.errors.length > 0 && (
              <ul style={{ marginTop: 6 }}>
                {result.errors.map((e) => (
                  <li key={e.line}>
                    Baris {e.line}: {e.message}
                  </li>
                ))}
              </ul>
            )}
          </Notice>
        )}
        <div className={ui.actions}>
          <button type="button" className={ui.secondary} onClick={onClose}>
            Tutup
          </button>
          <button
            type="button"
            className={ui.primary}
            disabled={!csv.trim() || run.isPending}
            onClick={() => {
              setError("");
              setResult(null);
              run.mutate();
            }}
          >
            Impor
          </button>
        </div>
      </div>
    </Dialog>
  );
}
