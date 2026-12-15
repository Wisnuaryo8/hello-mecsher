import Link from "next/link";
import { Wordmark } from "@/components/ui";

export default function NotFound() {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 420 }}>
        <Wordmark size="md" />
        <h1 style={{ fontWeight: 600, fontSize: 24 }}>Halaman tidak ditemukan</h1>
        <p style={{ fontFamily: "var(--font-sf)", color: "var(--muted)" }}>Alamat ini tidak ada atau sudah dipindahkan.</p>
        <div>
          <Link href="/" style={{ display: "inline-flex", alignItems: "center", minHeight: 44, padding: "0 18px", borderRadius: 6, background: "var(--yellow-strong)", fontWeight: 600 }}>
            Ke beranda
          </Link>
        </div>
      </div>
    </main>
  );
}
