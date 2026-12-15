"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { MODEL_FAMILIES, MODEL_FAMILY_LABEL, SYSTEMS, SYSTEM_LABEL, type ModelFamily, type SystemArea } from "@mecsher/domain";
import { Dialog, ErrorBox, Field, Loading, Notice, PageHead, ui } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { dateOnly } from "@/lib/format";
import { useMe } from "@/lib/session";
import type { MechanicRow } from "@/lib/types";

type Site = { id: string; code: string; name: string };
type Comp = MechanicRow["competencies"][number];

/** Mekanik internal dan matriks kompetensi (FR-A-11). Kompetensi menentukan kasus yang bisa ditawarkan. */
export default function Mechanics() {
  const me = useMe().data;
  const q = useQuery({ queryKey: ["mechanics"], queryFn: () => api.get<MechanicRow[]>("/admin/mechanics") });
  const sites = useQuery({ queryKey: ["service-sites"], queryFn: () => api.get<Site[]>("/admin/service-sites") });
  const [adding, setAdding] = useState(false);
  const [comp, setComp] = useState<{ mechanic: MechanicRow; c: Comp | null } | null>(null);
  const [done, setDone] = useState("");
  const admin = me?.role === "SUPER_ADMIN";
  if (q.isLoading || !me) return <Loading />;
  if (q.isError || !q.data) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <>
      <PageHead title="Mekanik dan kompetensi" sub="Level sertifikasi dan kompetensi per model family dan sistem. Sertifikat kedaluwarsa otomatis tidak dipakai untuk matching.">
        {admin && (
          <button type="button" className={ui.primary} onClick={() => setAdding(true)}>
            Tambah mekanik
          </button>
        )}
      </PageHead>
      {done && <Notice tone="ok">{done}</Notice>}
      {!admin && <Notice>Di prototype, kompetensi diinput Super Admin. Technical Lead mengusulkan perubahan lewat Super Admin.</Notice>}
      <div className={ui.stack} style={{ marginTop: 12 }}>
        {q.data.map((m) => (
          <section key={m.id} className={ui.card}>
            <div className={ui.cardHead}>
              <h2>
                {m.name} <span className={ui.muted}>· {m.levelLabel} (L{m.level})</span>
              </h2>
              {admin && (
                <button type="button" className={ui.ghost} onClick={() => setComp({ mechanic: m, c: null })}>
                  Tambah kompetensi
                </button>
              )}
            </div>
            <p className={ui.small} style={{ marginBottom: 10 }}>
              {m.homeSite.name} · No. karyawan {m.employeeNo} · {m.email}
            </p>
            {m.competencies.length === 0 ? (
              <p className={ui.small}>Belum ada kompetensi.</p>
            ) : (
              <div className={ui.tableWrap}>
                <table className={ui.table}>
                  <caption className="sr-only">Kompetensi {m.name}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Model family</th>
                      <th scope="col">Sistem</th>
                      <th scope="col">Level</th>
                      <th scope="col">Sertifikat</th>
                      <th scope="col">Berlaku s.d.</th>
                      {admin && (
                        <th scope="col">
                          <span className="sr-only">Aksi</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {m.competencies.map((c) => (
                      <tr key={c.id}>
                        <td>{MODEL_FAMILY_LABEL[c.modelFamily]}</td>
                        <td>{SYSTEM_LABEL[c.system]}</td>
                        <td>L{c.level}</td>
                        <td className={ui.mono}>{c.certificateNo}</td>
                        <td>
                          {dateOnly(c.validUntil)}
                          {!c.active && (
                            <>
                              {" "}
                              <span className={`${ui.tag} ${ui.status}`}>Kedaluwarsa</span>
                            </>
                          )}
                        </td>
                        {admin && (
                          <td>
                            <button type="button" className={ui.ghost} onClick={() => setComp({ mechanic: m, c })}>
                              Ubah
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ))}
      </div>
      {adding && sites.data && (
        <MechanicDialog
          sites={sites.data}
          onClose={() => setAdding(false)}
          onDone={(email) => {
            setAdding(false);
            setDone(`Akun dibuat. Password sementara dikirim ke ${email} (lihat kotak keluar Mode Demo).`);
          }}
        />
      )}
      {comp && <CompetencyDialog mechanic={comp.mechanic} comp={comp.c} onClose={() => setComp(null)} />}
    </>
  );
}

function MechanicDialog({ sites, onClose, onDone }: { sites: Site[]; onClose: () => void; onDone: (email: string) => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ name: "", email: "", role: "SPECIALIST", homeServiceSiteId: sites[0]?.id ?? "", employeeNo: "", level: "3" });
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api.post("/admin/mechanics", f),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["mechanics"] });
      onDone(f.email);
    },
    onError: (e) => setError(errorText(e)),
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog open onClose={onClose} title="Tambah mekanik">
      <form
        className={ui.stack}
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className={ui.grid2}>
          <Field label="Nama" htmlFor="m-name">
            <input id="m-name" className={ui.input} value={f.name} onChange={set("name")} />
          </Field>
          <Field label="Email" htmlFor="m-email">
            <input id="m-email" type="email" className={ui.input} value={f.email} onChange={set("email")} />
          </Field>
          <Field label="Peran" htmlFor="m-role">
            <select id="m-role" className={ui.select} value={f.role} onChange={set("role")}>
              <option value="SPECIALIST">Mekanik spesialis</option>
              <option value="TECH_LEAD">Technical Lead</option>
            </select>
          </Field>
          <Field label="Service site" htmlFor="m-site">
            <select id="m-site" className={ui.select} value={f.homeServiceSiteId} onChange={set("homeServiceSiteId")}>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="No. karyawan" htmlFor="m-no">
            <input id="m-no" className={ui.input} value={f.employeeNo} onChange={set("employeeNo")} />
          </Field>
          <Field label="Level sertifikasi" htmlFor="m-level">
            <select id="m-level" className={ui.select} value={f.level} onChange={set("level")}>
              {[1, 2, 3, 4].map((l) => (
                <option key={l} value={l}>
                  L{l}
                </option>
              ))}
            </select>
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
            Buat akun
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function CompetencyDialog({ mechanic, comp, onClose }: { mechanic: MechanicRow; comp: Comp | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    modelFamily: (comp?.modelFamily ?? "PC") as ModelFamily,
    system: (comp?.system ?? "HYDRAULIC") as SystemArea,
    level: String(comp?.level ?? mechanic.level),
    certificateNo: comp?.certificateNo ?? "",
    validUntil: comp ? comp.validUntil.slice(0, 10) : "",
  });
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => {
      const body = { ...f, mechanicId: mechanic.id };
      return comp ? api.put(`/admin/competencies/${comp.id}`, body) : api.post("/admin/competencies", body);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["mechanics"] });
      onClose();
    },
    onError: (e) => setError(errorText(e)),
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog open onClose={onClose} title={`${comp ? "Ubah" : "Tambah"} kompetensi ${mechanic.name}`}>
      <form
        className={ui.stack}
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className={ui.grid2}>
          <Field label="Model family" htmlFor="c-fam">
            <select id="c-fam" className={ui.select} value={f.modelFamily} onChange={set("modelFamily")}>
              {MODEL_FAMILIES.map((m) => (
                <option key={m} value={m}>
                  {MODEL_FAMILY_LABEL[m]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Sistem" htmlFor="c-sys">
            <select id="c-sys" className={ui.select} value={f.system} onChange={set("system")}>
              {SYSTEMS.map((m) => (
                <option key={m} value={m}>
                  {SYSTEM_LABEL[m]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Level" htmlFor="c-level">
            <select id="c-level" className={ui.select} value={f.level} onChange={set("level")}>
              {[1, 2, 3, 4].map((l) => (
                <option key={l} value={l}>
                  L{l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Berlaku sampai" htmlFor="c-until">
            <input id="c-until" type="date" className={ui.input} value={f.validUntil} onChange={set("validUntil")} />
          </Field>
        </div>
        <Field label="Nomor sertifikat" htmlFor="c-no">
          <input id="c-no" className={ui.input} value={f.certificateNo} onChange={set("certificateNo")} />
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
            Simpan
          </button>
        </div>
      </form>
    </Dialog>
  );
}
