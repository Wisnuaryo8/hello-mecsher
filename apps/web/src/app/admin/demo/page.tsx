"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Dialog, ErrorBox, Field, Loading, Notice, PageHead, ui } from "@/components/ui";
import p from "@/components/common/page.module.css";
import { api, errorText } from "@/lib/api";
import { dateTime } from "@/lib/format";

type Mail = { id: string; to: string; subject: string; body: string; createdAt: string };
type Settings = { demo_time_scale: number; constants: { timeScaleMax: number } };

/** Mode Demo (Lampiran A): reset data, faktor waktu, dan kotak keluar email simulasi. */
export default function Demo() {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api.get<Settings>("/admin/settings") });
  const outbox = useQuery({ queryKey: ["outbox"], queryFn: () => api.get<Mail[]>("/admin/demo/outbox"), refetchInterval: 15_000 });
  const [scale, setScale] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const [open, setOpen] = useState<Mail | null>(null);

  const reset = useMutation({
    mutationFn: () => api.post("/admin/demo/reset"),
    onSuccess: () => {
      setConfirm(false);
      setMsg({ tone: "ok", text: "Data demo dikembalikan ke kondisi awal (Lampiran B)." });
      void qc.invalidateQueries();
    },
    onError: (e) => setMsg({ tone: "danger", text: errorText(e) }),
  });
  const setTime = useMutation({
    mutationFn: (v: number) => api.put("/admin/demo/time-scale", { scale: v }),
    onSuccess: (_d, v) => {
      setScale(null);
      setMsg({ tone: "ok", text: v === 1 ? "Waktu kembali normal." : `Timer SLA berjalan ${v} kali lebih cepat.` });
      void qc.invalidateQueries({ queryKey: ["settings"] });
      void qc.invalidateQueries({ queryKey: ["board"] });
    },
    onError: (e) => setMsg({ tone: "danger", text: errorText(e) }),
  });

  if (settings.isLoading) return <Loading />;
  if (settings.isError || !settings.data) return <ErrorBox error={settings.error} onRetry={() => void settings.refetch()} />;
  const current = settings.data.demo_time_scale;
  const max = settings.data.constants.timeScaleMax;
  const value = scale ?? String(current);

  return (
    <>
      <PageHead title="Mode demo" sub="Kontrol untuk menjalankan skrip demo end-to-end. Hanya aktif bila server berjalan dengan DEMO_MODE." />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className={p.twoCol} style={{ marginTop: 12, alignItems: "start" }}>
        <section className={ui.card}>
          <div className={ui.band}>Faktor waktu</div>
          <p className={ui.small} style={{ marginBottom: 12 }}>
            Mempercepat timer SLA dan eskalasi agar skenario P1 bisa didemokan dalam beberapa menit. Saat ini {current}x.
          </p>
          <form
            className={ui.row}
            onSubmit={(e) => {
              e.preventDefault();
              const v = Number(value);
              if (!Number.isInteger(v) || v < 1 || v > max) return setMsg({ tone: "danger", text: `Isi angka bulat 1 sampai ${max}.` });
              setTime.mutate(v);
            }}
          >
            <Field label={`Faktor (1 sampai ${max})`} htmlFor="scale">
              <input id="scale" className={ui.input} inputMode="numeric" value={value} onChange={(e) => setScale(e.target.value)} style={{ width: 120 }} />
            </Field>
            <button type="submit" className={ui.primary} style={{ alignSelf: "flex-end" }} disabled={setTime.isPending}>
              Terapkan
            </button>
            {current !== 1 && (
              <button type="button" className={ui.secondary} style={{ alignSelf: "flex-end" }} onClick={() => setTime.mutate(1)}>
                Kembalikan normal
              </button>
            )}
          </form>
        </section>
        <section className={ui.card}>
          <div className={ui.band}>Reset data demo</div>
          <p className={ui.small} style={{ marginBottom: 12 }}>
            Menghapus semua kasus, chat, dispatch, dan approval, lalu memuat ulang klien, unit, spesialis, dan artikel KB dari Lampiran B. Sesi Anda diperbarui otomatis, pengguna lain perlu masuk ulang.
          </p>
          <button type="button" className={ui.danger} onClick={() => setConfirm(true)}>
            Reset data demo
          </button>
        </section>
      </div>

      <section className={ui.card} style={{ marginTop: 16 }}>
        <div className={ui.band}>Kotak keluar email simulasi</div>
        <p className={ui.hint} style={{ marginBottom: 10 }}>
          Email undangan, eskalasi P1, dan konfirmasi akses tidak benar-benar dikirim di prototype. Isinya tersimpan di sini.
        </p>
        {outbox.isLoading && <Loading />}
        {outbox.data?.length === 0 && <p className={ui.small}>Belum ada email.</p>}
        {outbox.data && outbox.data.length > 0 && (
          <div className={ui.tableWrap}>
            <table className={ui.table}>
              <caption className="sr-only">Kotak keluar</caption>
              <thead>
                <tr>
                  <th scope="col">Waktu</th>
                  <th scope="col">Kepada</th>
                  <th scope="col">Subjek</th>
                </tr>
              </thead>
              <tbody>
                {outbox.data.map((m) => (
                  <tr key={m.id}>
                    <td style={{ whiteSpace: "nowrap" }}>{dateTime(m.createdAt)}</td>
                    <td>{m.to}</td>
                    <td>
                      <button type="button" className={ui.textLink} onClick={() => setOpen(m)}>
                        {m.subject}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Reset data demo?">
        <p className={ui.dialogText}>Semua data transaksi hilang dan diganti data awal. Tindakan ini tidak bisa dibatalkan.</p>
        <div className={ui.actions}>
          <button type="button" className={ui.secondary} onClick={() => setConfirm(false)}>
            Batal
          </button>
          <button type="button" className={ui.danger} disabled={reset.isPending} onClick={() => reset.mutate()}>
            {reset.isPending ? "Mereset..." : "Reset sekarang"}
          </button>
        </div>
      </Dialog>
      {open && (
        <Dialog open onClose={() => setOpen(null)} title={open.subject} wide>
          <p className={ui.small} style={{ marginBottom: 10 }}>
            Kepada {open.to} · {dateTime(open.createdAt)}
          </p>
          <p className={ui.dialogText} style={{ whiteSpace: "pre-wrap" }}>
            {open.body}
          </p>
        </Dialog>
      )}
    </>
  );
}
