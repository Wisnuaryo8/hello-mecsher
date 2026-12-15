"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import {
  CAMERA_POLICY_LABEL,
  CRITICALITY_LABEL,
  DISPATCH_STATUS_LABEL,
  MODEL_FAMILY_LABEL,
  RESOLUTION_LABEL,
  STATUS_LABEL,
  SYSTEM_LABEL,
  TRAVEL_ZONE_LABEL,
  UNIT_STATUS_LABEL,
} from "@mecsher/domain";
import { Empty, ErrorBox, Glyph, Loading, Notice, PriorityTag, SlaCountdown, StatusTag, ui, WarrantyTag } from "@/components/ui";
import { api, ApiError, errorText, fileUrl } from "@/lib/api";
import { dateTime, duration, initials, number } from "@/lib/format";
import type { Area } from "@/lib/session";
import { useCaseRoom, useSocketEvent } from "@/lib/socket";
import type { CaseDetail, Me, Timer } from "@/lib/types";
import {
  AccessDialog,
  CandidateDialog,
  KbDraftDialog,
  PriorityDialog,
  ProposeOnsiteDialog,
  ReasonDialog,
  ResolveDialog,
  RfuDialog,
  SignReportDialog,
} from "./Actions";
import { Chat } from "./Chat";
import { StepsPanel } from "./Steps";
import { VideoCall } from "./Video";
import s from "./case.module.css";

type DialogId =
  | "decline"
  | "requestClient"
  | "resolve"
  | "onsite"
  | "rfu"
  | "notFixed"
  | "reopen"
  | "cancel"
  | "stop"
  | "resume"
  | "priority"
  | "assign"
  | "invite"
  | "access"
  | "manualAccess"
  | "cancelDispatch"
  | "sign"
  | "kb";

type Act = { label: string; run?: () => void; href?: string; tone?: "primary" | "secondary" | "danger"; busy?: boolean };

const backFor: Record<Area, { href: string; label: string }> = {
  klien: { href: "/klien/kasus", label: "Kasus" },
  mekanik: { href: "/mekanik/kasus", label: "Kasus saya" },
  admin: { href: "/admin", label: "Papan kasus" },
};

export function CaseView({ id, area, me }: { id: string; area: Area; me: Me }) {
  const qc = useQueryClient();
  const router = useRouter();
  const params = useSearchParams();
  const q = useQuery({ queryKey: ["case", id], queryFn: () => api.get<CaseDetail>(`/cases/${id}`), refetchInterval: 30_000 });
  const [dialog, setDialog] = useState<DialogId | null>(null);
  const [mustItem, setMustItem] = useState<string | null>(null);
  const [video, setVideo] = useState<string | null>(params.get("video"));
  const [invite, setInvite] = useState<{ sessionId: string; by: string } | null>(null);
  const [flash, setFlash] = useState("");
  useCaseRoom(id);

  useSocketEvent<{ sessionId: string; caseId: string; by: string }>("session.invite", (p) => {
    if (p.caseId === id && p.by !== me.name && !video) setInvite({ sessionId: p.sessionId, by: p.by });
  });
  useSocketEvent<{ caseId: string }>("guided_step.updated", (p) => {
    if (p.caseId === id) void qc.invalidateQueries({ queryKey: ["case", id] });
  });

  const accept = useMutation({
    mutationFn: () => api.post(`/cases/${id}/actions/accept`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["case", id] });
      void qc.invalidateQueries({ queryKey: ["offers"] });
    },
    onError: (e) => {
      setFlash(errorText(e));
      void qc.invalidateQueries({ queryKey: ["case", id] });
    },
  });
  const resumeRemote = useMutation({
    mutationFn: () => api.post(`/cases/${id}/actions/resume-remote`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["case", id] }),
    onError: (e) => setFlash(errorText(e)),
  });
  const startVideo = useMutation({
    mutationFn: () => api.post<{ id: string }>(`/cases/${id}/remote-sessions`),
    onSuccess: (r) => {
      setInvite(null);
      setVideo(r.id);
    },
    onError: (e) => setFlash(errorText(e)),
  });

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(""), 8000);
    return () => clearTimeout(t);
  }, [flash]);

  if (q.isLoading) return <Loading label="Memuat kasus" />;
  if (q.error instanceof ApiError && q.error.status === 404)
    return (
      <div className={ui.stack}>
        <Empty title="Kasus tidak ditemukan">Kasus ini tidak ada atau berada di luar cakupan akun Anda.</Empty>
        <div>
          <Link href={backFor[area].href} className={ui.secondary}>
            Kembali ke {backFor[area].label.toLowerCase()}
          </Link>
        </div>
      </div>
    );
  if (q.isError || !q.data) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;

  const c = q.data;
  const p = c.permissions;
  const open = (d: DialogId) => () => setDialog(d);
  const close = () => setDialog(null);
  const tz = c.clientSite.timezone;
  const activeTimers = c.timers.filter((t) => !t.metAt);
  const head = activeTimers[0] as Timer | undefined;
  const statusText = c.statusText.replace("{countdown}", "").replace(/,\s*respons dalam\s*$/, "");
  const videoLabel = c.activeSession ? "Gabung video call" : p.video === "audio" ? "Mulai panggilan audio" : "Mulai Meet Mechanic";

  /* ---------- aksi berikutnya ---------- */
  const acts: Act[] = [];
  let nextTitle = "";
  let nextText = "";
  if (p.accept) {
    nextTitle = "Penawaran kasus untuk Anda";
    nextText = "Terima bila Anda bisa menangani sekarang. Menolak wajib disertai alasan.";
    acts.push({ label: accept.isPending ? "Menerima..." : "Terima kasus", run: () => accept.mutate(), busy: accept.isPending });
    acts.push({ label: "Tolak", run: open("decline"), tone: "secondary" });
  }
  if (p.confirmRfu) {
    nextTitle = "Mohon konfirmasi unit siap operasi";
    nextText = c.diagnosis ? `${c.diagnosis.resolutionLabel}: ${c.diagnosis.action ?? ""}` : "Spesialis menyatakan perbaikan selesai.";
    acts.push({ label: "Unit siap operasi", run: open("rfu") });
    acts.push({ label: "Belum beres", run: open("notFixed"), tone: "secondary" });
  }
  if (p.confirmAccess) {
    nextTitle = "Konfirmasi jadwal dan akses site";
    nextText = "Tim spesialis butuh info induksi dan pendamping sebelum berangkat.";
    acts.push({ label: "Konfirmasi akses", run: open("access") });
  }
  if (p.signReport) {
    nextTitle = "Tanda tangan berita acara";
    nextText = "Test run lolos. Tanda tangani berita acara untuk menutup kasus.";
    acts.push({ label: "Tanda tangan berita acara", run: open("sign") });
  }
  if (p.safetyChecklist && !c.safetyChecklist && c.steps.some((x) => x.riskLevel === "PHYSICAL" && x.status === "SENT")) {
    nextTitle = nextTitle || "Checklist keselamatan dibutuhkan";
    nextText = nextText || "Ada langkah kerja fisik. Selesaikan checklist keselamatan dulu.";
    acts.push({ label: "Buka checklist", href: "#langkah" });
  }
  if (p.resolve) {
    nextTitle = nextTitle || "Tangani kasus";
    nextText = nextText || "Chat, video call, dan langkah terpandu. Tutup sisi teknis dengan diagnosis terstruktur.";
    acts.push({ label: "Isi diagnosis", run: open("resolve"), tone: acts.length ? "secondary" : "primary" });
  }
  if (p.proposeOnsite) acts.push({ label: "Rekomendasi on-site", run: open("onsite"), tone: "secondary" });
  if (p.requestClient) acts.push({ label: "Minta tindakan klien", run: open("requestClient"), tone: "secondary" });
  if (p.resumeRemote) acts.push({ label: "Lanjut remote", run: () => resumeRemote.mutate(), tone: acts.length ? "secondary" : "primary" });
  if (p.fieldMode && c.dispatch) acts.push({ label: "Buka mode lapangan", href: `/mekanik/lapangan/${c.dispatch.id}`, tone: acts.length ? "secondary" : "primary" });
  if (p.assign) {
    nextTitle = nextTitle || (c.status === "COORDINATOR_QUEUE" ? "Kasus menunggu penugasan" : "Triase kasus");
    nextText = nextText || (c.status === "COORDINATOR_QUEUE" ? "Semua kandidat menolak atau tidak merespons. Tugaskan spesialis secara manual." : "Ubah prioritas atau tugaskan ulang bila perlu.");
    acts.push({ label: c.specialist ? "Tugaskan ulang" : "Tugaskan spesialis", run: open("assign"), tone: acts.length ? "secondary" : "primary" });
  }
  if (p.scheduleDispatch && c.dispatch) {
    nextTitle = nextTitle || "Rekomendasi on-site menunggu penjadwalan";
    nextText = nextText || "Tetapkan tim, jadwal, dan checklist kesiapan dispatch.";
    acts.unshift({ label: "Jadwalkan dispatch", href: `/admin/dispatch/${c.dispatch.id}` });
  }
  if (p.manualAccess) acts.push({ label: "Catat konfirmasi manual", run: open("manualAccess"), tone: "secondary" });
  if (p.changePriority) acts.push({ label: "Ubah prioritas", run: open("priority"), tone: "secondary" });
  if (p.invite) acts.push({ label: "Undang second opinion", run: open("invite"), tone: "secondary" });
  if (p.createKb) acts.push({ label: "Buat draf KB", run: open("kb"), tone: "secondary" });
  if (p.reopen) {
    nextTitle = nextTitle || "Gejala yang sama muncul lagi?";
    nextText = nextText || "Kasus bisa dibuka kembali dan diutamakan ke spesialis yang sama.";
    acts.push({ label: "Buka kembali kasus", run: open("reopen"), tone: acts.length ? "secondary" : "primary" });
  }
  if (p.viewReport) acts.push({ label: "Laporan layanan", href: `/laporan/${c.id}`, tone: "secondary" });
  if (p.cancelDispatch && c.dispatch) acts.push({ label: "Batalkan kunjungan", run: open("cancelDispatch"), tone: "secondary" });
  if (p.cancel) acts.push({ label: "Batalkan laporan", run: open("cancel"), tone: "secondary" });
  if (!nextTitle && acts.length) {
    nextTitle = "Aksi tersedia";
    nextText = statusText;
  }

  const videoBtn =
    p.video && c.status !== "CLOSED" ? (
      <button type="button" className={ui.primary} style={{ minHeight: 40 }} disabled={startVideo.isPending} onClick={() => (c.activeSession ? setVideo(c.activeSession.id) : startVideo.mutate())}>
        <Glyph name="video" size={18} />
        {videoLabel}
      </button>
    ) : null;

  return (
    <div className={s.wrap}>
      <Link href={backFor[area].href} className={ui.back}>
        <Glyph name="arrowLeft" size={16} />
        {backFor[area].label}
      </Link>

      {/* ---------- kepala kasus ---------- */}
      <section className={s.head} aria-labelledby="case-title">
        <div className={s.headBand}>
          <h1 id="case-title">{c.caseNo}</h1>
          <PriorityTag priority={c.priority} />
          <StatusTag status={c.status} text={area === "klien" ? undefined : STATUS_LABEL[c.status]} />
          <WarrantyTag covered={c.warrantyCovered} label={c.warrantyCovered ? c.warrantyLabel : "Di luar cakupan Garansi Plus"} />
          {c.outsideServiceHours && <span className={`${ui.tag} ${ui.status}`}>Di luar jam layanan</span>}
          {c.reopenCount > 0 && <span className={`${ui.tag} ${ui.status}`}>Dibuka kembali {c.reopenCount}x</span>}
        </div>
        <div className={s.headBody}>
          <div>
            <p className={s.unitLine}>
              {c.unit.unitCode} · Komatsu {c.unit.model}
            </p>
            <p className={s.unitSub}>
              {c.clientSite.name}, {c.client.name} · {UNIT_STATUS_LABEL[c.unitStatus]} · {SYSTEM_LABEL[c.symptomCategory]} · HM {number(c.hourMeter)}
            </p>
            <p className={s.symptom}>{c.symptomText}</p>
            {c.faultCodes.length > 0 && (
              <div className={s.codes} aria-label="Kode error">
                {c.faultCodes.map((f) => (
                  <span key={f} className={s.code}>
                    {f}
                  </span>
                ))}
              </div>
            )}
            {!c.warrantyCovered && <p className={ui.hint} style={{ marginTop: 8 }}>Unit di luar cakupan Garansi Plus. Coordinator menentukan tindak lanjut di luar sistem.</p>}
          </div>
          <div className={s.statusBox}>
            <p className={s.statusText}>
              {statusText}
              {c.status === "AWAITING_SPECIALIST" && head && (
                <>
                  {", respons dalam "}
                  <SlaCountdown sla={head} startedAt={head.startedAt} showTarget={false} />
                </>
              )}
            </p>
            {activeTimers.length > 0 && c.status !== "CLOSED" && c.status !== "CANCELLED" && (
              <div className={s.timers}>
                {activeTimers.map((t) => (
                  <SlaCountdown key={t.id} sla={t} startedAt={t.startedAt} />
                ))}
              </div>
            )}
            <p className={ui.small}>
              Dilaporkan {c.reporter?.name ?? "-"}, {dateTime(c.createdAt, tz)}
              <br />
              Prioritas: {c.priorityReason}
            </p>
          </div>
        </div>
      </section>

      {c.emergency && (
        <div className={s.emergency} role="alert">
          <strong>Ada cedera, api, atau bahaya langsung.</strong> Jalankan prosedur darurat site dan hubungi ERT: {c.clientSite.ertContact}
        </div>
      )}

      {c.stopWorkActive && (
        <div className={s.stopBanner} role="alert">
          <div>
            <strong>Stop work aktif</strong>
            <p>
              {c.stopWorks.find((x) => !x.resolvedAt)?.actor}: {c.stopWorks.find((x) => !x.resolvedAt)?.reason}. Semua pekerjaan fisik di unit dihentikan.
            </p>
          </div>
          {p.resumeWork && (
            <button type="button" className={ui.secondary} onClick={open("resume")}>
              Lanjutkan pekerjaan
            </button>
          )}
        </div>
      )}

      {invite && (
        <Notice>
          <strong>{invite.by} mengajak video call.</strong>{" "}
          <button
            type="button"
            className={ui.textLink}
            onClick={() => {
              setVideo(invite.sessionId);
              setInvite(null);
            }}
          >
            Gabung sekarang
          </button>
        </Notice>
      )}
      {flash && <Notice tone="danger">{flash}</Notice>}

      {acts.length > 0 && (
        <section className={s.next} aria-label="Aksi berikutnya">
          <div>
            <strong>{nextTitle}</strong>
            <p>{nextText}</p>
          </div>
          <div className={s.nextActions}>
            {acts.map((a, i) => {
              const cls = i === 0 && a.tone !== "secondary" ? ui.primary : a.tone === "danger" ? ui.danger : ui.secondary;
              return a.href ? (
                <Link key={a.label} href={a.href} className={cls}>
                  {a.label}
                </Link>
              ) : (
                <button key={a.label} type="button" className={cls} disabled={a.busy} onClick={a.run}>
                  {a.label}
                </button>
              );
            })}
          </div>
        </section>
      )}

      <div className={s.grid}>
        <div className={`${s.col} ${s.sticky}`}>
          <Chat
            caseId={c.id}
            me={me}
            canSend={p.chat}
            readOnly={c.chatReadOnly}
            canInternal={p.internalNotes}
            quickReplies={me.role === "SPECIALIST" || me.role === "TECH_LEAD"}
            headerTools={
              <>
                {videoBtn}
                {(p.stopWork || p.resumeWork) && !c.stopWorkActive && (
                  <button type="button" className={ui.danger} style={{ minHeight: 40 }} onClick={open("stop")}>
                    <Glyph name="hand" size={18} />
                    Stop work
                  </button>
                )}
              </>
            }
          />
          {p.video === null && c.permissions.chat && c.clientSite.cameraPolicy !== "VIDEO" && (
            <p className={ui.hint}>Kebijakan kamera site: {CAMERA_POLICY_LABEL[c.clientSite.cameraPolicy]}.</p>
          )}
        </div>

        <div className={s.col}>
          <StepsPanel
            c={c}
            onMustOnsite={(itemId) => {
              setMustItem(itemId);
              setDialog("onsite");
            }}
          />
          <PeoplePanel c={c} area={area} />
          {c.dispatch && <DispatchPanel c={c} area={area} onAccess={open("access")} />}
          {c.diagnosis && <DiagnosisPanel c={c} />}
          {c.kbSuggestions.length > 0 && (
            <Panel title="Saran knowledge base" sub="Panduan swalayan (L0)">
              <ul className={s.list}>
                {c.kbSuggestions.map((k) => (
                  <li key={k.id}>
                    <Link href={`/kb/${k.id}`} className={s.listItem}>
                      <span>
                        <strong>{k.title}</strong>
                        <br />
                        {MODEL_FAMILY_LABEL[k.modelFamily]} · {SYSTEM_LABEL[k.system]}
                        {k.isPlaceholder && " · konten contoh"}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <UnitPanel c={c} area={area} />
          {(c.evidence.length > 0 || c.sessions.some((x) => x.snapshots.length)) && (
            <Panel title="Foto dan video">
              <div className={s.thumbs}>
                {[...c.evidence, ...c.sessions.flatMap((x) => x.snapshots.map((sn) => ({ id: sn.id, url: sn.url, fileName: "Snapshot", mime: "image/jpeg" })))].map((e) =>
                  e.mime.startsWith("image/") ? (
                    <a key={e.id} href={fileUrl(e.url)} target="_blank" rel="noreferrer" aria-label={`Buka ${e.fileName}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- uploads served by the API */}
                      <img src={fileUrl(e.url)} alt="" width={84} height={84} loading="lazy" />
                    </a>
                  ) : (
                    <a key={e.id} href={fileUrl(e.url)} target="_blank" rel="noreferrer" className={ui.textLink}>
                      {e.fileName}
                    </a>
                  ),
                )}
              </div>
            </Panel>
          )}
          {c.sessions.length > 0 && (
            <Panel title="Riwayat video call">
              <ul className={s.list}>
                {c.sessions.map((x) => (
                  <li key={x.id} className={s.listItem}>
                    <span>
                      <strong>{dateTime(x.startedAt, tz)}</strong>
                      <br />
                      {x.endedAt ? `Durasi ${duration((x.quality?.durationSec ?? 0) / 60)}` : "Sedang berlangsung"} · {x.participants.map((pp) => pp.name).join(", ") || "-"}
                      {x.quality?.avgRttMs != null && ` · RTT rata-rata ${x.quality.avgRttMs} ms`}
                      {x.dataSaverUsed && " · hemat data"}
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <Panel title="Riwayat status">
            <ol className={s.timeline}>
              {[...c.history].reverse().map((h) => (
                <li key={h.id} className={s.tlItem}>
                  <strong>{STATUS_LABEL[h.to]}</strong>
                  <br />
                  {dateTime(h.at, tz)} · {h.actor}
                  {h.reason && (
                    <>
                      <br />
                      <span className={ui.muted}>{h.reason}</span>
                    </>
                  )}
                </li>
              ))}
            </ol>
            {(c.parent || c.followUps.length > 0) && (
              <div className={s.list} style={{ marginTop: 8 }}>
                {c.parent && (
                  <Link href={`/kasus/${c.parent.id}`} className={s.listItem}>
                    Kasus asal: {c.parent.caseNo}
                  </Link>
                )}
                {c.followUps.map((f) => (
                  <Link key={f.id} href={`/kasus/${f.id}`} className={s.listItem}>
                    Tindak lanjut: {f.caseNo} · {STATUS_LABEL[f.status]}
                  </Link>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>

      {/* ---------- dialog ---------- */}
      <ReasonDialog
        open={dialog === "decline"}
        onClose={close}
        caseId={c.id}
        title="Tolak penawaran"
        text="Kasus akan ditawarkan ke kandidat berikutnya."
        path={`/cases/${c.id}/actions/decline`}
        confirm="Tolak kasus"
        placeholder="Contoh: sedang menangani kasus P1 lain"
        onDone={() => router.push("/mekanik")}
      />
      <ReasonDialog
        open={dialog === "requestClient"}
        onClose={close}
        caseId={c.id}
        title="Minta tindakan klien"
        text="Timer SLA dijeda sampai klien merespons di chat."
        label="Info atau tindakan yang diminta"
        path={`/cases/${c.id}/actions/request-client`}
        confirm="Kirim permintaan"
      />
      <ReasonDialog
        open={dialog === "notFixed"}
        onClose={close}
        caseId={c.id}
        title="Unit belum beres"
        text="Kasus kembali ke spesialis untuk ditangani."
        label="Apa yang masih bermasalah"
        path={`/cases/${c.id}/actions/not-fixed`}
        confirm="Kembalikan ke spesialis"
      />
      <ReasonDialog
        open={dialog === "reopen"}
        onClose={close}
        caseId={c.id}
        title="Buka kembali kasus"
        text="Diutamakan ke spesialis yang sama."
        label="Gejala yang muncul lagi"
        path={`/cases/${c.id}/actions/reopen`}
        confirm="Buka kembali"
      />
      <ReasonDialog open={dialog === "cancel"} onClose={close} caseId={c.id} title="Batalkan laporan" text="Gunakan bila laporan duplikat atau masalah sudah teratasi." path={`/cases/${c.id}/actions/cancel`} confirm="Batalkan laporan" tone="danger" />
      <ReasonDialog
        open={dialog === "stop"}
        onClose={close}
        caseId={c.id}
        title="Stop work"
        text="Semua pekerjaan fisik di unit dihentikan sekarang. Tercatat di kasus dan semua peserta diberi tahu."
        label="Alasan stop work"
        path={`/cases/${c.id}/actions/stop-work`}
        confirm="Hentikan pekerjaan"
        tone="danger"
      />
      <ReasonDialog
        open={dialog === "resume"}
        onClose={close}
        caseId={c.id}
        title="Lanjutkan pekerjaan"
        text="Pastikan kondisi sudah aman sebelum pekerjaan dilanjutkan."
        label="Kondisi yang sudah diamankan"
        path={`/cases/${c.id}/actions/resume-work`}
        confirm="Lanjutkan pekerjaan"
      />
      {c.dispatch && (
        <>
          <ReasonDialog
            open={dialog === "manualAccess"}
            onClose={close}
            caseId={c.id}
            title="Catat konfirmasi akses manual"
            text="Dipakai bila PIC tidak merespons dan sudah dihubungi lewat telepon."
            label="Catatan konfirmasi"
            field="notes"
            path={`/dispatches/${c.dispatch.id}/actions/manual-access`}
            confirm="Simpan konfirmasi"
          />
          <ReasonDialog
            open={dialog === "cancelDispatch"}
            onClose={close}
            caseId={c.id}
            title="Batalkan kunjungan"
            text="Kasus kembali ke penanganan remote."
            path={`/dispatches/${c.dispatch.id}/actions/cancel`}
            confirm="Batalkan kunjungan"
            tone="danger"
          />
        </>
      )}
      {dialog === "resolve" && <ResolveDialog open onClose={close} c={c} />}
      {dialog === "onsite" && (
        <ProposeOnsiteDialog
          open
          onClose={() => {
            close();
            setMustItem(null);
          }}
          c={c}
          mustOnsiteItemId={mustItem}
        />
      )}
      {dialog === "rfu" && <RfuDialog open onClose={close} c={c} />}
      {dialog === "priority" && <PriorityDialog open onClose={close} c={c} />}
      {dialog === "assign" && <CandidateDialog open onClose={close} c={c} mode="assign" />}
      {dialog === "invite" && <CandidateDialog open onClose={close} c={c} mode="invite" />}
      {dialog === "access" && <AccessDialog open onClose={close} c={c} />}
      {dialog === "sign" && <SignReportDialog open onClose={close} c={c} me={me} />}
      {dialog === "kb" && <KbDraftDialog open onClose={close} c={c} onCreated={(kid) => router.push(`/mekanik/kb/${kid}`)} />}

      {video && (
        <VideoCall
          c={c}
          me={me}
          sessionId={video}
          onClose={() => {
            setVideo(null);
            void qc.invalidateQueries({ queryKey: ["case", id] });
            if (params.get("video")) router.replace(window.location.pathname);
          }}
        />
      )}
    </div>
  );
}

/* ---------------- panel samping ---------------- */

function Panel({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <section className={ui.card}>
      <div className={ui.cardHead}>
        <h2>{title}</h2>
        {sub && <span className={ui.hint}>{sub}</span>}
      </div>
      {children}
    </section>
  );
}

function PeoplePanel({ c, area }: { c: CaseDetail; area: Area }) {
  const sp = c.specialist;
  return (
    <Panel title={area === "klien" ? "Spesialis Anda" : "Penanganan"}>
      {sp ? (
        <div className={ui.stack}>
          <div className={s.person}>
            <span className={s.avatar} aria-hidden>
              {initials(sp.name)}
            </span>
            <div>
              <strong>{sp.name}</strong>
              <p className={ui.small}>
                {sp.levelLabel} (L{sp.level}) · {sp.homeSite}
              </p>
            </div>
          </div>
          {sp.competencies.length > 0 && (
            <div className={s.chips} aria-label="Kompetensi aktif">
              {sp.competencies.map((k) => (
                <span key={k.system + k.level} className={`${ui.tag} ${ui.status}`}>
                  {c.unit.modelFamily} {SYSTEM_LABEL[k.system]} L{k.level}
                </span>
              ))}
            </div>
          )}
          {c.secondOpinions.length > 0 && (
            <p className={ui.small}>
              Second opinion: {c.secondOpinions.map((x) => `${x.name} (L${x.level})`).join(", ")}
            </p>
          )}
        </div>
      ) : (
        <p className={ui.small}>{c.status === "COORDINATOR_QUEUE" ? "Coordinator sedang menugaskan spesialis." : "Belum ada spesialis yang menerima kasus ini."}</p>
      )}
      {area !== "klien" && c.offers && c.offers.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <p className={ui.label} style={{ marginBottom: 6 }}>
            Penawaran
          </p>
          <ul className={s.list}>
            {c.offers.map((o) => (
              <li key={o.id} className={s.listItem}>
                <span>
                  <strong>{o.name}</strong> · {o.round >= 99 ? "ditugaskan coordinator" : `putaran ${o.round}`}
                  <br />
                  {o.status === "OFFERED" ? "Menunggu respons" : o.status === "ACCEPTED" ? "Menerima" : o.status === "DECLINED" ? `Menolak: ${o.declinedReason ?? "-"}` : o.status === "EXPIRED" ? "Tidak merespons" : "Dibatalkan"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

function DispatchPanel({ c, area, onAccess }: { c: CaseDetail; area: Area; onAccess: () => void }) {
  const d = c.dispatch!;
  const tz = c.clientSite.timezone;
  return (
    <section className={ui.card}>
      <div className={ui.band}>
        <span>Kunjungan on-site</span>
        <small>{DISPATCH_STATUS_LABEL[d.status]}</small>
      </div>
      <dl className={ui.facts}>
        <dt>Jadwal berangkat</dt>
        <dd>{d.scheduledAt ? dateTime(d.scheduledAt, tz) : "Belum dijadwalkan"}</dd>
        <dt>Tim</dt>
        <dd>{d.members.length ? d.members.map((m) => `${m.name} (L${m.level}${m.isLead ? ", pemimpin" : ""})`).join(", ") : "Belum ditetapkan"}</dd>
        <dt>Akses site</dt>
        <dd>
          {d.accessConfirmedAt
            ? `Dikonfirmasi ${dateTime(d.accessConfirmedAt, tz)}${d.confirmationMode === "MANUAL" ? " (manual oleh coordinator)" : ""}`
            : d.accessRequestedAt
              ? `Menunggu PIC, batas ${dateTime(d.accessDueAt, tz)}`
              : "Belum diminta"}
        </dd>
        {d.needsSiteManager && (
          <>
            <dt>Site Manager</dt>
            <dd>{d.siteManagerApprovedAt ? `Disetujui ${dateTime(d.siteManagerApprovedAt, tz)}` : `Perlu approval${d.emergencyOverride ? " (P1 berangkat dulu)" : ""}`}</dd>
          </>
        )}
        {d.departedAt && (
          <>
            <dt>Berangkat</dt>
            <dd>{dateTime(d.departedAt, tz)}</dd>
          </>
        )}
        {d.arrivedAt && (
          <>
            <dt>Tiba</dt>
            <dd>{dateTime(d.arrivedAt, tz)}</dd>
          </>
        )}
        {d.testRunAt && (
          <>
            <dt>Test run</dt>
            <dd>
              {d.testRunPassed ? "Lolos" : "Gagal"}, {dateTime(d.testRunAt, tz)}
            </dd>
          </>
        )}
        <dt>Rekomendasi</dt>
        <dd>
          {d.recommendation.criteria.join(", ")} · {d.recommendation.durationHours} jam · {d.recommendation.by}
        </dd>
      </dl>
      {d.additionalWork.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <p className={ui.label}>Pekerjaan tambahan</p>
          <ul className={s.list} style={{ marginTop: 6 }}>
            {d.additionalWork.map((w) => (
              <li key={w.id} className={s.listItem}>
                <span>
                  {w.description}
                  <br />
                  Tambahan downtime {w.extraDowntimeHours} jam · {w.status === "PENDING" ? "menunggu approval" : w.status === "APPROVED" ? "disetujui" : "ditolak"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className={ui.actionsStart} style={{ marginTop: 14 }}>
        {c.permissions.confirmAccess && (
          <button type="button" className={ui.primary} onClick={onAccess}>
            Konfirmasi akses
          </button>
        )}
        {area === "mekanik" && c.permissions.fieldMode && (
          <Link href={`/mekanik/lapangan/${d.id}`} className={ui.secondary}>
            Mode lapangan
          </Link>
        )}
        {area === "admin" && (
          <Link href={`/admin/dispatch/${d.id}`} className={ui.secondary}>
            Detail dispatch
          </Link>
        )}
      </div>
    </section>
  );
}

function DiagnosisPanel({ c }: { c: CaseDetail }) {
  const d = c.diagnosis!;
  return (
    <Panel title="Diagnosis">
      <dl className={ui.facts}>
        <dt>Penyelesaian</dt>
        <dd>{RESOLUTION_LABEL[d.resolutionType]}</dd>
        {d.rootCauseSystem && (
          <>
            <dt>Sistem</dt>
            <dd>{SYSTEM_LABEL[d.rootCauseSystem]}</dd>
          </>
        )}
        <dt>Komponen</dt>
        <dd>{d.rootCauseComponent ?? "-"}</dd>
        <dt>Akar masalah</dt>
        <dd>{d.rootCause ?? "-"}</dd>
        <dt>Tindakan</dt>
        <dd>{d.action ?? "-"}</dd>
        {d.partsRecommended && (
          <>
            <dt>Part disarankan</dt>
            <dd>{d.partsRecommended}</dd>
          </>
        )}
        {d.partsUsed && (
          <>
            <dt>Part terpakai</dt>
            <dd>{d.partsUsed}</dd>
          </>
        )}
        {c.rating != null && (
          <>
            <dt>Rating klien</dt>
            <dd>
              {c.rating} / 5{c.ratingComment ? `, "${c.ratingComment}"` : ""}
            </dd>
          </>
        )}
      </dl>
    </Panel>
  );
}

function UnitPanel({ c, area }: { c: CaseDetail; area: Area }) {
  return (
    <Panel title="Unit dan site">
      <dl className={ui.facts}>
        <dt>Unit</dt>
        <dd>
          {c.unit.unitCode} · {c.unit.brand === "KOMATSU" ? "Komatsu" : c.unit.brand} {c.unit.model} ({MODEL_FAMILY_LABEL[c.unit.modelFamily]})
        </dd>
        <dt>Nomor seri</dt>
        <dd>{c.unit.serialNo}</dd>
        <dt>Kekritisan</dt>
        <dd>{CRITICALITY_LABEL[c.unit.criticality]}</dd>
        <dt>Garansi Plus</dt>
        <dd>{c.warranty.label}</dd>
        <dt>Site</dt>
        <dd>
          {c.clientSite.name} · {TRAVEL_ZONE_LABEL[c.clientSite.travelZone]}
        </dd>
        <dt>Service site</dt>
        <dd>
          {c.serviceSite.name} · {c.serviceSite.calendar === "H24" ? "24/7" : "Jam kerja"}
        </dd>
        <dt>Kamera</dt>
        <dd>{CAMERA_POLICY_LABEL[c.clientSite.cameraPolicy]}</dd>
        <dt>Kontak ERT</dt>
        <dd>{c.clientSite.ertContact}</dd>
      </dl>
      {c.unitHistory.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <p className={ui.label}>Riwayat kasus unit</p>
          <ul className={s.list} style={{ marginTop: 6 }}>
            {c.unitHistory.map((h) => (
              <li key={h.id}>
                <Link href={area === "klien" ? `/klien/kasus/${h.id}` : `/kasus/${h.id}`} className={s.listItem}>
                  <span>
                    <strong>{h.caseNo}</strong> · {h.priority} · {SYSTEM_LABEL[h.symptomCategory]}
                    <br />
                    {h.resolutionType ? RESOLUTION_LABEL[h.resolutionType] : STATUS_LABEL[h.status]}
                    {h.rootCause ? `: ${h.rootCause}` : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}
