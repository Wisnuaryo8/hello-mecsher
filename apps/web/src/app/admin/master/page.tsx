"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CAMERA_POLICIES, CAMERA_POLICY_LABEL, SERVICE_CALENDARS, SERVICE_CALENDAR_LABEL, TRAVEL_ZONES, TRAVEL_ZONE_LABEL } from "@mecsher/domain";
import { Dialog, ErrorBox, Field, Loading, Notice, PageHead, Tabs, ui } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { ACCESS_LABEL } from "@/lib/dispatch";
import { tzLabel } from "@/lib/format";
import { useMe } from "@/lib/session";

type ServiceSite = { id: string; code: string; name: string; timezone: string; serviceCalendar: (typeof SERVICE_CALENDARS)[number]; businessStart: string; businessEnd: string; _count: { mechanics: number; primaryFor: number } };
type ClientSite = {
  id: string;
  clientId: string;
  name: string;
  lat: number;
  lng: number;
  timezone: string;
  primaryServiceSiteId: string;
  backupServiceSiteId: string;
  travelZone: (typeof TRAVEL_ZONES)[number];
  accessRequirements: Record<string, string>;
  cameraPolicy: (typeof CAMERA_POLICIES)[number];
  ertContact: string;
  primaryServiceSite: { code: string; name: string };
  backupServiceSite: { code: string; name: string };
  _count: { units: number };
};
type Client = { id: string; name: string; status: string; sites: ClientSite[] };

const TZ = ["Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura"];

/** Master data service site dan klien (FR-A-08). Super Admin mengubah, coordinator dan Site Manager melihat. */
export default function Master() {
  const [tab, setTab] = useState<"service" | "client">("service");
  return (
    <>
      <PageHead title="Master data" sub="Service site penyedia layanan, klien, dan site klien beserta zona perjalanan dan aturan akses." />
      <Tabs
        label="Master data"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "service", label: "Service site" },
          { id: "client", label: "Klien dan site" },
        ]}
      />
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} style={{ marginTop: 16 }}>
        {tab === "service" ? <ServiceSites /> : <Clients />}
      </div>
    </>
  );
}

function ServiceSites() {
  const me = useMe().data;
  const q = useQuery({ queryKey: ["service-sites"], queryFn: () => api.get<ServiceSite[]>("/admin/service-sites") });
  const [edit, setEdit] = useState<ServiceSite | "new" | null>(null);
  const canEdit = me?.role === "SUPER_ADMIN" || me?.role === "SITE_MANAGER";
  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <>
      {me?.role === "SUPER_ADMIN" && (
        <div className={ui.actionsStart} style={{ marginBottom: 12 }}>
          <button type="button" className={ui.primary} onClick={() => setEdit("new")}>
            Tambah service site
          </button>
        </div>
      )}
      <div className={`${ui.card} ${ui.tableWrap}`}>
        <table className={ui.table}>
          <caption className="sr-only">Service site</caption>
          <thead>
            <tr>
              <th scope="col">Kode</th>
              <th scope="col">Nama</th>
              <th scope="col">Zona waktu</th>
              <th scope="col">Kalender layanan</th>
              <th scope="col">Spesialis</th>
              <th scope="col">Site klien utama</th>
              {canEdit && (
                <th scope="col">
                  <span className="sr-only">Aksi</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {q.data.map((s) => (
              <tr key={s.id}>
                <td className={ui.mono}>{s.code}</td>
                <td>{s.name}</td>
                <td>
                  {tzLabel(s.timezone)} ({s.timezone})
                </td>
                <td>{s.serviceCalendar === "BUSINESS_HOURS" ? `${SERVICE_CALENDAR_LABEL[s.serviceCalendar]} ${s.businessStart} sampai ${s.businessEnd}` : SERVICE_CALENDAR_LABEL[s.serviceCalendar]}</td>
                <td className={ui.mono}>{s._count.mechanics}</td>
                <td className={ui.mono}>{s._count.primaryFor}</td>
                {canEdit && (
                  <td>
                    <button type="button" className={ui.ghost} onClick={() => setEdit(s)}>
                      Ubah
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={ui.hint} style={{ marginTop: 8 }}>
        Jam layanan 24/7 masih placeholder sampai keputusan bisnis final (DRD Bagian 24). Kasus di luar jam layanan tetap diterima dan ditandai.
      </p>
      {edit && <ServiceSiteDialog site={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function ServiceSiteDialog({ site, onClose }: { site: ServiceSite | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    code: site?.code ?? "",
    name: site?.name ?? "",
    timezone: site?.timezone ?? "Asia/Makassar",
    serviceCalendar: site?.serviceCalendar ?? "BUSINESS_HOURS",
    businessStart: site?.businessStart ?? "07:00",
    businessEnd: site?.businessEnd ?? "19:00",
  });
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => (site ? api.put(`/admin/service-sites/${site.id}`, f) : api.post("/admin/service-sites", f)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["service-sites"] });
      onClose();
    },
    onError: (e) => setError(errorText(e)),
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog open onClose={onClose} title={site ? `Ubah ${site.name}` : "Tambah service site"}>
      <form
        className={ui.stack}
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className={ui.grid2}>
          <Field label="Kode (2 sampai 5 huruf)" htmlFor="ss-code">
            <input id="ss-code" className={ui.input} value={f.code} onChange={set("code")} />
          </Field>
          <Field label="Zona waktu" htmlFor="ss-tz">
            <select id="ss-tz" className={ui.select} value={f.timezone} onChange={set("timezone")}>
              {TZ.map((t) => (
                <option key={t} value={t}>
                  {tzLabel(t)} ({t})
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Nama" htmlFor="ss-name">
          <input id="ss-name" className={ui.input} value={f.name} onChange={set("name")} />
        </Field>
        <div className={ui.grid3}>
          <Field label="Kalender" htmlFor="ss-cal">
            <select id="ss-cal" className={ui.select} value={f.serviceCalendar} onChange={set("serviceCalendar")}>
              {SERVICE_CALENDARS.map((c) => (
                <option key={c} value={c}>
                  {SERVICE_CALENDAR_LABEL[c]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Buka" htmlFor="ss-start">
            <input id="ss-start" type="time" className={ui.input} value={f.businessStart} onChange={set("businessStart")} />
          </Field>
          <Field label="Tutup" htmlFor="ss-end">
            <input id="ss-end" type="time" className={ui.input} value={f.businessEnd} onChange={set("businessEnd")} />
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
            Simpan
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function Clients() {
  const me = useMe().data;
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["clients"], queryFn: () => api.get<Client[]>("/admin/clients") });
  const sites = useQuery({ queryKey: ["service-sites"], queryFn: () => api.get<ServiceSite[]>("/admin/service-sites") });
  const [edit, setEdit] = useState<{ client: Client; site: ClientSite | null } | null>(null);
  const [newClient, setNewClient] = useState("");
  const [error, setError] = useState("");
  const addClient = useMutation({
    mutationFn: () => api.post("/admin/clients", { name: newClient }),
    onSuccess: () => {
      setNewClient("");
      void qc.invalidateQueries({ queryKey: ["clients"] });
    },
    onError: (e) => setError(errorText(e)),
  });
  const admin = me?.role === "SUPER_ADMIN";
  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <div className={ui.stack}>
      {admin && (
        <form
          className={ui.row}
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            addClient.mutate();
          }}
        >
          <Field label="Klien baru" htmlFor="c-new">
            <input id="c-new" className={ui.input} value={newClient} onChange={(e) => setNewClient(e.target.value)} placeholder="Nama perusahaan" />
          </Field>
          <button type="submit" className={ui.primary} style={{ alignSelf: "flex-end" }} disabled={!newClient.trim() || addClient.isPending}>
            Tambah klien
          </button>
        </form>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      {q.data.map((c) => (
        <section key={c.id} className={ui.card}>
          <div className={ui.cardHead}>
            <h2>{c.name}</h2>
            {admin && (
              <button type="button" className={ui.ghost} onClick={() => setEdit({ client: c, site: null })}>
                Tambah site
              </button>
            )}
          </div>
          {c.sites.length === 0 ? (
            <p className={ui.small}>Belum ada site.</p>
          ) : (
            <div className={ui.tableWrap}>
              <table className={ui.table}>
                <caption className="sr-only">Site {c.name}</caption>
                <thead>
                  <tr>
                    <th scope="col">Site</th>
                    <th scope="col">Service site</th>
                    <th scope="col">Zona</th>
                    <th scope="col">Kamera</th>
                    <th scope="col">Unit</th>
                    {admin && (
                      <th scope="col">
                        <span className="sr-only">Aksi</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {c.sites.map((s) => (
                    <tr key={s.id}>
                      <td>
                        {s.name}
                        <br />
                        <span className={ui.muted}>
                          {s.lat}, {s.lng} · {tzLabel(s.timezone)}
                        </span>
                      </td>
                      <td>
                        {s.primaryServiceSite.code} (cadangan {s.backupServiceSite.code})
                      </td>
                      <td>{s.travelZone}</td>
                      <td>{CAMERA_POLICY_LABEL[s.cameraPolicy]}</td>
                      <td className={ui.mono}>{s._count.units}</td>
                      {admin && (
                        <td>
                          <button type="button" className={ui.ghost} onClick={() => setEdit({ client: c, site: s })}>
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
      {edit && sites.data && <ClientSiteDialog client={edit.client} site={edit.site} serviceSites={sites.data} onClose={() => setEdit(null)} />}
    </div>
  );
}

function ClientSiteDialog({ client, site, serviceSites, onClose }: { client: Client; site: ClientSite | null; serviceSites: ServiceSite[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    name: site?.name ?? "",
    timezone: site?.timezone ?? "Asia/Makassar",
    lat: String(site?.lat ?? ""),
    lng: String(site?.lng ?? ""),
    primaryServiceSiteId: site?.primaryServiceSiteId ?? serviceSites[0]?.id ?? "",
    backupServiceSiteId: site?.backupServiceSiteId ?? serviceSites[1]?.id ?? serviceSites[0]?.id ?? "",
    travelZone: site?.travelZone ?? "A",
    cameraPolicy: site?.cameraPolicy ?? "VIDEO",
    ertContact: site?.ertContact ?? "",
    accessRequirements: site ? Object.entries(site.accessRequirements).map(([k, v]) => `${k}: ${v}`).join("\n") : "",
  });
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => {
      const body = { ...f, clientId: client.id };
      return site ? api.put(`/admin/client-sites/${site.id}`, body) : api.post("/admin/client-sites", body);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["clients"] });
      onClose();
    },
    onError: (e) => setError(errorText(e)),
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog open onClose={onClose} title={site ? `Ubah ${site.name}` : `Site baru untuk ${client.name}`} wide>
      <form
        className={ui.stack}
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className={ui.grid2}>
          <Field label="Nama site" htmlFor="cs-name">
            <input id="cs-name" className={ui.input} value={f.name} onChange={set("name")} />
          </Field>
          <Field label="Zona waktu" htmlFor="cs-tz">
            <select id="cs-tz" className={ui.select} value={f.timezone} onChange={set("timezone")}>
              {TZ.map((t) => (
                <option key={t} value={t}>
                  {tzLabel(t)} ({t})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Latitude" htmlFor="cs-lat">
            <input id="cs-lat" className={ui.input} inputMode="decimal" value={f.lat} onChange={set("lat")} />
          </Field>
          <Field label="Longitude" htmlFor="cs-lng">
            <input id="cs-lng" className={ui.input} inputMode="decimal" value={f.lng} onChange={set("lng")} />
          </Field>
          <Field label="Service site utama" htmlFor="cs-primary">
            <select id="cs-primary" className={ui.select} value={f.primaryServiceSiteId} onChange={set("primaryServiceSiteId")}>
              {serviceSites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Service site cadangan" htmlFor="cs-backup">
            <select id="cs-backup" className={ui.select} value={f.backupServiceSiteId} onChange={set("backupServiceSiteId")}>
              {serviceSites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Zona perjalanan" htmlFor="cs-zone" hint="Zona C perlu approval Site Manager">
            <select id="cs-zone" className={ui.select} value={f.travelZone} onChange={set("travelZone")}>
              {TRAVEL_ZONES.map((z) => (
                <option key={z} value={z}>
                  {TRAVEL_ZONE_LABEL[z]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Kebijakan kamera" htmlFor="cs-cam">
            <select id="cs-cam" className={ui.select} value={f.cameraPolicy} onChange={set("cameraPolicy")}>
              {CAMERA_POLICIES.map((c) => (
                <option key={c} value={c}>
                  {CAMERA_POLICY_LABEL[c]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Kontak ERT" htmlFor="cs-ert">
          <input id="cs-ert" className={ui.input} value={f.ertContact} onChange={set("ertContact")} />
        </Field>
        {site && Object.entries(site.accessRequirements).filter(([k]) => k !== "notes").length > 0 && (
          <dl className={ui.facts}>
            {Object.entries(site.accessRequirements)
              .filter(([k]) => k !== "notes")
              .map(([k, v]) => (
                <div key={k} style={{ display: "contents" }}>
                  <dt>{ACCESS_LABEL[k] ?? k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
          </dl>
        )}
        <Field label="Catatan akses tambahan" htmlFor="cs-access" hint="Contoh: induksi site 2 jam, escort wajib di area tambang">
          <textarea id="cs-access" className={ui.textarea} rows={4} value={f.accessRequirements} onChange={set("accessRequirements")} />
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
            Simpan site
          </button>
        </div>
      </form>
    </Dialog>
  );
}
