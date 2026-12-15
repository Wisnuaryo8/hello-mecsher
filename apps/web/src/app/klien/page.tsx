"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { CaseRows } from "@/components/common/CaseRows";
import p from "@/components/common/page.module.css";
import { Glyph, Loading, ui } from "@/components/ui";
import { api } from "@/lib/api";
import { useMe } from "@/lib/session";
import type { CaseSummary } from "@/lib/types";

export default function KlienHome() {
  const me = useMe().data;
  const cases = useQuery({ queryKey: ["cases", "open"], queryFn: () => api.get<CaseSummary[]>("/cases?open=true"), refetchInterval: 30_000 });
  if (!me) return <Loading />;
  const waiting = (cases.data ?? []).filter((c) => ["WAITING_CLIENT", "AWAITING_CONFIRMATION", "ONSITE_APPROVAL"].includes(c.status));

  return (
    <>
      <h1 className="sr-only">Beranda Portal Klien</h1>
      <div className={p.hero}>
        <section className={p.report} aria-labelledby="report-title">
          <div>
            <h2 id="report-title">Unit bermasalah?</h2>
            <p>Scan stiker QR di unit atau pilih dari daftar unit. Detail lain bisa menyusul di chat dengan spesialis.</p>
          </div>
          <div className={p.reportActions}>
            <Link href="/klien/lapor" className={p.reportBig}>
              <Glyph name="plus" size={22} />
              Lapor kerusakan
            </Link>
            <Link href="/klien/lapor?scan=1" className={p.reportAlt}>
              <Glyph name="qr" size={22} />
              Scan QR unit
            </Link>
          </div>
        </section>
        <section className={p.ert} aria-labelledby="ert-title">
          <h2 id="ert-title">
            <Glyph name="shield" size={20} />
            Info darurat site
          </h2>
          <p>Bila ada cedera, api, atau bahaya langsung: hentikan unit, amankan area, dan jalankan prosedur darurat site. Aplikasi ini tidak menggantikan ERT.</p>
          {me.sites.map((s) => (
            <p key={s.id}>
              <strong>{s.name}</strong>
              <br />
              {s.ertContact}
            </p>
          ))}
        </section>
      </div>

      {waiting.length > 0 && (
        <>
          <div className={p.sectionHead}>
            <h2>Menunggu tindakan Anda</h2>
          </div>
          <CaseRows cases={waiting} clientView hrefFor={(c) => `/klien/kasus/${c.id}`} empty={{ title: "" }} />
          <div style={{ height: 22 }} />
        </>
      )}

      <div className={p.sectionHead}>
        <h2>Kasus aktif</h2>
        <Link href="/klien/kasus" className={ui.ghost}>
          Semua kasus
        </Link>
      </div>
      <CaseRows
        cases={cases.data?.filter((c) => !waiting.includes(c))}
        clientView
        loading={cases.isLoading}
        error={cases.error}
        onRetry={() => void cases.refetch()}
        hrefFor={(c) => `/klien/kasus/${c.id}`}
        empty={{ title: waiting.length ? "Tidak ada kasus lain" : "Tidak ada kasus aktif", text: "Laporan kerusakan yang sedang ditangani akan tampil di sini dengan status dan hitung mundur SLA." }}
      />
    </>
  );
}
