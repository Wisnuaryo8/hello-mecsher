import jwt from "jsonwebtoken";

export const SESSION_COOKIE = "mecsher_session";
const MAX_AGE_SECONDS = 12 * 60 * 60;

type Claims = { sub: string; demoBy?: string };

function secret() {
  const value = process.env.JWT_SECRET;
  if (value) return value;
  // A guessable fallback is only acceptable on a developer machine.
  if (process.env.NODE_ENV === "production") throw new Error("JWT_SECRET wajib diisi di lingkungan production.");
  return "dev-only-secret";
}

export function signSession(claims: Claims): string {
  return jwt.sign(claims, secret(), { expiresIn: MAX_AGE_SECONDS });
}

export function verifySession(token: string | undefined): Claims | null {
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, secret());
    if (typeof decoded === "string" || !decoded.sub) return null;
    return { sub: decoded.sub, demoBy: typeof decoded.demoBy === "string" ? decoded.demoBy : undefined };
  } catch {
    return null;
  }
}

export const cookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.COOKIE_SECURE === "true",
  maxAge: MAX_AGE_SECONDS * 1000,
  path: "/",
};

/** Membaca satu cookie dari header mentah (dipakai saat handshake WebSocket). */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}
