"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { CaseRows } from "@/components/common/CaseRows";
import p from "@/components/common/page.module.css";
import { Field, PageHead, Tabs, ui } from "@/components/ui";
import { api } from "@/lib/api";
import type { CaseSummary } from "@/lib/types";

type Tab = "open" | "done" | "all";

export default function KlienCases() {
  const [tab, setTab] = useState<Tab>("open");
  const [search, setSearch] = useState("");
  const q = useQuery({ queryKey: ["cases", "client-all"], queryFn: () => api.get<CaseSummary[]>("/cases"), refetchInterval: 30_000 });
  const term = search.trim().toLowerCase();
  const list = (q.data ?? [])
    .filter((c) => (tab === "open" ? !["CLOSED", "CANCELLED"].includes(c.status) : tab === "done" ? ["CLOSED", "CANCELLED"].includes(c.status) : true))
    .filter((c) => !term || `${c.caseNo} ${c.unit.unitCode} ${c.unit.model} ${c.symptomText}`.toLowerCase().includes(term));
  const count = (t: Tab) => (q.data ?? []).filter((c) => (t === "open" ? !["CLOSED", "CANCELLED"].includes(c.status) : t === "done" ? ["CLOSED", "CANCELLED"].includes(c.status) : true)).length;

  return (
    <>
      <PageHead title="Kasus" sub="Semua laporan kerusakan di site Anda." />
      <div className={p.toolbar}>
        <div className={p.search}>
          <Field label="Cari" htmlFor="case-search">
            <input id="case-search" className={ui.input} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nomor kasus, kode unit, atau gejala" />
          </Field>
        </div>
      </div>
      <Tabs
        label="Filter kasus"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "open", label: "Aktif", count: count("open") },
          { id: "done", label: "Selesai" },
          { id: "all", label: "Semua" },
        ]}
      />
      <div id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} style={{ marginTop: 16 }}>
        <CaseRows
          cases={list}
          clientView
          loading={q.isLoading}
          error={q.error}
          onRetry={() => void q.refetch()}
          hrefFor={(c) => `/klien/kasus/${c.id}`}
          empty={{ title: term ? "Tidak ada kasus yang cocok" : tab === "done" ? "Belum ada kasus selesai" : "Tidak ada kasus aktif" }}
        />
      </div>
    </>
  );
}
