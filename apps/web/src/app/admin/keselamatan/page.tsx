"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import p from "@/components/common/page.module.css";
import { ErrorBox, Loading, Notice, PageHead, ui } from "@/components/ui";
import { api, errorText, newId } from "@/lib/api";
import { useMe } from "@/lib/session";

type Item = { id: string; label: string };
type Settings = { must_onsite_list: Item[]; safety_checklist: { version: number; items: Item[] } };

/** Daftar wajib on-site dan template checklist keselamatan dikelola Technical Lead (DRD 8.6, 12.2). */
export default function Safety() {
  const me = useMe().data;
  const q = useQuery({ queryKey: ["settings"], queryFn: () => api.get<Settings>("/admin/settings") });
  const canEdit = me?.role === "TECH_LEAD" || me?.role === "SUPER_ADMIN";
  if (q.isLoading || !me) return <Loading />;
  if (q.isError || !q.data) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <>
      <PageHead title="Keselamatan" sub="Pekerjaan yang tidak boleh dipandu jarak jauh dan checklist yang wajib dilewati sebelum langkah terpandu." />
      <div className={p.twoCol} style={{ alignItems: "start" }}>
        <ListEditor
          title="Daftar wajib on-site"
          hint="Bila kasus menyentuh salah satu item ini, panduan remote berhenti dan sistem mewajibkan dispatch."
          settingKey="must_onsite_list"
          items={q.data.must_onsite_list}
          canEdit={canEdit}
          wrap={(items) => items}
        />
        <ListEditor
          title={`Checklist keselamatan (versi ${q.data.safety_checklist.version})`}
          hint="Mekanik klien mencentang semua item sebelum langkah terpandu pertama. Versi naik tiap kali diubah dan tercatat di setiap kasus."
          settingKey="safety_checklist"
          items={q.data.safety_checklist.items}
          canEdit={canEdit}
          wrap={(items) => ({ items })}
        />
      </div>
      {!canEdit && (
        <p className={ui.small} style={{ marginTop: 14 }}>
          Perubahan dilakukan oleh Technical Lead.
        </p>
      )}
    </>
  );
}

function ListEditor({ title, hint, settingKey, items, canEdit, wrap }: { title: string; hint: string; settingKey: string; items: Item[]; canEdit: boolean; wrap: (items: Item[]) => unknown }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Item[] | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const list = draft ?? items;
  const save = useMutation({
    mutationFn: () => api.put("/admin/settings", { [settingKey]: wrap(list.filter((i) => i.label.trim())) }),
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
  const edit = (i: number, label: string) => setDraft(list.map((x, j) => (j === i ? { ...x, label } : x)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...list];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setDraft(next);
  };

  return (
    <section className={ui.card}>
      <div className={ui.band}>{title}</div>
      <p className={ui.hint} style={{ marginBottom: 12 }}>
        {hint}
      </p>
      <ol className={ui.stack}>
        {list.map((it, i) => (
          <li key={it.id} className={ui.row} style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
            <span className={ui.mono} style={{ width: 22, paddingTop: canEdit ? 12 : 0 }}>
              {i + 1}.
            </span>
            {canEdit ? (
              <>
                <label className="sr-only" htmlFor={`${settingKey}-${it.id}`}>
                  Item {i + 1}
                </label>
                <textarea id={`${settingKey}-${it.id}`} className={ui.textarea} rows={2} value={it.label} onChange={(e) => edit(i, e.target.value)} style={{ flex: 1 }} />
                <div className={ui.stack} style={{ gap: 4 }}>
                  <button type="button" className={ui.ghost} disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Naikkan item ${i + 1}`}>
                    Naik
                  </button>
                  <button type="button" className={ui.ghost} onClick={() => setDraft(list.filter((_, j) => j !== i))} aria-label={`Hapus item ${i + 1}`}>
                    Hapus
                  </button>
                </div>
              </>
            ) : (
              <span>{it.label}</span>
            )}
          </li>
        ))}
      </ol>
      {canEdit && (
        <div className={ui.stack} style={{ marginTop: 12 }}>
          {error && <Notice tone="danger">{error}</Notice>}
          {saved && <Notice tone="ok">Tersimpan dan tercatat di audit log.</Notice>}
          <div className={ui.actionsStart}>
            <button type="button" className={ui.secondary} onClick={() => setDraft([...list, { id: newId().slice(0, 8), label: "" }])}>
              Tambah item
            </button>
            <button type="button" className={ui.primary} disabled={!draft || save.isPending} onClick={() => save.mutate()}>
              Simpan perubahan
            </button>
            {draft && (
              <button type="button" className={ui.ghost} onClick={() => setDraft(null)}>
                Batalkan
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
