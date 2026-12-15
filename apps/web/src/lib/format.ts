/** Format waktu dan angka. Waktu disimpan UTC dan ditampilkan dalam zona waktu site klien (MS-07). */

const TZ_LABEL: Record<string, string> = { "Asia/Jakarta": "WIB", "Asia/Makassar": "WITA", "Asia/Jayapura": "WIT" };

export const tzLabel = (tz?: string) => (tz ? (TZ_LABEL[tz] ?? tz) : "");

export function dateTime(value: string | Date | null | undefined, tz?: string) {
  if (!value) return "-";
  const s = new Intl.DateTimeFormat("id-ID", { timeZone: tz, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
  return tz ? `${s} ${tzLabel(tz)}` : s;
}

export function timeOnly(value: string | Date | null | undefined, tz?: string) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("id-ID", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export function dateOnly(value: string | Date | null | undefined, tz?: string) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("id-ID", { timeZone: tz, day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
}

export function relative(value: string | Date) {
  const diff = Date.now() - new Date(value).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return "baru saja";
  if (m < 60) return `${m} menit lalu`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} jam lalu`;
  return `${Math.round(h / 24)} hari lalu`;
}

/** Durasi dalam menit ke teks singkat: 1 jam 5 mnt. */
export function duration(minutes: number | null | undefined) {
  if (minutes == null) return "-";
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} mnt`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h < 24) return rest ? `${h} jam ${rest} mnt` : `${h} jam`;
  const d = Math.floor(h / 24);
  const hr = h % 24;
  return hr ? `${d} hari ${hr} jam` : `${d} hari`;
}

/** Sisa waktu ke target, dalam format mm:ss atau j:mm:ss. */
export function countdown(ms: number) {
  const neg = ms < 0;
  const total = Math.floor(Math.abs(ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const body = h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  return neg ? `-${body}` : body;
}

export const number = (n: number) => new Intl.NumberFormat("id-ID").format(n);

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
