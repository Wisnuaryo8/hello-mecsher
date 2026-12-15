"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CRITICALITY_LABEL, UNIT_STATUS_LABEL, type Criticality, type UnitStatus } from "@mecsher/domain";
import { ErrorBox, Loading, Notice, PageHead, PriorityTag, ui } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { useMe } from "@/lib/session";

type P = "P1" | "P2" | "P3" | "P4";
type ByP<T> = Record<P, T>;
type Settings = {
  priority_matrix: Record<UnitStatus, Record<Criticality, P>>;
  sla_table: { accept: ByP<number>; firstResponse: ByP<number>; videoStart: ByP<number | null>; decision: ByP<number | null>; arrival: Record<"A" | "B" | "C", ByP<number | null>> };
  matching: { minLevel: ByP<number>; parallelOffersP1: number; maxSequentialCandidates: number; maxActiveChats: number; maxActiveVideos: number };
  params: Record<string, number | Record<string, number>>;
  cert_levels: Record<string, string>;
};

const PRI: P[] = ["P1", "P2", "P3", "P4"];
const SLA_ROWS: { key: "accept" | "firstResponse" | "videoStart" | "decision"; label: string }[] = [
  { key: "accept", label: "Penerimaan kasus" },
  { key: "firstResponse", label: "Respons pertama spesialis" },
  { key: "videoStart", label: "Mulai video call" },
  { key: "decision", label: "Keputusan remote atau on-site" },
];
const PARAM_LABEL: Record<string, string> = {
  p1RepeatSoundSeconds: "Ulang bunyi notifikasi P1 (detik)",
  p1EmailEscalationSeconds: "Eskalasi email P1 bila belum dibuka (detik)",
  standbyReminderMinutes: "Pengingat standby mekanik klien (menit)",
  siteManagerTeamThreshold: "Tim lebih dari N orang perlu Site Manager",
  postApprovalHours: "Approval susulan dispatch P1 (jam)",
  rfuAutoCloseHours: "Tutup otomatis setelah RFU (jam)",
  reopenDays: "Batas buka kembali kasus (hari)",
  chatReadOnlyDays: "Chat terbuka setelah selesai (hari)",
  maxAttachments: "Maksimal lampiran per laporan",
  checkinRadiusMeters: "Radius check-in lokasi (meter)",
};

const num = (v: string) => (v.trim() === "" ? null : Number(v));

/** Parameter DRD Bagian 20. Super Admin mengubah, peran admin lain melihat. */
export default function SettingsPage() {
  const me = useMe().data;
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["settings"], queryFn: () => api.get<Settings>("/admin/settings") });
  const [draft, setDraft] = useState<Settings | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (s: Settings) => api.put("/admin/settings", { sla_table: s.sla_table, matching: s.matching, params: s.params, cert_levels: s.cert_levels }),
    onMutate: () => {
      setError("");
      setSaved(false);
    },
    onSuccess: () => {
      setDraft(null);
      setSaved(true);
      void qc.invalidateQueries({ queryKey: ["settings"] });
      void qc.invalidateQueries({ queryKey: ["field-settings"] });
    },
    onError: (e) => setError(errorText(e)),
  });

  if (q.isLoading || !me) return <Loading />;
  if (q.isError || !q.data) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const s = draft ?? q.data;
  const edit = me.role === "SUPER_ADMIN";
  const up = (fn: (x: Settings) => void) => {
    const next = structuredClone(s);
    fn(next);
    setDraft(next);
    setSaved(false);
  };
  const cell = (value: number | null, onChange: (v: number | null) => void, label: string, nullable = false) =>
    edit ? (
      <input
        className={ui.input}
        style={{ width: 84, minHeight: 38 }}
        inputMode="numeric"
        aria-label={label}
        value={value ?? ""}
        placeholder={nullable ? "-" : undefined}
        onChange={(e) => onChange(nullable ? num(e.target.value) : Number(e.target.value || 0))}
      />
    ) : (
      <span className={ui.mono}>{value ?? "-"}</span>
    );

  return (
    <>
      <PageHead title="Pengaturan" sub="Nilai SLA, aturan matching, dan parameter operasional. Perubahan berlaku tanpa mengubah kode dan tercatat di audit log.">
        {edit && (
          <>
            {draft && (
              <button type="button" className={ui.secondary} onClick={() => setDraft(null)}>
                Batalkan
              </button>
            )}
            <button type="button" className={ui.primary} disabled={!draft || save.isPending} onClick={() => save.mutate(s)}>
              Simpan pengaturan
            </button>
          </>
        )}
      </PageHead>
      {error && <Notice tone="danger">{error}</Notice>}
      {saved && <Notice tone="ok">Pengaturan tersimpan.</Notice>}
      {!edit && <Notice>Hanya Super Admin yang dapat mengubah nilai di halaman ini.</Notice>}

      <div className={ui.stack} style={{ marginTop: 12 }}>
        <section className={ui.card}>
          <div className={ui.band}>Matriks prioritas (status unit x kekritisan)</div>
          <div className={ui.tableWrap}>
            <table className={ui.table}>
              <caption className="sr-only">Matriks prioritas</caption>
              <thead>
                <tr>
                  <th scope="col">Status unit</th>
                  {(["A", "B", "C"] as Criticality[]).map((c) => (
                    <th key={c} scope="col">
                      {CRITICALITY_LABEL[c]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(Object.keys(s.priority_matrix) as UnitStatus[]).map((u) => (
                  <tr key={u}>
                    <th scope="row">{UNIT_STATUS_LABEL[u]}</th>
                    {(["A", "B", "C"] as Criticality[]).map((c) => (
                      <td key={c}>
                        <PriorityTag priority={s.priority_matrix[u][c]} short />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={ui.hint}>Flag keselamatan atau kebocoran besar selalu menaikkan kasus ke P1. Matriks ditetapkan di kode domain dan diuji otomatis.</p>
        </section>

        <section className={ui.card}>
          <div className={ui.band}>Target SLA (menit, kosong berarti tidak berlaku)</div>
          <div className={ui.tableWrap}>
            <table className={ui.table}>
              <caption className="sr-only">Target SLA</caption>
              <thead>
                <tr>
                  <th scope="col">Target</th>
                  {PRI.map((p) => (
                    <th key={p} scope="col">
                      {p}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {SLA_ROWS.map((r) => (
                  <tr key={r.key}>
                    <th scope="row">{r.label}</th>
                    {PRI.map((p) => (
                      <td key={p}>
                        {cell(
                          s.sla_table[r.key][p],
                          (v) =>
                            up((x) => {
                              (x.sla_table[r.key] as ByP<number | null>)[p] = v;
                            }),
                          `${r.label} ${p}`,
                          r.key === "videoStart" || r.key === "decision",
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
                {(["A", "B", "C"] as const).map((z) => (
                  <tr key={z}>
                    <th scope="row">Tiba di lokasi, zona {z}</th>
                    {PRI.map((p) => (
                      <td key={p}>
                        {cell(
                          s.sla_table.arrival[z][p],
                          (v) =>
                            up((x) => {
                              x.sla_table.arrival[z][p] = v;
                            }),
                          `Tiba zona ${z} ${p}`,
                          true,
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className={ui.card}>
          <div className={ui.band}>Matching spesialis</div>
          <div className={ui.tableWrap}>
            <table className={ui.table}>
              <caption className="sr-only">Level minimum per prioritas</caption>
              <thead>
                <tr>
                  <th scope="col">Level minimum</th>
                  {PRI.map((p) => (
                    <th key={p} scope="col">
                      {p}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Level sertifikasi</th>
                  {PRI.map((p) => (
                    <td key={p}>
                      {cell(
                        s.matching.minLevel[p],
                        (v) =>
                          up((x) => {
                            x.matching.minLevel[p] = v ?? 1;
                          }),
                        `Level minimum ${p}`,
                      )}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          <dl className={ui.facts} style={{ marginTop: 12 }}>
            {(
              [
                ["parallelOffersP1", "Penawaran paralel P1"],
                ["maxSequentialCandidates", "Kandidat berurutan sebelum ke coordinator"],
                ["maxActiveChats", "Maksimal chat aktif per spesialis"],
                ["maxActiveVideos", "Maksimal video aktif per spesialis"],
              ] as const
            ).map(([k, label]) => (
              <div key={k} style={{ display: "contents" }}>
                <dt>{label}</dt>
                <dd>
                  {cell(
                    s.matching[k],
                    (v) =>
                      up((x) => {
                        x.matching[k] = v ?? 1;
                      }),
                    label,
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section className={ui.card}>
          <div className={ui.band}>Parameter operasional</div>
          <dl className={ui.facts}>
            {Object.entries(PARAM_LABEL).map(([k, label]) => (
              <div key={k} style={{ display: "contents" }}>
                <dt>{label}</dt>
                <dd>
                  {cell(
                    s.params[k] as number,
                    (v) =>
                      up((x) => {
                        x.params[k] = v ?? 0;
                      }),
                    label,
                  )}
                </dd>
              </div>
            ))}
            {(["noProgressMinutes", "accessConfirmMinutes"] as const).map((k) =>
              (["P1", "P2"] as const).map((p) => (
                <div key={k + p} style={{ display: "contents" }}>
                  <dt>
                    {k === "noProgressMinutes" ? "Eskalasi tanpa progres" : "Batas konfirmasi akses PIC"} {p} (menit)
                  </dt>
                  <dd>
                    {cell(
                      (s.params[k] as Record<string, number>)[p],
                      (v) =>
                        up((x) => {
                          (x.params[k] as Record<string, number>)[p] = v ?? 0;
                        }),
                      `${k} ${p}`,
                    )}
                  </dd>
                </div>
              )),
            )}
          </dl>
        </section>

        <section className={ui.card}>
          <div className={ui.band}>Nama level sertifikasi</div>
          <p className={ui.hint} style={{ marginBottom: 10 }}>
            Placeholder sampai skema sertifikasi internal Komatsu final (DRD Bagian 24).
          </p>
          <dl className={ui.facts}>
            {Object.entries(s.cert_levels).map(([lvl, name]) => (
              <div key={lvl} style={{ display: "contents" }}>
                <dt>Level {lvl}</dt>
                <dd>
                  {edit ? (
                    <input
                      className={ui.input}
                      aria-label={`Nama level ${lvl}`}
                      value={name}
                      onChange={(e) =>
                        up((x) => {
                          x.cert_levels[lvl] = e.target.value;
                        })
                      }
                    />
                  ) : (
                    name
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </>
  );
}
