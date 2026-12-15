"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDeferredValue, useState } from "react";
import { ROLES, ROLE_LABEL, type Role } from "@mecsher/domain";
import p from "@/components/common/page.module.css";
import { Dialog, ErrorBox, Field, Loading, Notice, PageHead, ui } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { useMe } from "@/lib/session";

type User = {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: "ACTIVE" | "DISABLED";
  clientId: string | null;
  serviceSiteId: string | null;
  scopeSiteIds: string[];
  isPartner: boolean;
  organization: string | null;
  client: { name: string } | null;
  serviceSite: { name: string } | null;
};
type Client = { id: string; name: string; sites: { id: string; name: string }[] };
type Site = { id: string; name: string };

const CLIENT_ROLES: Role[] = ["CLIENT_PIC", "CLIENT_MECHANIC"];
const INTERNAL_ROLES: Role[] = ["COORDINATOR", "SITE_MANAGER", "SUPER_ADMIN"];

/** Pengguna dan role (FR-A-16). Mekanik spesialis dibuat lewat menu Mekanik agar kompetensinya ikut tercatat. */
export default function Users() {
  const me = useMe().data;
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const dq = useDeferredValue(q);
  const users = useQuery({ queryKey: ["users", dq], queryFn: () => api.get<User[]>(`/admin/users?q=${encodeURIComponent(dq)}`) });
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const toggle = useMutation({
    mutationFn: (u: User) => api.patch(`/admin/users/${u.id}`, { status: u.status === "ACTIVE" ? "DISABLED" : "ACTIVE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["users"] }),
    onError: (e) => setMsg({ tone: "danger", text: errorText(e) }),
  });
  if (!me) return <Loading />;
  return (
    <>
      <PageHead title="Pengguna" sub="Akun internal dan klien beserta role dan cakupan site.">
        <button type="button" className={ui.primary} onClick={() => setAdding(true)}>
          Tambah pengguna
        </button>
      </PageHead>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className={p.toolbar}>
        <div className={p.search}>
          <Field label="Cari" htmlFor="usr-q">
            <input id="usr-q" className={ui.input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nama atau email" />
          </Field>
        </div>
      </div>
      {users.isLoading && <Loading />}
      {users.isError && <ErrorBox error={users.error} onRetry={() => void users.refetch()} />}
      {users.data && (
        <div className={`${ui.card} ${ui.tableWrap}`}>
          <table className={ui.table}>
            <caption className="sr-only">Pengguna</caption>
            <thead>
              <tr>
                <th scope="col">Nama</th>
                <th scope="col">Role</th>
                <th scope="col">Organisasi</th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className="sr-only">Aksi</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.data.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong>{u.name}</strong>
                    <br />
                    <span className={ui.muted}>{u.email}</span>
                  </td>
                  <td>
                    {ROLE_LABEL[u.role]}
                    {u.isPartner ? " (mitra)" : ""}
                  </td>
                  <td>{u.client?.name ?? u.serviceSite?.name ?? u.organization ?? "-"}</td>
                  <td>
                    <span className={`${ui.tag} ${u.status === "ACTIVE" ? ui.statusDone : ui.status}`}>{u.status === "ACTIVE" ? "Aktif" : "Nonaktif"}</span>
                  </td>
                  <td>
                    {u.id !== me.id && (
                      <button type="button" className={ui.ghost} disabled={toggle.isPending} onClick={() => toggle.mutate(u)}>
                        {u.status === "ACTIVE" ? "Nonaktifkan" : "Aktifkan"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {adding && (
        <UserDialog
          onClose={() => setAdding(false)}
          onDone={(email) => {
            setAdding(false);
            setMsg({ tone: "ok", text: `Akun dibuat. Password sementara dikirim ke ${email} (lihat kotak keluar Mode Demo).` });
            void qc.invalidateQueries({ queryKey: ["users"] });
          }}
        />
      )}
    </>
  );
}

function UserDialog({ onClose, onDone }: { onClose: () => void; onDone: (email: string) => void }) {
  const clients = useQuery({ queryKey: ["clients"], queryFn: () => api.get<Client[]>("/admin/clients") });
  const sites = useQuery({ queryKey: ["service-sites"], queryFn: () => api.get<Site[]>("/admin/service-sites") });
  const [f, setF] = useState({ name: "", email: "", role: "CLIENT_PIC" as Role, clientId: "", serviceSiteId: "", scopeSiteIds: [] as string[], isPartner: false, organization: "" });
  const [error, setError] = useState("");
  const isClient = CLIENT_ROLES.includes(f.role);
  const client = clients.data?.find((c) => c.id === f.clientId);
  const save = useMutation({
    mutationFn: () =>
      api.post("/admin/users", {
        ...f,
        clientId: isClient ? f.clientId : null,
        serviceSiteId: isClient ? null : f.serviceSiteId || null,
        scopeSiteIds: isClient ? f.scopeSiteIds : [],
        organization: f.organization || null,
      }),
    onSuccess: () => onDone(f.email),
    onError: (e) => setError(errorText(e)),
  });
  return (
    <Dialog open onClose={onClose} title="Tambah pengguna" wide>
      <form
        className={ui.stack}
        onSubmit={(e) => {
          e.preventDefault();
          setError("");
          save.mutate();
        }}
      >
        <div className={ui.grid2}>
          <Field label="Nama" htmlFor="nu-name">
            <input id="nu-name" className={ui.input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label="Email" htmlFor="nu-email">
            <input id="nu-email" type="email" className={ui.input} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </Field>
          <Field label="Role" htmlFor="nu-role">
            <select id="nu-role" className={ui.select} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>
              {ROLES.filter((r) => [...CLIENT_ROLES, ...INTERNAL_ROLES].includes(r)).map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
          </Field>
          {isClient ? (
            <Field label="Klien" htmlFor="nu-client">
              <select id="nu-client" className={ui.select} value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value, scopeSiteIds: [] })}>
                <option value="">Pilih klien</option>
                {clients.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label="Service site" htmlFor="nu-ss" hint={f.role === "SUPER_ADMIN" ? "Super Admin melihat semua site" : undefined}>
              <select id="nu-ss" className={ui.select} value={f.serviceSiteId} onChange={(e) => setF({ ...f, serviceSiteId: e.target.value })}>
                <option value="">{f.role === "SUPER_ADMIN" ? "Semua (HQ)" : "Pilih service site"}</option>
                {sites.data?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
        <p className={ui.hint}>Mekanik spesialis dan Technical Lead dibuat di menu Mekanik agar profil kompetensinya ikut tercatat.</p>
        {isClient && client && (
          <fieldset className={ui.field} style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className={ui.label}>Cakupan site</legend>
            {client.sites.map((s) => (
              <label key={s.id} className={ui.check}>
                <input
                  type="checkbox"
                  checked={f.scopeSiteIds.includes(s.id)}
                  onChange={(e) => setF({ ...f, scopeSiteIds: e.target.checked ? [...f.scopeSiteIds, s.id] : f.scopeSiteIds.filter((x) => x !== s.id) })}
                />
                {s.name}
              </label>
            ))}
            {f.role === "CLIENT_MECHANIC" && (
              <label className={ui.check}>
                <input type="checkbox" checked={f.isPartner} onChange={(e) => setF({ ...f, isPartner: e.target.checked })} />
                Mekanik mitra (subkontraktor)
              </label>
            )}
          </fieldset>
        )}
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
