"use client";

import { useEffect, useRef, useState } from "react";
import { ui } from "@/components/ui";

/** Ambil token dari isi QR: URL `/lapor?qr=TOKEN` atau token mentah. */
export function tokenFromQr(text: string) {
  try {
    const u = new URL(text);
    return u.searchParams.get("qr") ?? text;
  } catch {
    return text.trim();
  }
}

/** Pemindai QR lewat kamera browser (kamera belakang). Butuh HTTPS atau localhost. */
export function QrScanner({ onResult, onCancel }: { onResult: (text: string) => void; onCancel: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  // Halaman ini hanya dirender di browser (shell menunggu sesi), jadi window aman dibaca saat render.
  const insecure = typeof window !== "undefined" && !window.isSecureContext;
  const [failed, setError] = useState("");
  const error = insecure ? "Kamera hanya bisa dipakai lewat HTTPS. Buka aplikasi lewat alamat HTTPS atau pilih unit dari daftar." : failed;
  const done = useRef(false);

  useEffect(() => {
    let stop: (() => void) | undefined;
    if (insecure) return;
    (async () => {
      try {
        const { BrowserQRCodeReader } = await import("@zxing/browser");
        const reader = new BrowserQRCodeReader();
        const controls = await reader.decodeFromConstraints({ video: { facingMode: { ideal: "environment" } } }, video.current!, (res) => {
          if (res && !done.current) {
            done.current = true;
            controls.stop();
            onResult(res.getText());
          }
        });
        stop = () => controls.stop();
      } catch {
        setError("Kamera tidak bisa dibuka. Izinkan akses kamera di browser, atau pilih unit dari daftar.");
      }
    })();
    return () => stop?.();
  }, [onResult, insecure]);

  return (
    <div className={ui.stack}>
      {error ? (
        <p className={ui.error} role="alert">
          {error}
        </p>
      ) : (
        <video ref={video} muted playsInline width={640} height={480} style={{ width: "100%", maxHeight: "60vh", objectFit: "cover", borderRadius: 10, background: "#000" }} />
      )}
      <p className={ui.hint}>Arahkan kamera ke stiker QR di unit. Data unit akan terisi otomatis.</p>
      <div>
        <button type="button" className={ui.secondary} onClick={onCancel}>
          Pilih dari daftar unit
        </button>
      </div>
    </div>
  );
}
