"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ROLE_LABEL, type Role } from "@mecsher/domain";
import { Dialog, Glyph, Icon, Loading, ui, Wordmark } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { relative, initials } from "@/lib/format";
import { canUseArea, homeFor, useMe, type Area } from "@/lib/session";
import { connectSocket, disconnectSocket, useSocketEvent } from "@/lib/socket";
import type { Me, Notification, Offer } from "@/lib/types";
import s from "./shell.module.css";

type NavLink = { label: string; href: string; glyph: string; exact?: boolean; countKey?: "approvals" | "offers" };
type NavGroup = { label?: string; items: NavLink[] };

function navFor(role: Role): NavGroup[] {
  const klien: NavLink[] = [
    { label: "Beranda", href: "/klien", glyph: "inbox", exact: true },
    { label: "Lapor Kerusakan", href: "/klien/lapor", glyph: "plus" },
    { label: "Kasus", href: "/klien/kasus", glyph: "cases" },
    { label: "Unit Saya", href: "/klien/unit", glyph: "unit" },
  ];
  const mekanik: NavLink[] = [
    { label: "Beranda", href: "/mekanik", glyph: "inbox", exact: true, countKey: "offers" },
    { label: "Kasus Saya", href: "/mekanik/kasus", glyph: "cases" },
    { label: "Mode Lapangan", href: "/mekanik/lapangan", glyph: "dispatch" },
    { label: "Knowledge Base", href: "/mekanik/kb", glyph: "book" },
    { label: "Kompetensi Saya", href: "/mekanik/kompetensi", glyph: "shield" },
  ];
  const ops: NavLink[] = [
    { label: "Papan Kasus Live", href: "/admin", glyph: "cases", exact: true },
    { label: "Ketersediaan & Roster", href: "/admin/spesialis", glyph: "calendar" },
    { label: "Dispatch", href: "/admin/dispatch", glyph: "dispatch" },
    { label: "Approval Inbox", href: "/admin/approval", glyph: "check", countKey: "approvals" },
  ];
  const data: NavLink[] = [
    { label: "Service Site & Klien", href: "/admin/master", glyph: "list" },
    { label: "Unit & Garansi Plus", href: "/admin/unit", glyph: "unit" },
    { label: "Mekanik & Kompetensi", href: "/admin/mekanik", glyph: "users" },
    { label: "Knowledge Base", href: "/admin/kb", glyph: "book" },
    { label: "Wajib On-site & Keselamatan", href: "/admin/keselamatan", glyph: "shield" },
  ];
  const report: NavLink[] = [
    { label: "Laporan", href: "/admin/laporan", glyph: "chart" },
    { label: "Audit Log", href: "/admin/audit", glyph: "list" },
  ];
  switch (role) {
    case "CLIENT_MECHANIC":
      return [{ items: klien }];
    case "CLIENT_PIC":
      return [
        { items: klien },
        {
          label: "PIC",
          items: [
            { label: "Dashboard Armada", href: "/klien/dashboard", glyph: "chart" },
            { label: "Akun Mekanik", href: "/klien/pengguna", glyph: "users" },
          ],
        },
      ];
    case "SPECIALIST":
      return [{ items: mekanik }];
    case "TECH_LEAD":
      return [
        { label: "Portal Mekanik", items: mekanik },
        {
          label: "Dashboard Admin",
          items: [
            { label: "Papan Kasus Live", href: "/admin", glyph: "cases", exact: true },
            { label: "Approval KB", href: "/admin/approval", glyph: "check", countKey: "approvals" },
            { label: "Review Knowledge Base", href: "/admin/kb", glyph: "book" },
            { label: "Mekanik & Kompetensi", href: "/admin/mekanik", glyph: "users" },
            { label: "Wajib On-site & Keselamatan", href: "/admin/keselamatan", glyph: "shield" },
            { label: "Ketersediaan & Roster", href: "/admin/spesialis", glyph: "calendar" },
            { label: "Laporan Teknis", href: "/admin/laporan", glyph: "chart" },
          ],
        },
      ];
    case "COORDINATOR":
      return [
        { label: "Operasional", items: ops },
        { label: "Data", items: data },
        { label: "Laporan", items: report },
      ];
    case "SITE_MANAGER":
      return [
        { label: "Operasional", items: ops },
        { label: "Data", items: data },
        { label: "Laporan & Pengaturan", items: [...report, { label: "Pengaturan Site", href: "/admin/pengaturan", glyph: "settings" }] },
      ];
    case "SUPER_ADMIN":
      return [
        { label: "Operasional", items: ops },
        { label: "Data", items: data },
        {
          label: "Sistem",
          items: [
            ...report,
            { label: "Pengaturan", href: "/admin/pengaturan", glyph: "settings" },
            { label: "Pengguna & Role", href: "/admin/pengguna", glyph: "users" },
            { label: "Mode Demo", href: "/admin/demo", glyph: "play" },
          ],
        },
      ];
  }
}

export function AppShell({ area, children }: { area: Area; children: ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);

  const user = me.data;
  const allowed = !!user && canUseArea(user.role, area);

  useEffect(() => {
    if (me.isLoading) return;
    if (me.data === null) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    else if (me.data && !canUseArea(me.data.role, area)) router.replace(homeFor(me.data.role));
  }, [me.isLoading, me.data, area, router, pathname]);

  useEffect(() => {
    if (!allowed) return;
    connectSocket();
  }, [allowed]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  if (me.isError) {
    return (
      <div className={s.boot}>
        <div className={ui.stack} style={{ maxWidth: 420, padding: 20 }}>
          <strong>Server tidak bisa dihubungi.</strong>
          <p className={ui.small}>{errorText(me.error)}</p>
          <button type="button" className={ui.primary} onClick={() => void me.refetch()}>
            Coba lagi
          </button>
        </div>
      </div>
    );
  }
  if (!allowed || !user) {
    return (
      <div className={s.boot}>
        <Loading label="Memeriksa sesi" />
      </div>
    );
  }

  const groups = navFor(user.role);
  const isCurrent = (l: NavLink) => (l.exact ? pathname === l.href : pathname === l.href || pathname.startsWith(`${l.href}/`));

  return (
    <div className={s.shell} data-menu={menuOpen ? "open" : "closed"}>
      <a href="#main" className={s.skip}>
        Lewati ke konten
      </a>
      <header className={s.header}>
        <Link href={homeFor(user.role)} className={s.brand} aria-label="Hello MecSher, beranda">
          <span aria-hidden className={s.brandShape} />
          <Image src="/images/ut-logo-header.webp" alt="United Tractors, member of Astra" width={192} height={39} priority className={s.brandLogo} />
        </Link>
        <div className={s.headerEnd}>
          {user.demoMode && <span className={s.demoTag}>Prototype</span>}
          <Notifications />
          <ProfileMenu user={user} />
          <button
            ref={menuButton}
            type="button"
            className={`${s.iconButton} ${s.menuButton}`}
            aria-label={menuOpen ? "Tutup menu" : "Buka menu"}
            aria-expanded={menuOpen}
            aria-controls="sidebar"
            onClick={() => setMenuOpen((v) => !v)}
          >
            <Glyph name={menuOpen ? "close" : "menu"} size={22} />
          </button>
        </div>
      </header>

      {(user.role === "SPECIALIST" || user.role === "TECH_LEAD") && <OfferAlarm />}

      <aside id="sidebar" className={s.sidebar} aria-label="Navigasi">
        <Link href={homeFor(user.role)} className={s.logo} onClick={() => setMenuOpen(false)}>
          <Wordmark size="md" />
        </Link>
        <div className={s.siteLine}>
          <strong>{ROLE_LABEL[user.role]}</strong>
          {user.client?.name ?? user.serviceSite?.name ?? user.organization ?? ""}
        </div>
        <nav aria-label="Menu utama">
          {groups.map((g, i) => (
            <div key={g.label ?? i} className={s.group}>
              {g.label && <p className={s.groupLabel}>{g.label}</p>}
              <ul className={s.nav}>
                {g.items.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className={s.navItem} aria-current={isCurrent(l) ? "page" : undefined} onClick={() => setMenuOpen(false)}>
                      <Glyph name={l.glyph} size={20} />
                      {l.label}
                      {l.countKey && <NavCount kind={l.countKey} />}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className={s.logout}>
          <LogoutButton />
        </div>
      </aside>
      <button type="button" className={s.scrim} aria-label="Tutup menu" tabIndex={-1} onClick={() => setMenuOpen(false)} />

      <main id="main" className={s.main}>
        {children}
      </main>
      {user.needsTerms && <TermsDialog />}
    </div>
  );
}

function NavCount({ kind }: { kind: "approvals" | "offers" }) {
  const approvals = useQuery({ queryKey: ["approvals"], queryFn: () => api.get<{ pending: number }>("/approvals"), refetchInterval: 30_000, enabled: kind === "approvals" });
  const offers = useQuery({ queryKey: ["offers"], queryFn: () => api.get<Offer[]>("/specialist/offers"), refetchInterval: 30_000, enabled: kind === "offers" });
  const n = kind === "approvals" ? approvals.data?.pending : offers.data?.length;
  if (!n) return null;
  return (
    <span className={s.navCount} aria-label={`${n} menunggu`}>
      {n}
    </span>
  );
}

function LogoutButton() {
  const router = useRouter();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={s.navItem}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await api.post("/auth/logout").catch(() => undefined);
        disconnectSocket();
        qc.clear();
        router.replace("/login");
      }}
    >
      <Glyph name="logout" size={20} />
      Keluar
    </button>
  );
}

/* ---------------- notifikasi ---------------- */

function useDismiss(open: boolean, close: () => void, box: React.RefObject<HTMLElement | null>, trigger: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      close();
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close, box, trigger]);
}

function Notifications() {
  const qc = useQueryClient();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, box, trigger);
  const q = useQuery({ queryKey: ["notifications"], queryFn: () => api.get<{ items: Notification[]; unread: number }>("/notifications"), refetchInterval: 60_000 });
  const readAll = useMutation({ mutationFn: () => api.post("/notifications/read-all"), onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }) });
  const unread = q.data?.unread ?? 0;

  return (
    <div className={s.notify} ref={box}>
      <button
        ref={trigger}
        type="button"
        className={s.iconButton}
        aria-label={unread ? `Notifikasi, ${unread} belum dibaca` : "Notifikasi"}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="bell" size={28} />
        {unread > 0 && <span className={s.badge}>{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && (
        <div className={`${s.pop} ${s.notifyPanel}`} role="dialog" aria-label="Notifikasi">
          <div className={s.notifyHead}>
            <h2>Notifikasi</h2>
            <button type="button" className={ui.ghost} disabled={!unread || readAll.isPending} onClick={() => readAll.mutate()}>
              Tandai semua dibaca
            </button>
          </div>
          <div className={s.notifyList}>
            {q.isLoading && <Loading />}
            {q.isError && <p className={ui.small}>Notifikasi gagal dimuat.</p>}
            {q.data && q.data.items.length === 0 && (
              <div className={ui.state}>
                <strong>Belum ada notifikasi</strong>
                <p>Kabar kasus, penawaran, dan approval akan muncul di sini.</p>
              </div>
            )}
            <ul>
              {q.data?.items.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    className={s.notifyItem}
                    data-unread={!n.readAt}
                    onClick={async () => {
                      setOpen(false);
                      if (!n.readAt) await api.post(`/notifications/${n.id}/read`).catch(() => undefined);
                      void qc.invalidateQueries({ queryKey: ["notifications"] });
                      if (n.link) router.push(n.link);
                    }}
                  >
                    <strong>{n.title}</strong>
                    <span>{n.body}</span>
                    <time dateTime={n.createdAt}>{relative(n.createdAt)}</time>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- profil + pindah akun demo ---------------- */

type DemoAccounts = { password: string; accounts: { email: string; name: string; label: string }[] };

function ProfileMenu({ user }: { user: Me }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, box, trigger);
  const canSwitch = user.demoMode && (user.role === "SUPER_ADMIN" || !!user.demoBy);
  const accounts = useQuery({ queryKey: ["demo-accounts"], queryFn: () => api.get<DemoAccounts>("/auth/demo-accounts"), enabled: open && canSwitch });
  const [error, setError] = useState("");

  async function switchTo(email: string) {
    setError("");
    try {
      const r = await api.post<{ role: Role }>("/admin/demo/switch-account", { email });
      disconnectSocket();
      window.location.assign(homeFor(r.role));
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <div className={s.profile} ref={box}>
      <button ref={trigger} type="button" className={s.profileButton} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((v) => !v)}>
        <span className={s.avatar} aria-hidden>
          {initials(user.name)}
        </span>
        <span className={s.profileText}>
          <span className={s.profileName}>{user.name}</span>
          <span className={s.profileRole}>{ROLE_LABEL[user.role]}</span>
        </span>
        <span className={s.chev}>
          <Icon name="chevron-small" size={15} />
        </span>
      </button>
      {open && (
        <div className={`${s.pop} ${s.profileMenu}`} role="menu" aria-label="Menu profil">
          <p className={s.menuLabel}>{user.email}</p>
          {user.role === "TECH_LEAD" && (
            <>
              <Link href="/mekanik" role="menuitem" className={s.menuItem} onClick={close}>
                Portal Mekanik
              </Link>
              <Link href="/admin" role="menuitem" className={s.menuItem} onClick={close}>
                Dashboard Admin
              </Link>
            </>
          )}
          {canSwitch && (
            <>
              <p className={s.menuLabel}>Pindah akun demo</p>
              {accounts.isLoading && <Loading />}
              {accounts.data?.accounts.map((a) => (
                <button key={a.email} type="button" role="menuitem" className={s.menuItem} aria-current={a.email === user.email} onClick={() => void switchTo(a.email)}>
                  <span>
                    {a.name}
                    <small>{a.label}</small>
                  </span>
                </button>
              ))}
              {error && <p className={ui.error}>{error}</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- alarm penawaran P1 (FR-M-03) ---------------- */

let audioCtx: AudioContext | null = null;
function unlockAudio() {
  if (typeof window === "undefined") return;
  audioCtx ??= new AudioContext();
  if (audioCtx.state === "suspended") void audioCtx.resume();
}

function beep() {
  if (!audioCtx || audioCtx.state !== "running") return;
  const t = audioCtx.currentTime;
  for (const [i, f] of [880, 660, 880].entries()) {
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t + i * 0.22);
    g.gain.exponentialRampToValueAtTime(0.25, t + i * 0.22 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.22 + 0.2);
    o.connect(g).connect(audioCtx.destination);
    o.start(t + i * 0.22);
    o.stop(t + i * 0.22 + 0.21);
  }
}

/**
 * Penawaran P1 tidak boleh terlewat: bunyi berulang tiap 15 detik sampai penawaran diterima,
 * ditolak, atau ditarik. Browser baru mengizinkan suara setelah ada interaksi pertama di halaman.
 */
function OfferAlarm() {
  const pathname = usePathname();
  const offers = useQuery({ queryKey: ["offers"], queryFn: () => api.get<Offer[]>("/specialist/offers"), refetchInterval: 15_000 });
  const settings = useQuery({ queryKey: ["repeat-seconds"], queryFn: async () => 15, staleTime: Infinity });
  const urgent = (offers.data ?? []).filter((o) => o.priority === "P1" || o.priority === "P2");
  const p1 = urgent.filter((o) => o.priority === "P1");

  useEffect(() => {
    const onFirst = () => unlockAudio();
    document.addEventListener("pointerdown", onFirst, { once: true });
    document.addEventListener("keydown", onFirst, { once: true });
    return () => {
      document.removeEventListener("pointerdown", onFirst);
      document.removeEventListener("keydown", onFirst);
    };
  }, []);

  useSocketEvent<{ priority: string }>("case.offered", (o) => {
    if (o.priority === "P1" || o.priority === "P2") beep();
  });

  useEffect(() => {
    if (!p1.length) return;
    beep();
    const t = setInterval(beep, (settings.data ?? 15) * 1000);
    return () => clearInterval(t);
  }, [p1.length, settings.data]);

  if (!urgent.length || pathname === "/mekanik") return null;
  return (
    <div className={s.alarm} role="alert">
      <span>
        {urgent.length} penawaran kasus menunggu, termasuk {p1.length ? `${p1.length} P1` : "P2"}.
      </span>
      <Link href="/mekanik">Buka penawaran</Link>
    </div>
  );
}

/* ---------------- ketentuan arahan remote (SF-05) ---------------- */

function TermsDialog() {
  const qc = useQueryClient();
  const accept = useMutation({ mutationFn: () => api.post("/auth/accept-terms"), onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }) });
  return (
    <Dialog open onClose={() => undefined} title="Ketentuan arahan remote">
      <div className={s.terms}>
        <p>Sebelum memakai Hello MecSher, mohon baca dan setujui ketentuan berikut.</p>
        <ul>
          <li>Arahan spesialis lewat chat dan video bersifat advisory. Pelaksanaan tetap di bawah izin kerja dan supervisi K3 site Anda.</li>
          <li>Langkah kerja fisik hanya dijalankan setelah checklist keselamatan selesai.</li>
          <li>Anda dan spesialis sama-sama berhak menghentikan pekerjaan (stop work) kapan saja.</li>
          <li>Bila ada cedera, api, atau bahaya langsung, jalankan prosedur darurat site dan hubungi ERT.</li>
        </ul>
        <p style={{ marginTop: 10 }}>
          <small>Teks final ditetapkan Legal sebelum pilot.</small>
        </p>
      </div>
      {accept.isError && <p className={ui.error}>{errorText(accept.error)}</p>}
      <div className={ui.actions}>
        <button type="button" className={ui.primary} disabled={accept.isPending} onClick={() => accept.mutate()}>
          Saya setuju
        </button>
      </div>
    </Dialog>
  );
}
