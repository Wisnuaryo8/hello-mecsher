"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { AVAILABILITY_LABEL, MODEL_FAMILY_LABEL, SYSTEM_LABEL, type ModelFamily, type SystemArea } from "@mecsher/domain";
import p from "@/components/common/page.module.css";
import { Dialog, Empty, ErrorBox, Field, Loading, Notice, PageHead, Tabs, ui } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { dateOnly, dateTime, timeOnly } from "@/lib/format";
import { useMe } from "@/lib/session";
import type { MechanicRow } from "@/lib/types";

type Shift = { id: string; mechanicId: string; name: string; level: number; serviceSite: string; startAt: string; endAt: string };
type Gap = { date: string; modelFamily: ModelFamily; system: SystemArea };
type Site = { id: string; code: string; name: string; timezone: string };

const availCls = { AVAILABLE: ui.statusDone, ON_CALL: ui.statusAction, BUSY: ui.status, OFFLINE: ui.status } as const;

/** Monitoring spesialis (FR-A-05) dan roster on-call (FR-A-06). */
export default function Specialists() {
  const [tab, setTab] = useState<"live" | "roster">("live");
  return (
    <>
      <PageHead title="Spesialis dan on-call" sub="Ketersediaan, beban kasus, sesi video aktif, dan jadwal on-call per service site." />
      <Tabs
        label="Spesialis"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "live", label: "Status sekarang" },
          { id: "roster", label: "Roster on-call" },
        ]}
      />
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} style={{ marginTop: 16 }}>
        {tab === "live" ? <Live /> : <Roster />}
      </div>
    </>
  );
}

function Live() {
  const q = useQuery({ queryKey: ["mechanics"], queryFn: () => api.get<MechanicRow[]>("/admin/mechanics"), refetchInterval: 20_000 });
  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const count = (a: MechanicRow["availability"]) => q.data.filter((m) => m.availability === a).length;
  return (
    <>
      <div className={p.stats}>
        <div className={p.stat}>
          <span>Tersedia</span>
          <strong>{count("AVAILABLE")}</strong>
        </div>
        <div className={p.stat}>
          <span>On-call</span>
          <strong>{count("ON_CALL")}</strong>
        </div>
        <div className={p.stat}>
          <span>Sibuk</span>
          <strong>{count("BUSY")}</strong>
        </div>
        <div className={p.stat}>
          <span>Offline</span>
          <strong>{count("OFFLINE")}</strong>
        </div>
      </div>
      <div className={`${ui.card} ${ui.tableWrap}`}>
        <table className={ui.table}>
          <caption className="sr-only">Status spesialis</caption>
          <thead>
            <tr>
              <th scope="col">Spesialis</th>
              <th scope="col">Service site</th>
              <th scope="col">Status</th>
              <th scope="col">Kasus aktif</th>
              <th scope="col">Sesi video</th>
              <th scope="col">Kompetensi aktif</th>
            </tr>
          </thead>
          <tbody>
            {q.data.map((m) => (
              <tr key={m.id}>
                <td>
                  <strong>{m.name}</strong>
                  <br />
                  <span className={ui.muted}>
                    {m.levelLabel} (L{m.level})
                  </span>
                </td>
                <td>{m.homeSite.name}</td>
                <td>
                  <span className={`${ui.tag} ${availCls[m.availability]}`}>{AVAILABILITY_LABEL[m.availability]}</span>
                  {m.onCallNow && m.availability !== "ON_CALL" && (
                    <>
                      <br />
                      <span className={ui.small}>Terjadwal on-call</span>
                    </>
                  )}
                </td>
                <td className={ui.mono}>{m.activeCases}</td>
                <td className={ui.mono}>{m.activeVideo}</td>
                <td>
                  {m.competencies
                    .filter((c) => c.active)
                    .map((c) => `${c.modelFamily} ${SYSTEM_LABEL[c.system]} L${c.level}`)
                    .join(", ") || <span className={ui.muted}>Tidak ada</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Roster() {
  const me = useMe().data;
  const qc = useQueryClient();
  const sites = useQuery({ queryKey: ["service-sites"], queryFn: () => api.get<Site[]>("/admin/service-sites") });
  const [siteId, setSiteId] = useState("");
  const site = siteId || (me?.serviceSite?.id ?? sites.data?.[0]?.id ?? "");
  const shifts = useQuery({ queryKey: ["on-call", site], queryFn: () => api.get<Shift[]>(`/admin/on-call?serviceSiteId=${site}`), enabled: !!site });
  const gaps = useQuery({ queryKey: ["on-call-gaps", site], queryFn: () => api.get<Gap[]>(`/admin/on-call/gaps?serviceSiteId=${site}&days=7`), enabled: !!site });
  const [adding, setAdding] = useState(false);
  const del = useMutation({
    mutationFn: (id: string) => api.del(`/admin/on-call/shifts/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["on-call"] });
      void qc.invalidateQueries({ queryKey: ["on-call-gaps"] });
    },
  });
  const tz = sites.data?.find((s) => s.id === site)?.timezone;
  const gapDays = useMemo(() => {
    const m = new Map<string, Gap[]>();
    for (const g of gaps.data ?? []) m.set(g.date, [...(m.get(g.date) ?? []), g]);
    return [...m.entries()];
  }, [gaps.data]);
  const canEdit = me && ["COORDINATOR", "SITE_MANAGER", "SUPER_ADMIN"].includes(me.role);

  return (
    <div className={ui.stack}>
      <div className={p.toolbar}>
        <Field label="Service site" htmlFor="r-site">
          <select id="r-site" className={ui.select} value={site} onChange={(e) => setSiteId(e.target.value)}>
            {sites.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        {canEdit && (
          <button type="button" className={ui.primary} onClick={() => setAdding(true)}>
            Tambah shift
          </button>
        )}
      </div>
      {del.isError && <Notice tone="danger">{errorText(del.error)}</Notice>}
      <div className={p.twoCol}>
        <section className={ui.card}>
          <div className={ui.band}>Jadwal on-call</div>
          {shifts.isLoading && <Loading />}
          {shifts.data?.length === 0 && <Empty title="Belum ada shift">Tambahkan shift agar kasus di luar jam layanan punya penanggung jawab.</Empty>}
          <ul className={ui.stack}>
            {shifts.data?.map((s) => (
              <li key={s.id} className={ui.row} style={{ justifyContent: "space-between", borderBottom: "1px solid var(--line-soft)", paddingBottom: 8 }}>
                <span>
                  <strong style={{ fontWeight: 600 }}>
                    {s.name} (L{s.level})
                  </strong>
                  <br />
                  <span className={ui.small}>
                    {dateTime(s.startAt, tz)} sampai {timeOnly(s.endAt, tz)}
                  </span>
                </span>
                {canEdit && (
                  <button type="button" className={ui.ghost} disabled={del.isPending} onClick={() => del.mutate(s.id)}>
                    Hapus
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
        <section className={ui.card}>
          <div className={ui.band}>Celah kompetensi 7 hari ke depan</div>
          <p className={ui.hint} style={{ marginBottom: 10 }}>
            Kombinasi model family dan sistem yang tidak tercakup oleh spesialis on-call mana pun di hari tersebut.
          </p>
          {gaps.isLoading && <Loading />}
          {gapDays.length === 0 && gaps.data && <p className={ui.small}>Tidak ada celah. Semua kombinasi tercakup.</p>}
          <ul className={ui.stack}>
            {gapDays.map(([date, list]) => (
              <li key={date}>
                <strong style={{ fontWeight: 600 }}>{dateOnly(date, tz)}</strong> <span className={ui.small}>{list.length} kombinasi</span>
                <p className={ui.small}>
                  {[...new Set(list.map((g) => g.modelFamily))]
                    .map((f) => `${MODEL_FAMILY_LABEL[f]}: ${list.filter((g) => g.modelFamily === f).map((g) => SYSTEM_LABEL[g.system]).join(", ")}`)
                    .join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {adding && <ShiftDialog siteId={site} onClose={() => setAdding(false)} />}
    </div>
  );
}

function ShiftDialog({ siteId, onClose }: { siteId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const mechanics = useQuery({ queryKey: ["mechanics"], queryFn: () => api.get<MechanicRow[]>("/admin/mechanics") });
  const [mechanicId, setMechanic] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [start, setStart] = useState("19:00");
  const [end, setEnd] = useState("07:00");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => {
      const s = new Date(`${date}T${start}`);
      const e = new Date(`${date}T${end}`);
      if (e <= s) e.setDate(e.getDate() + 1);
      return api.post("/admin/on-call/shifts", { mechanicId, serviceSiteId: siteId, startAt: s.toISOString(), endAt: e.toISOString() });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["on-call"] });
      void qc.invalidateQueries({ queryKey: ["on-call-gaps"] });
      onClose();
    },
    onError: (e) => setError(errorText(e)),
  });
  return (
    <Dialog open onClose={onClose} title="Tambah shift on-call">
      <form
        className={ui.stack}
        onSubmit={(e) => {
          e.preventDefault();
          if (!mechanicId) return setError("Pilih spesialis.");
          save.mutate();
        }}
      >
        <Field label="Spesialis" htmlFor="s-mech">
          <select id="s-mech" className={ui.select} value={mechanicId} onChange={(e) => setMechanic(e.target.value)}>
            <option value="">Pilih spesialis</option>
            {mechanics.data?.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} · L{m.level} · {m.homeSite.code}
              </option>
            ))}
          </select>
        </Field>
        <div className={ui.grid3}>
          <Field label="Tanggal" htmlFor="s-date">
            <input id="s-date" type="date" className={ui.input} value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Mulai" htmlFor="s-start">
            <input id="s-start" type="time" className={ui.input} value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="Selesai" htmlFor="s-end" hint="Lewat tengah malam otomatis ke hari berikutnya">
            <input id="s-end" type="time" className={ui.input} value={end} onChange={(e) => setEnd(e.target.value)} />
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
            Simpan shift
          </button>
        </div>
      </form>
    </Dialog>
  );
}
