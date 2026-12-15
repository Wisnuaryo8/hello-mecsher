"use client";

import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ROLE_LABEL } from "@mecsher/domain";
import { Glyph, Loading, Tabs, ui } from "@/components/ui";
import { api, compressImage, errorText, fileUrl, newId, upload, type Uploaded } from "@/lib/api";
import { timeOnly } from "@/lib/format";
import { getSocket, useSocketEvent } from "@/lib/socket";
import type { Me, Message } from "@/lib/types";
import s from "./case.module.css";

type Feed = { lastSeq: number; myLastRead: number; othersLastRead: number; messages: Message[] };

const QUICK_REPLIES = [
  "Mohon kirim foto konektor dari dekat.",
  "Mohon kirim video saat engine dihidupkan.",
  "Berapa nilai HM saat ini?",
  "Apakah ada kode error di monitor?",
  "Saya mulai video call sekarang.",
];

function merge(list: Message[], incoming: Message[]) {
  const out = [...list];
  for (const m of incoming) {
    const i = out.findIndex((x) => x.id === m.id || (m.clientMsgId && x.clientMsgId === m.clientMsgId));
    if (i >= 0) out[i] = { ...m, pending: false, failed: false };
    else out.push(m);
  }
  return out.sort((a, b) => (a.pending || a.failed ? 1 : 0) - (b.pending || b.failed ? 1 : 0) || a.seq - b.seq);
}

export function Chat({
  caseId,
  me,
  canSend,
  readOnly,
  canInternal,
  quickReplies,
  headerTools,
}: {
  caseId: string;
  me: Me;
  canSend: boolean;
  readOnly: boolean;
  canInternal: boolean;
  quickReplies: boolean;
  headerTools?: React.ReactNode;
}) {
  const [tab, setTab] = useState<"case" | "internal">("case");
  const internal = tab === "internal";
  return (
    <section className={s.chat} aria-label="Percakapan kasus">
      <div className={s.chatHead}>
        {canInternal ? (
          <Tabs
            label="Jenis percakapan"
            value={tab}
            onChange={setTab}
            tabs={[
              { id: "case", label: "Chat kasus" },
              { id: "internal", label: "Catatan internal" },
            ]}
          />
        ) : (
          <h2 style={{ padding: "10px 4px", fontWeight: 600, fontSize: 16 }}>Chat kasus</h2>
        )}
        <div className={s.chatTools}>{headerTools}</div>
      </div>
      <Thread key={tab} caseId={caseId} me={me} internal={internal} canSend={canSend && !readOnly} readOnly={readOnly} quickReplies={quickReplies && !internal} />
    </section>
  );
}

function Thread({ caseId, me, internal, canSend, readOnly, quickReplies }: { caseId: string; me: Me; internal: boolean; canSend: boolean; readOnly: boolean; quickReplies: boolean }) {
  const feed = useQuery({ queryKey: ["messages", caseId, internal], queryFn: () => api.get<Feed>(`/cases/${caseId}/messages?internal=${internal}`) });
  // Pesan dari server digabung dengan pesan live (socket, resync, optimistis) tanpa effect.
  const [live, setMessages] = useState<Message[]>([]);
  const [liveRead, setOthersRead] = useState(0);
  const messages = useMemo(() => merge(feed.data?.messages ?? [], live), [feed.data, live]);
  const othersRead = Math.max(feed.data?.othersLastRead ?? 0, liveRead);
  const [typing, setTyping] = useState<{ name: string; at: number } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const lastSeq = useRef(0);
  const stick = useRef(true);

  useEffect(() => {
    lastSeq.current = messages.reduce((m, x) => (x.pending || x.failed ? m : Math.max(m, x.seq)), 0);
  }, [messages]);

  // Pesan yang terlewat saat koneksi putus diambil ulang setelah tersambung kembali.
  const resync = useCallback(async () => {
    try {
      const r = await api.get<Feed>(`/cases/${caseId}/messages?internal=${internal}&after=${lastSeq.current}`);
      setMessages((prev) => merge(prev, r.messages));
      setOthersRead((v) => Math.max(v, r.othersLastRead));
    } catch {
      /* the next reconnect retries */
    }
  }, [caseId, internal]);

  useEffect(() => {
    const sock = getSocket();
    sock.on("connect", resync);
    return () => {
      sock.off("connect", resync);
    };
  }, [resync]);

  useSocketEvent<{ caseId: string; internal: boolean; message: Message }>("chat.message", (p) => {
    if (p.caseId !== caseId || p.internal !== internal) return;
    setMessages((prev) => merge(prev, [p.message]));
    if (p.message.sender?.name && p.message.sender.name === typing?.name) setTyping(null);
  });
  useSocketEvent<{ caseId: string; internal: boolean; userId: string; seq: number }>("chat.receipt", (p) => {
    if (p.caseId === caseId && p.internal === internal && p.userId !== me.id) setOthersRead((v) => Math.max(v, p.seq));
  });
  useSocketEvent<{ caseId: string; internal: boolean; userId: string; name: string }>("chat.typing", (p) => {
    if (p.caseId === caseId && p.internal === internal && p.userId !== me.id) setTyping({ name: p.name, at: Date.now() });
  });

  useEffect(() => {
    if (!typing) return;
    const t = setTimeout(() => setTyping(null), 4000);
    return () => clearTimeout(t);
  }, [typing]);

  // Tandai dibaca saat ada pesan baru dan tab sedang terlihat.
  const confirmed = messages.filter((m) => !m.pending && !m.failed);
  const newest = confirmed.length ? confirmed[confirmed.length - 1].seq : 0;
  useEffect(() => {
    if (!newest || document.visibilityState !== "visible") return;
    void api.post(`/cases/${caseId}/messages/read`, { seq: newest, internal }).catch(() => undefined);
  }, [newest, caseId, internal]);

  useEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  async function send(body: string, file?: Uploaded) {
    const clientMsgId = newId();
    const draft: Message = {
      id: `local-${clientMsgId}`,
      seq: Number.MAX_SAFE_INTEGER,
      type: file ? (file.mime.startsWith("image/") ? "IMAGE" : file.mime.startsWith("video/") ? "VIDEO" : "DOCUMENT") : "TEXT",
      body,
      card: null,
      createdAt: new Date().toISOString(),
      clientMsgId,
      sender: { id: me.id, name: me.name, role: me.role },
      attachment: file ? { ...file } : null,
      pending: true,
    };
    stick.current = true;
    setMessages((prev) => [...prev, draft]);
    await deliver(draft, file?.id);
  }

  async function deliver(draft: Message, attachmentId?: string) {
    try {
      const saved = await api.post<Message>(`/cases/${caseId}/messages`, { clientMsgId: draft.clientMsgId, internal, body: draft.body, attachmentId });
      setMessages((prev) => merge(prev, [saved]));
    } catch {
      setMessages((prev) => prev.map((m) => (m.clientMsgId === draft.clientMsgId ? { ...m, pending: false, failed: true } : m)));
    }
  }

  const mineLastSeq = [...confirmed].reverse().find((m) => m.sender?.id === me.id)?.seq ?? 0;

  return (
    <>
      <div
        ref={listRef}
        className={`${s.messages} ${internal ? s.internalBg : ""}`}
        role="log"
        aria-live="polite"
        aria-label={internal ? "Catatan internal" : "Pesan"}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        {feed.isLoading && <Loading label="Memuat pesan" />}
        {feed.isError && (
          <div className={`${ui.state} ${ui.stateError}`} role="alert">
            <strong>Pesan gagal dimuat</strong>
            <p>{errorText(feed.error)}</p>
            <button type="button" className={ui.secondary} onClick={() => void feed.refetch()}>
              Coba lagi
            </button>
          </div>
        )}
        {feed.data && messages.length === 0 && (
          <div className={ui.state}>
            <strong>{internal ? "Belum ada catatan internal" : "Belum ada pesan"}</strong>
            <p>{internal ? "Catatan ini hanya terlihat oleh spesialis, Technical Lead, dan coordinator." : "Tulis pesan pertama untuk memulai percakapan."}</p>
          </div>
        )}
        {messages.map((m) => (
          <MessageRow
            key={m.id}
            m={m}
            mine={m.sender?.id === me.id}
            read={m.sender?.id === me.id && m.seq === mineLastSeq && othersRead >= m.seq}
            onRetry={() => {
              setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, failed: false, pending: true } : x)));
              void deliver(m, m.attachment?.id);
            }}
          />
        ))}
      </div>
      {readOnly ? (
        <p className={s.composer} style={{ fontFamily: "var(--font-sf)", fontSize: 14, color: "var(--muted)" }}>
          Kasus sudah ditutup lebih dari 7 hari. Chat hanya bisa dibaca.
        </p>
      ) : canSend ? (
        <Composer caseId={caseId} internal={internal} onSend={send} typing={typing?.name} quickReplies={quickReplies} />
      ) : (
        <p className={s.composer} style={{ fontFamily: "var(--font-sf)", fontSize: 14, color: "var(--muted)" }}>
          Chat terbuka untuk peserta kasus setelah spesialis menerima kasus.
        </p>
      )}
    </>
  );
}

function MessageRow({ m, mine, read, onRetry }: { m: Message; mine: boolean; read: boolean; onRetry: () => void }) {
  if (m.type === "SYSTEM" && !m.card) {
    return (
      <p className={s.system}>
        {m.body} <span aria-hidden>·</span> {timeOnly(m.createdAt)}
      </p>
    );
  }
  if (m.card) return <CardMessage m={m} />;
  return (
    <div className={`${s.msg} ${mine ? s.msgMine : ""}`}>
      <span className={s.msgMeta}>
        {mine ? "Anda" : (m.sender?.name ?? "Sistem")}
        {!mine && m.sender?.role ? `, ${ROLE_LABEL[m.sender.role]}` : ""} · {m.pending ? "mengirim" : timeOnly(m.createdAt)}
      </span>
      <div className={`${s.bubble} ${m.failed ? s.bubbleFailed : ""}`}>
        {m.body && <span>{m.body}</span>}
        {m.attachment && <Attachment a={m.attachment} />}
      </div>
      {m.failed && (
        <button type="button" className={ui.ghost} onClick={onRetry} style={{ color: "var(--danger)" }}>
          Gagal terkirim. Kirim ulang
        </button>
      )}
      {read && <span className={s.receipt}>Dibaca</span>}
    </div>
  );
}

function Attachment({ a }: { a: NonNullable<Message["attachment"]> }) {
  const url = fileUrl(a.url);
  if (a.mime.startsWith("image/"))
    return (
      <a href={url} target="_blank" rel="noreferrer">
        {/* eslint-disable-next-line @next/next/no-img-element -- user uploads served by the API, sizes unknown */}
        <img src={url} alt={a.fileName} className={s.attachImg} width={260} height={195} loading="lazy" />
      </a>
    );
  if (a.mime.startsWith("video/")) return <video src={url} controls className={s.attachVideo} width={280} height={158} preload="metadata" />;
  if (a.mime.startsWith("audio/")) return <audio src={url} controls style={{ marginTop: 4 }} />;
  return (
    <a href={url} target="_blank" rel="noreferrer" className={s.attachFile}>
      <Glyph name="file" size={18} />
      {a.fileName}
    </a>
  );
}

function CardMessage({ m }: { m: Message }) {
  const c = (m.card ?? {}) as Record<string, unknown>;
  const kind = c.kind as string;
  const str = (k: string) => (typeof c[k] === "string" ? (c[k] as string) : "");
  const arr = (k: string) => (Array.isArray(c[k]) ? (c[k] as string[]) : []);
  const time = timeOnly(m.createdAt);
  if (kind === "REPORT_SUMMARY")
    return (
      <div className={s.card}>
        <div className={s.cardBand} data-tone={c.priority === "P1" ? "danger" : undefined}>
          <span>Ringkasan laporan</span>
          <span>{time}</span>
        </div>
        <div className={s.cardBody}>
          <strong>
            {str("unit")} · {str("symptom")} · {String(c.priority ?? "")}
          </strong>
          <span>{str("text")}</span>
          {arr("faultCodes").length > 0 && <span>Kode error: {arr("faultCodes").join(", ")}</span>}
          <span>
            HM {String(c.hourMeter ?? "-")} · {str("warranty")}
          </span>
          {c.emergency === true && <strong style={{ color: "var(--danger)" }}>Pelapor menandai ada cedera, api, atau bahaya langsung.</strong>}
        </div>
      </div>
    );
  if (kind === "GUIDED_STEP")
    return (
      <div className={s.card}>
        <div className={s.cardBand} data-tone={c.riskLevel === "PHYSICAL" ? "danger" : "ink"}>
          <span>
            Langkah {String(c.seq ?? "")} · {str("riskLabel")}
          </span>
          <span>{time}</span>
        </div>
        <div className={s.cardBody}>
          <span>{str("instruction")}</span>
          {str("referenceValue") && <span>Nilai acuan: {str("referenceValue")}</span>}
          <a href="#langkah" className={ui.textLink}>
            Buka panel langkah terpandu
          </a>
        </div>
      </div>
    );
  if (kind === "SAFETY_CHECKLIST")
    return (
      <div className={s.card}>
        <div className={s.cardBand}>
          <span>Checklist keselamatan selesai</span>
          <span>{time}</span>
        </div>
        <div className={s.cardBody}>
          <span>Dikonfirmasi oleh {str("confirmedBy")}:</span>
          <ul>
            {arr("items").map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </div>
      </div>
    );
  if (kind === "ONSITE_RECOMMENDATION")
    return (
      <div className={s.card}>
        <div className={s.cardBand} data-tone="ink">
          <span>Rekomendasi kunjungan on-site</span>
          <span>{time}</span>
        </div>
        <div className={s.cardBody}>
          <span>{str("notes")}</span>
          <ul>
            {arr("criteria").map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
          <span>Sistem: {arr("skills").join(", ")}</span>
          <span>Perkiraan durasi: {String(c.durationHours ?? "-")} jam</span>
          {str("tools") && <span>Tools: {str("tools")}</span>}
          {str("parts") && <span>Part: {str("parts")}</span>}
        </div>
      </div>
    );
  if (kind === "RFU_REQUEST")
    return (
      <div className={s.card}>
        <div className={s.cardBand}>
          <span>Mohon konfirmasi unit siap operasi</span>
          <span>{time}</span>
        </div>
        <div className={s.cardBody}>
          <span>
            {str("resolution")}: {str("component")}
          </span>
          <span>{str("action")}</span>
        </div>
      </div>
    );
  if (kind === "SNAPSHOT")
    return (
      <div className={s.card}>
        <div className={s.cardBand} data-tone="ink">
          <span>Snapshot video call · {m.sender?.name}</span>
          <span>{time}</span>
        </div>
        <div className={s.cardBody}>
          {m.attachment && <Attachment a={m.attachment} />}
          {str("note") && <span>{str("note")}</span>}
        </div>
      </div>
    );
  return <p className={s.system}>{m.body}</p>;
}

function Composer({
  caseId,
  internal,
  onSend,
  typing,
  quickReplies,
}: {
  caseId: string;
  internal: boolean;
  onSend: (body: string, file?: Uploaded) => Promise<void>;
  typing?: string;
  quickReplies: boolean;
}) {
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const lastTyping = useRef(0);
  const inputId = useMemo(() => `composer-${internal ? "int" : "case"}`, [internal]);

  async function submit() {
    const body = text.trim();
    if (!body && !file) return;
    setBusy(true);
    setError("");
    try {
      let up: Uploaded | undefined;
      if (file) {
        if (file.size > 60 * 1024 * 1024) throw new Error("Ukuran file maksimal 60 MB.");
        up = await upload(await compressImage(file), file.name);
      }
      setText("");
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
      await onSend(body, up);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={s.composer}>
      <p className={s.typing} aria-live="polite">
        {typing ? `${typing} sedang mengetik...` : ""}
      </p>
      {quickReplies && (
        <div className={s.quick} aria-label="Balasan cepat">
          {QUICK_REPLIES.map((q) => (
            <button key={q} type="button" onClick={() => setText(q)}>
              {q}
            </button>
          ))}
        </div>
      )}
      {file && (
        <div className={s.pendingFile}>
          <span>{file.name}</span>
          <button
            type="button"
            className={ui.ghost}
            onClick={() => {
              setFile(null);
              if (fileInput.current) fileInput.current.value = "";
            }}
          >
            Batal
          </button>
        </div>
      )}
      {error && (
        <p className={ui.error} role="alert">
          {error}
        </p>
      )}
      <div className={s.composerRow}>
        <input
          ref={fileInput}
          type="file"
          accept="image/*,video/*,audio/*,application/pdf"
          className="sr-only"
          id={`${inputId}-file`}
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <label htmlFor={`${inputId}-file`} className={s.attachBtn} aria-label="Lampirkan foto, video, atau dokumen">
          <Glyph name="attach" size={20} />
        </label>
        <label htmlFor={inputId} className="sr-only">
          {internal ? "Tulis catatan internal" : "Tulis pesan"}
        </label>
        <textarea
          id={inputId}
          rows={1}
          value={text}
          placeholder={internal ? "Catatan untuk tim internal" : "Tulis pesan"}
          onChange={(e) => {
            setText(e.target.value);
            if (Date.now() - lastTyping.current > 2000) {
              lastTyping.current = Date.now();
              getSocket().emit("chat.typing", { caseId, internal });
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
        />
        <button type="button" className={s.sendBtn} aria-label="Kirim" disabled={busy || (!text.trim() && !file)} onClick={() => void submit()}>
          <Glyph name="send" size={20} />
        </button>
      </div>
    </div>
  );
}
