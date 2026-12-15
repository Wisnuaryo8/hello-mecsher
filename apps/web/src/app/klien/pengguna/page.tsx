"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Dialog, Empty, ErrorBox, Field, Loading, Notice, PageHead, ui } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { dateOnly } from "@/lib/format";

type ClientUser = { id: string; name: string; email: string; status: "ACTIVE" | "DISABLED"; isPartner: boolean; organization: string | null; scopeSiteIds: string[]; termsAcceptedAt: string | null; createdAt: string };
type Data = { users: ClientUser[]; sites: { id: string; name: string }[] };

/** PIC mengelola akun mekanik klien dan mitra (AP-02, FR-K-17). */
export default function ClientUsers() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["client-users"], queryFn: () => api.get<Data>("/client/users") });
  const [adding, setAdding] = useState(false);
  const [done, setDone] = useState("");
  const toggle = useMutation({
    mutationFn: (u: ClientUser) => api.patch(`/client/users/${u.id}`, { status: u.status === "ACTIVE" ? "DISABLED" : "ACTIVE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["client-users"] }),
  });
  const siteName = (id: string) => q.data?.sites.find((s) => s.id === id)?.name ?? id;

  return (
    <>
      <PageHead title="Akun mekanik" sub="Mekanik klien dan mitra yang bisa melapor dan menerima langkah terpandu di site Anda.">
        <button type="button" className={ui.primary} onClick={() => setAdding(true)}>
          Undang mekanik
        </button>
      </PageHead>
      {done && <Notice tone="ok">{done}</Notice>}
      {toggle.isError && <Notice tone="danger">{errorText(toggle.error)}</Notice>}
      {q.isLoading && <Loading />}
      {q.isError && <ErrorBox error={q.error} onRetry={() => void q.refetch()} />}
      {q.data && q.data.users.length === 0 && <Empty title="Belum ada akun mekanik">Undang mekanik klien atau mitra agar mereka bisa melapor kerusakan.</Empty>}
      {q.data && q.data.users.length > 0 && (
        <div className={`${ui.card} ${ui.tableWrap}`} style={{ marginTop: done ? 14 : 0 }}>
          <table className={ui.table}>
            <caption className="sr-only">Akun mekanik</caption>
            <thead>
              <tr>
                <th scope="col">Nama</th>
                <th scope="col">Jenis</th>
                <th scope="col">Cakupan site</th>
                <th scope="col">Ketentuan</th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className="sr-only">Aksi</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {q.data.users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong>{u.name}</strong>
                    <br />
                    <span className={ui.muted}>{u.email}</span>
                  </td>
                  <td>{u.isPartner ? "Mitra" : "Mekanik klien"}</td>
                  <td>{u.scopeSiteIds.map(siteName).join(", ")}</td>
                  <td>{u.termsAcceptedAt ? `Disetujui ${dateOnly(u.termsAcceptedAt)}` : "Belum login"}</td>
                  <td>
                    <span className={`${ui.tag} ${u.status === "ACTIVE" ? ui.statusDone : ui.status}`}>{u.status === "ACTIVE" ? "Aktif" : "Nonaktif"}</span>
                  </td>
                  <td>
                    <button type="button" className={ui.ghost} disabled={toggle.isPending} onClick={() => toggle.mutate(u)}>
                      {u.status === "ACTIVE" ? "Nonaktifkan" : "Aktifkan"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {adding && q.data && (
        <InviteDialog
          sites={q.data.sites}
          onClose={() => setAdding(false)}
          onDone={(email) => {
            setAdding(false);
            setDone(`Undangan dengan password sementara dikirim ke ${email}. Di lingkungan demo, email tersimpan di kotak keluar Mode Demo.`);
            void qc.invalidateQueries({ queryKey: ["client-users"] });
          }}
        />
      )}
    </>
  );
}

function InviteDialog({ sites, onClose, onDone }: { sites: { id: string; name: string }[]; onClose: () => void; onDone: (email: string) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [isPartner, setPartner] = useState(false);
  const [scope, setScope] = useState<string[]>(sites.length === 1 ? [sites[0].id] : []);
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api.post("/client/users", { name, email, isPartner, scopeSiteIds: scope }),
    onSuccess: () => onDone(email),
    onError: (e) => setError(errorText(e)),
  });
  return (
    <Dialog open onClose={onClose} title="Undang mekanik">
      <form
        className={ui.stack}
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim() || !email.trim()) return setError("Nama dan email wajib diisi.");
          if (!scope.length) return setError("Pilih minimal satu site.");
          save.mutate();
        }}
      >
        <Field label="Nama" htmlFor="u-name">
          <input id="u-name" className={ui.input} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Email" htmlFor="u-email">
          <input id="u-email" type="email" className={ui.input} value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <label className={ui.check}>
          <input type="checkbox" checked={isPartner} onChange={(e) => setPartner(e.target.checked)} />
          Mekanik mitra (subkontraktor)
        </label>
        <fieldset className={ui.field} style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className={ui.label}>Cakupan site</legend>
          {sites.map((s) => (
            <label key={s.id} className={ui.check}>
              <input type="checkbox" checked={scope.includes(s.id)} onChange={(e) => setScope((v) => (e.target.checked ? [...v, s.id] : v.filter((x) => x !== s.id)))} />
              {s.name}
            </label>
          ))}
        </fieldset>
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
            Kirim undangan
          </button>
        </div>
      </form>
    </Dialog>
  );
}
