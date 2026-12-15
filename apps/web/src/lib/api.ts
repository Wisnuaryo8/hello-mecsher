/** Klien HTTP ke API lewat rewrite Next (/api/v1), jadi cookie sesi tetap first-party. */

export type Problem = { status: number; title: string; detail?: string; errors?: Record<string, string> };

export class ApiError extends Error {
  constructor(readonly problem: Problem) {
    super(problem.detail ?? problem.title);
  }
  get status() {
    return this.problem.status;
  }
}

const BASE = "/api/v1";

async function request<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      credentials: "same-origin",
      headers: body instanceof FormData ? headers : { "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError({ status: 0, title: "Tidak terhubung", detail: "Tidak bisa menghubungi server. Periksa koneksi lalu coba lagi." });
  }
  const text = await res.text();
  let data: unknown = undefined;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) {
    const p = (typeof data === "object" && data ? data : {}) as Partial<Problem>;
    throw new ApiError({ status: res.status, title: p.title ?? res.statusText, detail: p.detail ?? (res.status >= 500 ? "Terjadi kesalahan di server." : undefined), errors: p.errors });
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown, headers?: Record<string, string>) => request<T>("POST", path, body ?? {}, headers),
  put: <T>(path: string, body?: unknown) => request<T>("PUT", path, body ?? {}),
  patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, body ?? {}),
  del: <T>(path: string) => request<T>("DELETE", path),
};

export type Uploaded = { id: string; url: string; fileName: string; mime: string; size: number };

export function upload(file: Blob, fileName = "file") {
  const form = new FormData();
  form.append("file", file, file instanceof File ? file.name : fileName);
  return request<Uploaded>("POST", "/uploads", form);
}

export const fileUrl = (url: string) => (url.startsWith("/files/") ? `${BASE}${url}` : url);

export function errorText(e: unknown) {
  if (e instanceof ApiError) return e.problem.detail ?? e.problem.title;
  return e instanceof Error ? e.message : "Terjadi kesalahan.";
}

export function newId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Mengecilkan foto di browser sebelum upload (DRD 10.3: dikompresi di browser).
 * Video dan file lain dikirim apa adanya.
 */
export async function compressImage(file: File, maxSide = 1600, quality = 0.82): Promise<Blob> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 900_000) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", quality));
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, ".jpg"), { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}
