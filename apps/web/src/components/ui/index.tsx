"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { PRIORITY_LABEL, STATUS_LABEL, SLA_TARGET_LABEL, type CaseStatus, type Priority, type SlaTarget } from "@mecsher/domain";
import { countdown } from "@/lib/format";
import s from "./ui.module.css";

export { s as ui };

/* ---------------- icons ---------------- */

/** Ikon dari set UT ACE (diekspor dari file Figma). */
export function Icon({ name, size = 22, className }: { name: string; size?: number; className?: string }) {
  return <Image src={`/icons/${name}.svg`} alt="" aria-hidden width={size} height={size} className={className} />;
}

const GLYPHS: Record<string, ReactNode> = {
  // Clipboard: daftar kasus.
  cases: <path d="M8 4h8v3H8zM6 6H4v15h16V6h-2M8 12h8M8 16h5" />,
  // Truk tambang: unit.
  unit: <path d="M2 16V8h9v8M11 11h5l3 3v2h-8M5 19a2 2 0 1 0 0-.01M16 19a2 2 0 1 0 0-.01" />,
  users: <path d="M9 11a3.5 3.5 0 1 0 0-.01M2.5 20c.6-3.4 3.3-5.5 6.5-5.5s5.9 2.1 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c2 .7 3.2 2.5 3.5 5.2" />,
  book: <path d="M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z" />,
  check: <path d="M4 12.5l5 5L20 6.5" />,
  chart: <path d="M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3" />,
  list: <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />,
  qr: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2M14 18h2v2M18 18h2v2" />,
  camera: <path d="M3 8h4l2-3h6l2 3h4v12H3zM12 17a3.5 3.5 0 1 0 0-.01" />,
  video: <path d="M3 6h12v12H3zM15 10l6-3v10l-6-3" />,
  mic: <path d="M9 4h6v9H9zM5 11a7 7 0 0 0 14 0M12 18v3" />,
  micOff: <path d="M9 4h6v9H9zM5 11a7 7 0 0 0 14 0M12 18v3M3 3l18 18" />,
  videoOff: <path d="M3 6h12v12H3zM15 10l6-3v10l-6-3M2 2l20 20" />,
  hand: <path d="M7 12V6a1.5 1.5 0 0 1 3 0v5M10 11V4.5a1.5 1.5 0 0 1 3 0V11M13 11V5.5a1.5 1.5 0 0 1 3 0V12M16 12V8.5a1.5 1.5 0 0 1 3 0V14c0 4-2.5 7-6.5 7S6 18.5 5 15l-1.5-3.5A1.4 1.4 0 0 1 6 10.3L7 12" />,
  phoneOff: <path d="M4 15c4-4 12-4 16 0l-2 3-3-1v-2.5a9 9 0 0 0-6 0V17l-3 1z" />,
  flip: <path d="M4 9a8 8 0 0 1 14-3l2 2M20 4v4h-4M20 15a8 8 0 0 1-14 3l-2-2M4 20v-4h4" />,
  image: <path d="M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15.5 9a1.5 1.5 0 1 0 0-.01" />,
  file: <path d="M6 3h8l4 4v14H6zM14 3v4h4" />,
  arrowLeft: <path d="M19 12H5M11 6l-6 6 6 6" />,
  dispatch: <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-.01" />,
  shield: <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />,
  calendar: <path d="M4 6h16v14H4zM4 10h16M8 3v5M16 3v5" />,
  settings: <path d="M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4" />,
  play: <path d="M7 4l13 8-13 8z" />,
  inbox: <path d="M3 13l3-8h12l3 8v6H3zM3 13h5l1.5 2.5h5L16 13h5" />,
  search: <path d="M10.5 17a6.5 6.5 0 1 0 0-.01M15.5 15.5L21 21" />,
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="M5 5l14 14M19 5L5 19" />,
  arrowUp: <path d="M12 19V5M6 11l6-6 6 6" />,
  send: <path d="M4 12l16-8-6 16-2.5-6.5z" />,
  attach: <path d="M15 7l-6.5 6.5a2 2 0 0 0 3 3L18 10a4 4 0 0 0-6-6l-6.5 6.5a6 6 0 0 0 8.5 8.5L20 13" />,
  bell: <path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0" />,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  logout: <path d="M14 4h6v16h-6M10 8l-4 4 4 4M6 12h10" />,
  print: <path d="M7 9V3h10v6M7 17H4v-8h16v8h-3M7 14h10v7H7z" />,
  annotate: <path d="M4 20l4-1 11-11-3-3L5 16zM14 6l3 3" />,
};

/** Ikon garis sederhana untuk konsep yang tidak ada di set UT ACE. Ujung siku, bukan gaya Lucide. */
export function Glyph({ name, size = 20, label }: { name: keyof typeof GLYPHS | string; size?: number; label?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden={label ? undefined : true}
      role={label ? "img" : undefined}
      aria-label={label}
    >
      {GLYPHS[name] ?? null}
    </svg>
  );
}

/** Teks logo. Tidak ada logo grafis karena belum ada aset resmi (R-23). */
export function Wordmark({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  return (
    <span className={`wordmark wordmark-${size}`}>
      <span className="wordmark-hello">Hello</span>
      <span className="wordmark-mec">MecSher</span>
    </span>
  );
}

/* ---------------- tags ---------------- */

const P_CLASS: Record<Priority, string> = { P1: s.p1, P2: s.p2, P3: s.p3, P4: s.p4 };

export function PriorityTag({ priority, short = false }: { priority: Priority; short?: boolean }) {
  return <span className={`${s.tag} ${P_CLASS[priority]}`}>{short ? priority : PRIORITY_LABEL[priority]}</span>;
}

const ACTION_STATUSES: CaseStatus[] = ["WAITING_CLIENT", "AWAITING_CONFIRMATION", "ONSITE_APPROVAL", "COORDINATOR_QUEUE"];

export function StatusTag({ status, text }: { status: CaseStatus; text?: string }) {
  const cls = status === "CLOSED" ? s.statusDone : status === "CANCELLED" ? s.status : ACTION_STATUSES.includes(status) ? s.statusAction : s.status;
  return <span className={`${s.tag} ${cls}`}>{text ?? STATUS_LABEL[status]}</span>;
}

export function WarrantyTag({ covered, label }: { covered: boolean; label: string }) {
  return <span className={`${s.tag} ${covered ? s.warranty : s.warrantyOff}`}>{label}</span>;
}

/* ---------------- clock ---------------- */

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/** Hitung mundur SLA. Warna bukan satu-satunya penanda: teks berubah jadi "terlewat" atau "dijeda". */
export function SlaCountdown({
  sla,
  startedAt,
  showTarget = true,
}: {
  sla: { target: SlaTarget; dueAt: string; breachedAt?: string | null; pausedAt?: string | null; metAt?: string | null } | null;
  startedAt?: string;
  showTarget?: boolean;
}) {
  const now = useNow();
  if (!sla) return null;
  if (sla.metAt) {
    return (
      <span className={s.sla}>
        {showTarget && <span>{SLA_TARGET_LABEL[sla.target]}:</span>}
        <b>tercapai</b>
      </span>
    );
  }
  const due = new Date(sla.dueAt).getTime();
  const left = due - (sla.pausedAt ? new Date(sla.pausedAt).getTime() : now);
  const total = startedAt ? due - new Date(startedAt).getTime() : 0;
  const level = sla.pausedAt ? "paused" : left < 0 || sla.breachedAt ? "breach" : total > 0 && left / total < 0.2 ? "warn" : "ok";
  return (
    <span className={s.sla} data-level={level}>
      {showTarget && <span>{SLA_TARGET_LABEL[sla.target]}:</span>}
      <b>{level === "paused" ? `dijeda (${countdown(left)})` : level === "breach" ? `terlewat ${countdown(-left)}` : countdown(left)}</b>
    </span>
  );
}

/* ---------------- states ---------------- */

export function Loading({ label = "Memuat data" }: { label?: string }) {
  return (
    <div className={s.loading} role="status">
      <span className={s.spinner} aria-hidden />
      {label}...
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className={s.state}>
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const text = error instanceof Error ? error.message : "Terjadi kesalahan.";
  return (
    <div className={`${s.state} ${s.stateError}`} role="alert">
      <strong>Data gagal dimuat</strong>
      <p>{text}</p>
      {onRetry && (
        <button type="button" className={s.secondary} onClick={onRetry}>
          Coba lagi
        </button>
      )}
    </div>
  );
}

const NOTICE_CLASS = { info: "", error: s.noticeError, hazard: s.noticeHazard, ok: s.noticeOk } as const;

/** info: neutral hint. error: a request or input failed. hazard: a safety instruction for the unit. ok: done. */
export function Notice({ tone = "info", children }: { tone?: keyof typeof NOTICE_CLASS; children: ReactNode }) {
  return (
    <div className={`${s.notice} ${NOTICE_CLASS[tone]}`} role={tone === "error" || tone === "hazard" ? "alert" : undefined}>
      <div>{children}</div>
    </div>
  );
}

/* ---------------- dialog ---------------- */

/** Modal di atas <dialog>: Escape menutup, fokus terkunci selama terbuka, dan kembali ke tombol pemicu. */
export function Dialog({ open, onClose, title, children, wide = false }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);
  // Many dialogs unmount when closed, which skips the native focus return; hand focus back to the opener.
  useEffect(
    () => () => {
      if (opener.current?.isConnected) opener.current.focus();
    },
    [],
  );
  return (
    <dialog
      ref={ref}
      className={s.dialog}
      data-wide={wide}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {open && (
        <div className={s.dialogInner}>
          <div className={s.dialogHead}>
            <h2 id={titleId}>{title}</h2>
            <button type="button" className={s.iconBtn} onClick={onClose} aria-label="Tutup">
              <Glyph name="close" size={18} />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

/* ---------------- fields ---------------- */

export function Field({ label, hint, error, children, htmlFor }: { label: string; hint?: string; error?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className={s.field}>
      <label className={s.label} htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {hint && !error && <span className={s.hint}>{hint}</span>}
      {error && (
        <span className={s.error} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className={s.tabs} role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          id={`tab-${t.id}`}
          aria-selected={value === t.id}
          aria-controls={`panel-${t.id}`}
          tabIndex={value === t.id ? 0 : -1}
          className={s.tab}
          onClick={() => onChange(t.id)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
            const i = tabs.findIndex((x) => x.id === value);
            const next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
            onChange(next.id);
            document.getElementById(`tab-${next.id}`)?.focus();
          }}
        >
          {t.label}
          {t.count ? <span className={s.count}>{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function PageHead({ title, sub, children, back }: { title: string; sub?: ReactNode; children?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div>
      {back && (
        <Link href={back.href} className={s.back}>
          <Glyph name="arrowLeft" size={16} />
          {back.label}
        </Link>
      )}
      <div className={s.pageHead}>
        <div>
          <h1>{title}</h1>
          {sub && <p>{sub}</p>}
        </div>
        {children && <div className={s.actionsStart}>{children}</div>}
      </div>
    </div>
  );
}
