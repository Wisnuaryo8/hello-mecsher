"use client";

import { useQuery } from "@tanstack/react-query";
import { SYSTEM_LABEL, MODEL_FAMILY_LABEL, type ModelFamily, type SystemArea } from "@mecsher/domain";
import { Empty, ErrorBox, Loading, PageHead, ui } from "@/components/ui";
import { dateOnly } from "@/lib/format";
import { api } from "@/lib/api";

type Mine = {
  level: number;
  levelLabel: string;
  homeSite: string;
  employeeNo: string;
  competencies: { id: string; modelFamily: ModelFamily; system: SystemArea; level: number; certificateNo: string; validUntil: string; active: boolean; daysLeft: number }[];
};

export default function Kompetensi() {
  const q = useQuery({ queryKey: ["my-competencies"], queryFn: () => api.get<Mine>("/me/competencies") });
  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  const m = q.data;
  return (
    <>
      <PageHead title="Kompetensi saya" sub={`${m.levelLabel} (L${m.level}) · ${m.homeSite} · No. karyawan ${m.employeeNo}`} />
      <p className={ui.small} style={{ marginBottom: 14, maxWidth: 720 }}>
        Anda hanya ditawari kasus untuk model family dan sistem yang sertifikatnya aktif. Sertifikat kedaluwarsa otomatis nonaktif. Perubahan diajukan lewat Technical Lead.
      </p>
      {m.competencies.length === 0 ? (
        <Empty title="Belum ada kompetensi tercatat">Hubungi Technical Lead atau Super Admin untuk mendaftarkan sertifikat.</Empty>
      ) : (
        <div className={`${ui.card} ${ui.tableWrap}`}>
          <table className={ui.table}>
            <caption className="sr-only">Daftar kompetensi</caption>
            <thead>
              <tr>
                <th scope="col">Model family</th>
                <th scope="col">Sistem</th>
                <th scope="col">Level</th>
                <th scope="col">No. sertifikat</th>
                <th scope="col">Berlaku s.d.</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {m.competencies.map((c) => (
                <tr key={c.id}>
                  <td>{MODEL_FAMILY_LABEL[c.modelFamily]}</td>
                  <td>{SYSTEM_LABEL[c.system]}</td>
                  <td>L{c.level}</td>
                  <td className={ui.mono}>{c.certificateNo}</td>
                  <td>{dateOnly(c.validUntil)}</td>
                  <td>
                    <span className={`${ui.tag} ${c.active ? (c.daysLeft < 60 ? ui.statusAction : ui.statusDone) : ui.status}`}>
                      {c.active ? (c.daysLeft < 60 ? `Aktif, ${c.daysLeft} hari lagi` : "Aktif") : "Kedaluwarsa"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
