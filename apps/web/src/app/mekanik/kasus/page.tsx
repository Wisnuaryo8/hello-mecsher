"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { CaseRows } from "@/components/common/CaseRows";
import p from "@/components/common/page.module.css";
import { Field, PageHead, Tabs, ui } from "@/components/ui";
import { api } from "@/lib/api";
import type { CaseSummary } from "@/lib/types";

type Tab = "open" | "done";

export default function MekanikCases() {
  const [tab, setTab] = useState<Tab>("open");
  const [search, setSearch] = useState("");
  const q = useQuery({ queryKey: ["cases", "mine-all"], queryFn: () => api.get<CaseSummary[]>("/cases"), refetchInterval: 30_000 });
  const term = search.trim().toLowerCase();
  const closed = (c: CaseSummary) => ["CLOSED", "CANCELLED"].includes(c.status);
  const rows = (q.data ?? []).filter((c) => (tab === "open" ? !closed(c) : closed(c))).filter((c) => !term || `${c.caseNo} ${c.unit.unitCode} ${c.client.name} ${c.symptomText}`.toLowerCase().includes(term));
  return (
    <>
      <PageHead title="Kasus saya" sub="Kasus yang Anda tangani atau ikuti sebagai second opinion." />
      <div className={p.toolbar}>
        <div className={p.search}>
          <Field label="Cari" htmlFor="m-search">
            <input id="m-search" className={ui.input} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nomor kasus, unit, klien, atau gejala" />
          </Field>
        </div>
      </div>
      <Tabs
        label="Filter kasus"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "open", label: "Aktif", count: (q.data ?? []).filter((c) => !closed(c)).length },
          { id: "done", label: "Selesai" },
        ]}
      />
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} style={{ marginTop: 16 }}>
        <CaseRows
          cases={rows}
          loading={q.isLoading}
          error={q.error}
          onRetry={() => void q.refetch()}
          hrefFor={(c) => `/mekanik/kasus/${c.id}`}
          empty={{ title: term ? "Tidak ada kasus yang cocok" : tab === "open" ? "Tidak ada kasus aktif" : "Belum ada kasus selesai" }}
        />
      </div>
    </>
  );
}
