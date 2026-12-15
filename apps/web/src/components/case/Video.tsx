"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { ROLE_LABEL, type Role } from "@mecsher/domain";
import { Dialog, Field, Glyph, ui } from "@/components/ui";
import { api, errorText, upload } from "@/lib/api";
import { getSocket, useSocketEvent } from "@/lib/socket";
import type { CaseDetail, Me } from "@/lib/types";
import { ReasonDialog } from "./Actions";
import { StepsPanel } from "./Steps";
import v from "./video.module.css";

type JoinInfo = {
  sessionId: string;
  caseNo: string;
  unit: string;
  cameraPolicy: "VIDEO" | "PHOTO_ONLY" | "NO_CAMERA";
  allowVideo: boolean;
  allowSnapshot: boolean;
  iceServers: RTCIceServer[];
};
type PeerUser = { id: string; name: string; role: Role };
type Peer = { peerId: string; user: PeerUser; stream: MediaStream | null; state: { video?: boolean; muted?: boolean; dataSaver?: boolean } };
type Level = "good" | "fair" | "poor";
type Shape = { kind: "arrow" | "circle"; x1: number; y1: number; x2: number; y2: number };

const LEVEL_LABEL: Record<Level, string> = { good: "Koneksi baik", fair: "Koneksi sedang", poor: "Koneksi buruk" };

/**
 * Meet Mechanic (DRD 13.2). WebRTC mesh sampai 4 peserta, sinyal lewat Socket.IO.
 * Media tidak lewat server aplikasi. Mode hemat data berhenti mengirim video dan memakai snapshot resolusi penuh.
 */
export function VideoCall({ c, me, sessionId, onClose }: { c: CaseDetail; me: Me; sessionId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const dlg = useRef<HTMLDialogElement>(null);
  const [info, setInfo] = useState<JoinInfo | null>(null);
  const [error, setError] = useState("");
  const [peers, setPeers] = useState<Record<string, Peer>>({});
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [dataSaver, setDataSaver] = useState(false);
  const [facing, setFacing] = useState<"environment" | "user">(me.role === "CLIENT_MECHANIC" || me.role === "CLIENT_PIC" ? "environment" : "user");
  const [level, setLevel] = useState<Level>("good");
  const [suggestSaver, setSuggestSaver] = useState(false);
  const [notice, setNotice] = useState("");
  const [stopOpen, setStopOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<{ blob: Blob; url: string; w: number; h: number } | null>(null);
  const [sideOpen, setSideOpen] = useState(false);

  const local = useRef<MediaStream | null>(null);
  const localVideo = useRef<HTMLVideoElement>(null);
  const pcs = useRef(new Map<string, RTCPeerConnection>());
  const infoRef = useRef<JoinInfo | null>(null);
  const reconnects = useRef(0);
  const poorStreak = useRef(0);

  useEffect(() => {
    const d = dlg.current;
    if (d && !d.open) d.showModal();
  }, []);

  const broadcastState = useCallback((state: Peer["state"]) => getSocket().emit("rtc.state", state), []);

  const makePc = useCallback(
    (peerId: string, user: PeerUser) => {
      const pc = new RTCPeerConnection({ iceServers: infoRef.current?.iceServers ?? [] });
      pcs.current.set(peerId, pc);
      local.current?.getTracks().forEach((t) => pc.addTrack(t, local.current!));
      if (dataSaver) pc.getSenders().forEach((sd) => sd.track?.kind === "video" && void sd.replaceTrack(null));
      pc.onicecandidate = (e) => {
        if (e.candidate) getSocket().emit("rtc.signal", { to: peerId, data: { candidate: e.candidate.toJSON() } });
      };
      pc.ontrack = (e) => {
        const stream = e.streams[0] ?? new MediaStream([e.track]);
        setPeers((p) => ({ ...p, [peerId]: { ...(p[peerId] ?? { peerId, user, state: {} }), stream } }));
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
          reconnects.current += 1;
          if (pc.connectionState === "failed") pc.restartIce();
        }
      };
      setPeers((p) => ({ ...p, [peerId]: p[peerId] ?? { peerId, user, stream: null, state: {} } }));
      return pc;
    },
    [dataSaver],
  );

  // Gabung: token sesi, kamera/mikrofon, lalu kirim offer ke peserta yang sudah ada.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const j = await api.post<JoinInfo>(`/remote-sessions/${sessionId}/join`);
        if (cancelled) return;
        infoRef.current = j;
        setInfo(j);
        try {
          local.current = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
            video: j.allowVideo ? { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } } : false,
          });
        } catch {
          setNotice("Kamera atau mikrofon tidak bisa diakses. Izinkan akses di pengaturan browser, lalu gabung lagi.");
          local.current = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => null);
        }
        if (cancelled) return;
        if (localVideo.current && local.current) localVideo.current.srcObject = local.current;
        getSocket().emit("rtc.join", { sessionId }, async (ack: { ok: boolean; detail?: string; peers?: { peerId: string; user: PeerUser }[] }) => {
          if (!ack?.ok) return setError(ack?.detail ?? "Tidak bisa bergabung ke sesi.");
          for (const p of ack.peers ?? []) {
            const pc = makePc(p.peerId, p.user);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            getSocket().emit("rtc.signal", { to: p.peerId, data: { sdp: pc.localDescription } });
          }
        });
      } catch (e) {
        setError(errorText(e));
      }
    })();
    const map = pcs.current;
    return () => {
      cancelled = true;
      getSocket().emit("rtc.leave");
      map.forEach((pc) => pc.close());
      map.clear();
      local.current?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- join once per session
  }, [sessionId]);

  useSocketEvent<{ peerId: string; user: PeerUser }>("rtc.peer-joined", (p) => {
    setPeers((x) => ({ ...x, [p.peerId]: x[p.peerId] ?? { peerId: p.peerId, user: p.user, stream: null, state: {} } }));
    setNotice(`${p.user.name} bergabung.`);
  });
  useSocketEvent<{ from: string; data: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit } }>("rtc.signal", async ({ from, data }) => {
    let pc = pcs.current.get(from);
    if (data.sdp) {
      if (!pc) pc = makePc(from, peers[from]?.user ?? { id: from, name: "Peserta", role: "CLIENT_MECHANIC" });
      await pc.setRemoteDescription(data.sdp);
      if (data.sdp.type === "offer") {
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        getSocket().emit("rtc.signal", { to: from, data: { sdp: pc.localDescription } });
      }
    } else if (data.candidate && pc) {
      await pc.addIceCandidate(data.candidate).catch(() => undefined);
    }
  });
  useSocketEvent<{ peerId: string }>("rtc.peer-left", ({ peerId }) => {
    pcs.current.get(peerId)?.close();
    pcs.current.delete(peerId);
    setPeers((x) => {
      const n = { ...x };
      if (n[peerId]) setNotice(`${n[peerId].user.name} keluar.`);
      delete n[peerId];
      return n;
    });
  });
  useSocketEvent<{ peerId: string } & Peer["state"]>("rtc.peer-state", ({ peerId, ...state }) => {
    setPeers((x) => (x[peerId] ? { ...x, [peerId]: { ...x[peerId], state: { ...x[peerId].state, ...state } } } : x));
  });
  useSocketEvent<{ by: string; note?: string }>("rtc.snapshot", (p) => setNotice(`${p.by} mengirim snapshot ke chat${p.note ? `: ${p.note}` : ""}.`));
  useSocketEvent<{ sessionId: string }>("session.ended", (p) => {
    if (p.sessionId === sessionId) {
      void qc.invalidateQueries({ queryKey: ["case", c.id] });
      onClose();
    }
  });

  // Kualitas koneksi tiap 5 detik; ringkasannya dikirim ke server tiap 15 detik (data keputusan vendor).
  useEffect(() => {
    let tick = 0;
    let lastLost = 0;
    let lastRecv = 0;
    const t = setInterval(async () => {
      const pc = [...pcs.current.values()][0];
      if (!pc) return;
      const stats = await pc.getStats();
      let rtt: number | undefined;
      let lost = 0;
      let recv = 0;
      let out = 0;
      stats.forEach((r: RTCStats & Record<string, unknown>) => {
        if (r.type === "candidate-pair" && r.state === "succeeded" && typeof r.currentRoundTripTime === "number") rtt = (r.currentRoundTripTime as number) * 1000;
        if (r.type === "inbound-rtp") {
          lost += Number(r.packetsLost ?? 0);
          recv += Number(r.packetsReceived ?? 0);
        }
        if (r.type === "candidate-pair" && r.state === "succeeded" && typeof r.availableOutgoingBitrate === "number") out = (r.availableOutgoingBitrate as number) / 1000;
      });
      const dLost = lost - lastLost;
      const dRecv = recv - lastRecv;
      lastLost = lost;
      lastRecv = recv;
      const lossPct = dRecv + dLost > 0 ? (dLost / (dRecv + dLost)) * 100 : 0;
      const lv: Level = (rtt ?? 0) > 600 || lossPct > 8 ? "poor" : (rtt ?? 0) > 300 || lossPct > 3 ? "fair" : "good";
      setLevel(lv);
      poorStreak.current = lv === "poor" ? poorStreak.current + 1 : 0;
      if (poorStreak.current >= 2) setSuggestSaver(true);
      tick += 1;
      if (tick % 3 === 0)
        void api
          .post(`/remote-sessions/${sessionId}/quality`, {
            rttMs: rtt !== undefined ? Math.round(rtt) : undefined,
            packetLossPct: Math.round(lossPct * 10) / 10,
            kbpsOut: out ? Math.round(out) : undefined,
            level: lv,
            dataSaver,
            reconnects: reconnects.current,
          })
          .catch(() => undefined);
    }, 5000);
    return () => clearInterval(t);
  }, [sessionId, dataSaver]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  function toggleMute() {
    const next = !muted;
    local.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMuted(next);
    broadcastState({ muted: next });
  }

  function toggleCam() {
    const next = !camOff;
    local.current?.getVideoTracks().forEach((t) => (t.enabled = !next));
    setCamOff(next);
    broadcastState({ video: !next });
  }

  function toggleSaver() {
    const next = !dataSaver;
    const vt = local.current?.getVideoTracks()[0] ?? null;
    pcs.current.forEach((pc) => pc.getSenders().forEach((sd) => (sd.track?.kind === "video" || (next === false && !sd.track && vt)) && void sd.replaceTrack(next ? null : vt)));
    setDataSaver(next);
    setSuggestSaver(false);
    broadcastState({ dataSaver: next });
  }

  async function flipCamera() {
    const next = facing === "environment" ? "user" : "environment";
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: next, width: { ideal: 1280 }, height: { ideal: 720 } } });
      const nt = s.getVideoTracks()[0];
      const old = local.current?.getVideoTracks()[0];
      if (old) {
        local.current?.removeTrack(old);
        old.stop();
      }
      local.current?.addTrack(nt);
      if (!dataSaver) pcs.current.forEach((pc) => pc.getSenders().forEach((sd) => sd.track?.kind === "video" && void sd.replaceTrack(nt)));
      if (localVideo.current) localVideo.current.srcObject = local.current;
      setFacing(next);
    } catch {
      setNotice("Kamera lain tidak tersedia di perangkat ini.");
    }
  }

  /** Ambil frame: spesialis memotret video klien, klien memotret kameranya sendiri dalam resolusi penuh. */
  async function capture() {
    const remote = Object.values(peers).find((p) => p.stream?.getVideoTracks().length);
    const isClient = me.role === "CLIENT_MECHANIC" || me.role === "CLIENT_PIC";
    const stream = isClient ? local.current : (remote?.stream ?? local.current);
    const track = stream?.getVideoTracks()[0];
    if (!track) return setNotice("Belum ada video untuk dipotret.");
    const el = document.createElement("video");
    el.srcObject = new MediaStream([track]);
    el.muted = true;
    await el.play().catch(() => undefined);
    await new Promise((r) => setTimeout(r, 120));
    const cv = document.createElement("canvas");
    cv.width = el.videoWidth || 1280;
    cv.height = el.videoHeight || 720;
    cv.getContext("2d")?.drawImage(el, 0, 0, cv.width, cv.height);
    el.srcObject = null;
    const blob = await new Promise<Blob | null>((r) => cv.toBlob(r, "image/jpeg", 0.9));
    if (blob) setSnapshot({ blob, url: URL.createObjectURL(blob), w: cv.width, h: cv.height });
  }

  const end = useMutation({
    mutationFn: () => api.post(`/remote-sessions/${sessionId}/end`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["case", c.id] });
      onClose();
    },
    onError: (e) => setNotice(errorText(e)),
  });

  const list = Object.values(peers);
  const policyNote =
    info?.cameraPolicy === "PHOTO_ONLY" ? "Kebijakan site: foto saja. Video live dinonaktifkan, gunakan snapshot." : info?.cameraPolicy === "NO_CAMERA" ? "Kebijakan site: tanpa kamera. Hanya audio dan chat." : "";

  return (
    <dialog ref={dlg} className={v.overlay} aria-label="Meet Mechanic" onClose={onClose}>
      <div className={v.layout}>
        <div className={v.stage}>
          <div className={v.top}>
            <div>
              <strong>Meet Mechanic · {info?.caseNo ?? c.caseNo}</strong>
              <br />
              <span>
                {info?.unit ?? `${c.unit.unitCode} ${c.unit.model}`} · {list.length + 1} peserta
              </span>
            </div>
            <span className={v.quality} data-level={level} role="status">
              {LEVEL_LABEL[level]}
              {dataSaver ? " · hemat data" : ""}
            </span>
          </div>
          {error && <p className={`${v.banner} ${v.bannerDanger}`}>{error}</p>}
          {policyNote && <p className={v.banner}>{policyNote}</p>}
          {suggestSaver && !dataSaver && info?.allowVideo && (
            <p className={v.banner} role="alert">
              Koneksi buruk beberapa saat terakhir. Mode hemat data mengirim audio saja dan foto resolusi tinggi.
              <button type="button" onClick={toggleSaver}>
                Aktifkan hemat data
              </button>
            </p>
          )}
          {c.stopWorkActive && <p className={`${v.banner} ${v.bannerDanger}`}>Stop work aktif. Hentikan semua pekerjaan fisik di unit.</p>}
          {notice && (
            <p className={v.banner} role="status">
              {notice}
            </p>
          )}

          <div className={v.tiles}>
            {list.length === 0 && <p className={v.waiting}>Menunggu peserta lain bergabung. Mereka sudah menerima notifikasi.</p>}
            {list.map((p) => (
              <RemoteTile key={p.peerId} p={p} />
            ))}
          </div>

          {info?.allowVideo && (
            <div className={v.self} aria-label="Kamera Anda">
              <video ref={localVideo} autoPlay playsInline muted width={200} height={266} />
            </div>
          )}

          <div className={v.controls}>
            <button type="button" className={v.ctl} aria-pressed={muted} onClick={toggleMute}>
              <Glyph name={muted ? "micOff" : "mic"} size={22} />
              {muted ? "Bisu" : "Mikrofon"}
            </button>
            {info?.allowVideo && (
              <>
                <button type="button" className={v.ctl} aria-pressed={camOff} onClick={toggleCam}>
                  <Glyph name={camOff ? "videoOff" : "video"} size={22} />
                  {camOff ? "Kamera mati" : "Kamera"}
                </button>
                <button type="button" className={v.ctl} onClick={() => void flipCamera()}>
                  <Glyph name="flip" size={22} />
                  Ganti kamera
                </button>
                <button type="button" className={v.ctl} aria-pressed={dataSaver} onClick={toggleSaver}>
                  <Glyph name="image" size={22} />
                  Hemat data
                </button>
              </>
            )}
            {info?.allowSnapshot && (
              <SnapshotButton allowVideo={!!info.allowVideo} onCapture={() => void capture()} onFile={(f) => setSnapshot({ blob: f, url: URL.createObjectURL(f), w: 0, h: 0 })} />
            )}
            <button type="button" className={v.ctl} aria-pressed={sideOpen} onClick={() => setSideOpen((x) => !x)}>
              <Glyph name="list" size={22} />
              Langkah
            </button>
            {(c.permissions.stopWork || c.permissions.resumeWork) && (
              <button type="button" className={`${v.ctl} ${v.ctlStop}`} onClick={() => setStopOpen(true)}>
                <Glyph name="hand" size={22} />
                {c.stopWorkActive ? "Lanjutkan kerja" : "Stop work"}
              </button>
            )}
            <button type="button" className={v.ctl} onClick={onClose}>
              <Glyph name="logout" size={22} />
              Keluar
            </button>
            <button type="button" className={`${v.ctl} ${v.ctlEnd}`} disabled={end.isPending} onClick={() => end.mutate()}>
              <Glyph name="phoneOff" size={22} />
              Akhiri sesi
            </button>
          </div>
        </div>
        <aside className={v.side} data-open={sideOpen} aria-label="Langkah terpandu">
          <StepsPanel c={c} onMustOnsite={() => setNotice("Pekerjaan ditandai wajib on-site. Buka formulir rekomendasi on-site di layar kasus.")} />
        </aside>
      </div>

      <ReasonDialog
        open={stopOpen}
        onClose={() => setStopOpen(false)}
        caseId={c.id}
        title={c.stopWorkActive ? "Lanjutkan pekerjaan" : "Stop work"}
        text={c.stopWorkActive ? "Pastikan kondisi sudah aman sebelum pekerjaan dilanjutkan." : "Semua pekerjaan fisik di unit dihentikan sekarang. Tercatat di kasus dan semua peserta diberi tahu."}
        label={c.stopWorkActive ? "Kondisi yang sudah diamankan" : "Alasan stop work"}
        path={`/cases/${c.id}/actions/${c.stopWorkActive ? "resume-work" : "stop-work"}`}
        confirm={c.stopWorkActive ? "Lanjutkan pekerjaan" : "Hentikan pekerjaan"}
        tone={c.stopWorkActive ? "primary" : "danger"}
      />
      {snapshot && <AnnotateDialog shot={snapshot} sessionId={sessionId} onClose={() => setSnapshot(null)} onSent={() => setNotice("Snapshot terkirim ke chat kasus.")} />}
    </dialog>
  );
}

function RemoteTile({ p }: { p: Peer }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && p.stream) ref.current.srcObject = p.stream;
  }, [p.stream]);
  const hasVideo = !!p.stream?.getVideoTracks().length && p.state.video !== false && !p.state.dataSaver;
  return (
    <div className={v.tile}>
      <video ref={ref} autoPlay playsInline width={640} height={480} />
      {!hasVideo && <p className={v.audioOnly}>{p.state.dataSaver ? "Mode hemat data: audio dan snapshot" : p.stream ? "Audio saja" : "Menyambungkan..."}</p>}
      <span className={v.tileName}>
        {p.user.name}, {ROLE_LABEL[p.user.role]}
        {p.state.muted ? " · bisu" : ""}
      </span>
    </div>
  );
}

function SnapshotButton({ allowVideo, onCapture, onFile }: { allowVideo: boolean; onCapture: () => void; onFile: (f: File) => void }) {
  if (allowVideo)
    return (
      <button type="button" className={v.ctl} onClick={onCapture}>
        <Glyph name="camera" size={22} />
        Snapshot
      </button>
    );
  // Foto saja: ambil foto lewat kamera perangkat, bukan video live.
  return (
    <label className={v.ctl}>
      <Glyph name="camera" size={22} />
      Foto
      <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
    </label>
  );
}

/** Snapshot dengan anotasi panah atau lingkaran, dikirim ke chat kasus. */
function AnnotateDialog({ shot, sessionId, onClose, onSent }: { shot: { blob: Blob; url: string }; sessionId: string; onClose: () => void; onSent: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const img = useRef<HTMLImageElement | null>(null);
  const [tool, setTool] = useState<Shape["kind"]>("arrow");
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [draft, setDraft] = useState<Shape | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const draw = useCallback(() => {
    const cv = canvas.current;
    const im = img.current;
    if (!cv || !im) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(im, 0, 0, cv.width, cv.height);
    ctx.strokeStyle = "#ffd501";
    ctx.fillStyle = "#ffd501";
    ctx.lineWidth = Math.max(4, cv.width / 220);
    for (const sh of [...shapes, ...(draft ? [draft] : [])]) {
      const [x1, y1, x2, y2] = [sh.x1 * cv.width, sh.y1 * cv.height, sh.x2 * cv.width, sh.y2 * cv.height];
      ctx.beginPath();
      if (sh.kind === "circle") {
        ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        const a = Math.atan2(y2 - y1, x2 - x1);
        const head = ctx.lineWidth * 4;
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - head * Math.cos(a - 0.5), y2 - head * Math.sin(a - 0.5));
        ctx.lineTo(x2 - head * Math.cos(a + 0.5), y2 - head * Math.sin(a + 0.5));
        ctx.closePath();
        ctx.fill();
      }
    }
  }, [shapes, draft]);

  useEffect(() => {
    const im = new Image();
    im.onload = () => {
      img.current = im;
      if (canvas.current) {
        canvas.current.width = im.naturalWidth;
        canvas.current.height = im.naturalHeight;
      }
      draw();
    };
    im.src = shot.url;
    return () => URL.revokeObjectURL(shot.url);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once
  }, [shot.url]);

  useEffect(draw, [draw]);

  const rel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };

  async function send() {
    setBusy(true);
    setError("");
    try {
      const blob = await new Promise<Blob | null>((r) => canvas.current?.toBlob(r, "image/jpeg", 0.9));
      const up = await upload(blob ?? shot.blob, "snapshot.jpg");
      await api.post(`/remote-sessions/${sessionId}/snapshots`, { attachmentId: up.id, annotation: shapes.length ? { shapes } : undefined, note });
      onSent();
      onClose();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title="Snapshot dan anotasi" wide>
      <div className={v.editor}>
        <div className={ui.row} role="radiogroup" aria-label="Alat anotasi">
          <button type="button" role="radio" aria-checked={tool === "arrow"} className={ui.choice} style={{ minHeight: 44 }} onClick={() => setTool("arrow")}>
            <strong>Panah</strong>
          </button>
          <button type="button" role="radio" aria-checked={tool === "circle"} className={ui.choice} style={{ minHeight: 44 }} onClick={() => setTool("circle")}>
            <strong>Lingkaran</strong>
          </button>
          <button type="button" className={ui.secondary} disabled={!shapes.length} onClick={() => setShapes((x) => x.slice(0, -1))}>
            Batalkan coretan
          </button>
        </div>
        <canvas
          ref={canvas}
          aria-label="Gambar snapshot. Tarik untuk menggambar panah atau lingkaran."
          role="img"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            const p = rel(e);
            setDraft({ kind: tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y });
          }}
          onPointerMove={(e) => {
            if (!draft) return;
            const p = rel(e);
            setDraft({ ...draft, x2: p.x, y2: p.y });
          }}
          onPointerUp={() => {
            if (draft && (Math.abs(draft.x2 - draft.x1) > 0.01 || Math.abs(draft.y2 - draft.y1) > 0.01)) setShapes((x) => [...x, draft].slice(0, 30));
            setDraft(null);
          }}
        />
        <Field label="Catatan untuk klien (opsional)" htmlFor="snap-note">
          <input id="snap-note" className={ui.input} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Contoh: cek konektor yang ditandai" />
        </Field>
        {error && (
          <p className={ui.error} role="alert">
            {error}
          </p>
        )}
        <div className={ui.actions}>
          <button type="button" className={ui.secondary} onClick={onClose}>
            Batal
          </button>
          <button type="button" className={ui.primary} disabled={busy} onClick={() => void send()}>
            {busy ? "Mengirim..." : "Kirim ke chat"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
