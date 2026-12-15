"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { KB_STATUS_LABEL, MODEL_FAMILIES, MODEL_FAMILY_LABEL, SYSTEMS, SYSTEM_LABEL, type KbStatus, type ModelFamily, type SystemArea } from "@mecsher/domain";
import p from "@/components/common/page.module.css";
import { Empty, ErrorBox, Field, Loading, Notice, PageHead, Tabs, ui } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { dateOnly } from "@/lib/format";
import { useMe, type Area } from "@/lib/session";

export type KbArticle = {
  id: string;
  title: string;
  modelFamily: ModelFamily;
  system: SystemArea;
  faultCodes: string[];
  symptoms: string;
  steps: string;
  safetyNotes: string;
  version: number;
  status: KbStatus;
  isPlaceholder: boolean;
  authorId: string;
  reviewerId: string | null;
  sourceCaseIds: string[];
  publishedAt: string | null;
  updatedAt: string;
  authorName: string;
  reviewerName: string | null;
};

const statusCls: Record<KbStatus, string> = { DRAFT: ui.status, IN_REVIEW: ui.statusAction, PUBLISHED: ui.statusDone, RETIRED: ui.status };

/** Daftar dan pencarian KB. Spesialis melihat draf miliknya, Technical Lead melihat antrean review. */
export function KbList({ area }: { area: Area }) {
  const me = useMe().data;
  const internal = area !== "klien";
  const reviewer = me?.role === "TECH_LEAD" || me?.role === "SUPER_ADMIN";
  const [tab, setTab] = useState<"published" | "mine" | "review">("published");
  const [q, setQ] = useState("");
  const [family, setFamily] = useState("");
  const [code, setCode] = useState("");
  const params = new URLSearchParams({ q });
  if (family) params.set("modelFamily", family);
  if (code) params.set("faultCode", code);
  if (tab === "mine") params.set("mine", "true");
  if (tab === "review") params.set("status", "IN_REVIEW");
  const list = useQuery({ queryKey: ["kb", tab, q, family, code], queryFn: () => api.get<KbArticle[]>(`/kb/search?${params.toString()}`) });
  const rows = (list.data ?? []).filter((a) => (tab === "published" ? a.status === "PUBLISHED" : true));

  return (
    <>
      <PageHead title="Knowledge base" sub="Panduan per model family, sistem, dan kode error. Artikel dianonimkan dari kasus nyata." />
      <div className={p.toolbar}>
        <div className={p.search}>
          <Field label="Cari" htmlFor="kb-q">
            <input id="kb-q" className={ui.input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Gejala atau komponen" />
          </Field>
        </div>
        <Field label="Model family" htmlFor="kb-f">
          <select id="kb-f" className={ui.select} value={family} onChange={(e) => setFamily(e.target.value)}>
            <option value="">Semua</option>
            {MODEL_FAMILIES.map((m) => (
              <option key={m} value={m}>
                {MODEL_FAMILY_LABEL[m]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Kode error" htmlFor="kb-c">
          <input id="kb-c" className={ui.input} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Contoh: E-02" />
        </Field>
      </div>
      {internal && (
        <Tabs
          label="Daftar artikel"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "published", label: "Terpublikasi" },
            { id: "mine", label: "Tulisan saya" },
            ...(reviewer ? [{ id: "review" as const, label: "Menunggu review" }] : []),
          ]}
        />
      )}
      <div style={{ marginTop: 16 }} role={internal ? "tabpanel" : undefined} id={internal ? `panel-${tab}` : undefined} aria-labelledby={internal ? `tab-${tab}` : undefined}>
        {list.isLoading && <Loading />}
        {list.isError && <ErrorBox error={list.error} onRetry={() => void list.refetch()} />}
        {list.data && rows.length === 0 && (
          <Empty title="Tidak ada artikel">{tab === "mine" ? "Buat draf dari layar kasus yang sudah selesai (tombol Buat draf KB)." : "Coba kata kunci atau filter lain."}</Empty>
        )}
        <ul className={p.rows}>
          {rows.map((a) => (
            <li key={a.id}>
              <Link href={`/${area}/kb/${a.id}`} className={p.rowCard} style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
                <div className={p.rowMain}>
                  <p className={p.rowTitle}>{a.title}</p>
                  <p className={p.rowSub}>
                    {MODEL_FAMILY_LABEL[a.modelFamily]} · {SYSTEM_LABEL[a.system]}
                    {a.faultCodes.length ? ` · ${a.faultCodes.join(", ")}` : ""}
                  </p>
                  <div className={p.rowTags}>
                    {internal && <span className={`${ui.tag} ${statusCls[a.status]}`}>{KB_STATUS_LABEL[a.status]}</span>}
                    {a.isPlaceholder && <span className={`${ui.tag} ${ui.status}`}>Konten contoh</span>}
                  </div>
                </div>
                <div className={p.rowSide}>
                  <span className={ui.small}>Versi {a.version}</span>
                  {internal && <span className={ui.small}>{a.authorName}</span>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

/** Satu artikel: baca, edit draf (penulis), ajukan review, publish/tolak (Technical Lead, bukan penulis). */
export function KbArticleView({ id, area }: { id: string; area: Area }) {
  const me = useMe().data;
  const qc = useQueryClient();
  const a = useQuery({ queryKey: ["kb-article", id], queryFn: () => api.get<KbArticle>(`/kb/articles/${id}`) });
  const [editing, setEditing] = useState(false);
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const act = useMutation({
    mutationFn: (action: "submit" | "publish" | "reject" | "retire") => api.post(`/kb/articles/${id}/actions/${action}`, action === "reject" ? { comment } : {}),
    onMutate: () => setError(""),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["kb-article", id] });
      void qc.invalidateQueries({ queryKey: ["kb"] });
      void qc.invalidateQueries({ queryKey: ["approvals"] });
    },
    onError: (e) => setError(errorText(e)),
  });

  if (a.isLoading || !me) return <Loading />;
  if (a.isError || !a.data) return <ErrorBox error={a.error} onRetry={() => void a.refetch()} />;
  const k = a.data;
  const author = k.authorId === me.id;
  const reviewer = me.role === "TECH_LEAD" || me.role === "SUPER_ADMIN";
  const back = { href: `/${area}/kb`, label: "Knowledge base" };

  if (editing) return <KbEditor article={k} onDone={() => setEditing(false)} />;

  return (
    <article style={{ maxWidth: 860 }}>
      <PageHead title={k.title} sub={`${MODEL_FAMILY_LABEL[k.modelFamily]} · ${SYSTEM_LABEL[k.system]} · versi ${k.version}`} back={back} />
      <div className={ui.stack}>
        <div className={ui.row}>
          {area !== "klien" && <span className={`${ui.tag} ${statusCls[k.status]}`}>{KB_STATUS_LABEL[k.status]}</span>}
          {k.faultCodes.map((c) => (
            <span key={c} className={`${ui.tag} ${ui.status}`}>
              {c}
            </span>
          ))}
          {k.isPlaceholder && <span className={`${ui.tag} ${ui.status}`}>Konten contoh</span>}
        </div>
        {k.isPlaceholder && <Notice>Artikel ini berisi teks contoh sampai diganti konten dari Technical Lead. Jangan dipakai sebagai acuan perbaikan.</Notice>}
        <section className={ui.card}>
          <div className={ui.band}>Gejala</div>
          <p className={ui.dialogText} style={{ whiteSpace: "pre-wrap" }}>
            {k.symptoms}
          </p>
        </section>
        <section className={ui.card}>
          <div className={ui.band}>Langkah penanganan</div>
          <p className={ui.dialogText} style={{ whiteSpace: "pre-wrap" }}>
            {k.steps}
          </p>
        </section>
        {k.safetyNotes && (
          <section className={ui.card} style={{ boxShadow: "var(--shadow-card), inset 0 0 0 2px var(--danger)" }}>
            <h2 style={{ fontWeight: 600, fontSize: 16, color: "var(--danger)", marginBottom: 8 }}>Catatan keselamatan</h2>
            <p className={ui.dialogText} style={{ whiteSpace: "pre-wrap" }}>
              {k.safetyNotes}
            </p>
          </section>
        )}
        {area !== "klien" && (
          <p className={ui.small}>
            Penulis {k.authorName}
            {k.reviewerName ? ` · direview ${k.reviewerName}` : ""}
            {k.publishedAt ? ` · terbit ${dateOnly(k.publishedAt)}` : ""}
          </p>
        )}

        {area !== "klien" && (
          <div className={ui.cardFlat}>
            <div className={ui.stack}>
              {author && k.status === "DRAFT" && <p className={ui.small}>Draf hanya terlihat oleh Anda dan reviewer. Ajukan review ke Technical Lead yang bukan penulis.</p>}
              {k.status === "IN_REVIEW" && reviewer && (
                <Field label="Komentar penolakan (wajib bila menolak)" htmlFor="kb-comment">
                  <textarea id="kb-comment" className={ui.textarea} rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
                </Field>
              )}
              {error && (
                <p className={ui.error} role="alert">
                  {error}
                </p>
              )}
              <div className={ui.actionsStart}>
                {author && k.status === "DRAFT" && (
                  <>
                    <button type="button" className={ui.primary} disabled={act.isPending} onClick={() => act.mutate("submit")}>
                      Ajukan review
                    </button>
                    <button type="button" className={ui.secondary} onClick={() => setEditing(true)}>
                      Edit draf
                    </button>
                  </>
                )}
                {reviewer && k.status === "IN_REVIEW" && (
                  <>
                    <button type="button" className={ui.primary} disabled={act.isPending} onClick={() => act.mutate("publish")}>
                      Publikasikan
                    </button>
                    <button
                      type="button"
                      className={ui.secondary}
                      disabled={act.isPending}
                      onClick={() => (comment.trim() ? act.mutate("reject") : setError("Tulis komentar sebelum menolak."))}
                    >
                      Kembalikan ke penulis
                    </button>
                  </>
                )}
                {reviewer && k.status === "PUBLISHED" && (
                  <button type="button" className={ui.secondary} disabled={act.isPending} onClick={() => act.mutate("retire")}>
                    Pensiunkan artikel
                  </button>
                )}
                {!author && !reviewer && k.status !== "PUBLISHED" && <p className={ui.small}>Menunggu review Technical Lead.</p>}
              </div>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

function KbEditor({ article, onDone }: { article: KbArticle; onDone: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ ...article, faultCodes: article.faultCodes.join(", ") });
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () =>
      api.put(`/kb/articles/${article.id}`, {
        title: f.title,
        modelFamily: f.modelFamily,
        system: f.system,
        faultCodes: f.faultCodes
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
        symptoms: f.symptoms,
        steps: f.steps,
        safetyNotes: f.safetyNotes,
        sourceCaseIds: article.sourceCaseIds,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["kb-article", article.id] });
      onDone();
    },
    onError: (e) => setError(errorText(e)),
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((v) => ({ ...v, [k]: e.target.value }));
  return (
    <form
      style={{ maxWidth: 860 }}
      className={ui.stack}
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <PageHead title="Edit draf artikel" />
      <Field label="Judul" htmlFor="e-title">
        <input id="e-title" className={ui.input} value={f.title} onChange={set("title")} />
      </Field>
      <div className={ui.grid3}>
        <Field label="Model family" htmlFor="e-mf">
          <select id="e-mf" className={ui.select} value={f.modelFamily} onChange={set("modelFamily")}>
            {MODEL_FAMILIES.map((m) => (
              <option key={m} value={m}>
                {MODEL_FAMILY_LABEL[m]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Sistem" htmlFor="e-sys">
          <select id="e-sys" className={ui.select} value={f.system} onChange={set("system")}>
            {SYSTEMS.map((m) => (
              <option key={m} value={m}>
                {SYSTEM_LABEL[m]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Kode error (pisahkan koma)" htmlFor="e-codes">
          <input id="e-codes" className={ui.input} value={f.faultCodes} onChange={set("faultCodes")} />
        </Field>
      </div>
      <Field label="Gejala" htmlFor="e-sym">
        <textarea id="e-sym" className={ui.textarea} rows={3} value={f.symptoms} onChange={set("symptoms")} />
      </Field>
      <Field label="Langkah penanganan" htmlFor="e-steps">
        <textarea id="e-steps" className={ui.textarea} rows={8} value={f.steps} onChange={set("steps")} />
      </Field>
      <Field label="Catatan keselamatan" htmlFor="e-safety">
        <textarea id="e-safety" className={ui.textarea} rows={3} value={f.safetyNotes} onChange={set("safetyNotes")} />
      </Field>
      {error && (
        <p className={ui.error} role="alert">
          {error}
        </p>
      )}
      <div className={ui.actionsStart}>
        <button type="submit" className={ui.primary} disabled={save.isPending}>
          Simpan draf
        </button>
        <button type="button" className={ui.secondary} onClick={onDone}>
          Batal
        </button>
      </div>
    </form>
  );
}
