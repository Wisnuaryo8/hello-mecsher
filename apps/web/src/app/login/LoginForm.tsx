"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { loginSchema, type Role } from "@mecsher/domain";
import { Icon } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { canUseArea, homeFor, useMe } from "@/lib/session";
import s from "./login.module.css";

type DemoAccounts = { password: string; accounts: { email: string; name: string; label: string }[] };

const GROUPS: { title: string; emails: string[] }[] = [
  { title: "Portal Klien", emails: ["rudi@demo.test", "yusuf@demo.test", "hendra@demo.test", "maya@demo.test"] },
  { title: "Portal Mekanik", emails: ["andi@demo.test", "sari@demo.test", "budi@demo.test", "rina@demo.test"] },
  { title: "Dashboard Admin", emails: ["dewi@demo.test", "joko@demo.test", "admin@demo.test"] },
];

/** Hanya path internal yang boleh jadi tujuan setelah login. */
function safeNext(next: string | null, role: Role) {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/login")) return homeFor(role);
  const area = next.split("/")[1];
  if (area === "klien" || area === "mekanik" || area === "admin") return canUseArea(role, area) ? next : homeFor(role);
  return next;
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const me = useMe();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [busy, setBusy] = useState<string | null>(null);
  const demo = useQuery({ queryKey: ["demo-accounts"], queryFn: () => api.get<DemoAccounts>("/auth/demo-accounts"), retry: false, staleTime: Infinity });

  // Sudah login: langsung ke portal sesuai peran.
  useEffect(() => {
    if (me.data) router.replace(safeNext(params.get("next"), me.data.role));
  }, [me.data, params, router]);

  async function signIn(mail: string, pass: string, key: string) {
    setBusy(key);
    setErrors({});
    try {
      const r = await api.post<{ role: Role }>("/auth/login", { email: mail, password: pass });
      qc.clear();
      router.replace(safeNext(params.get("next"), r.role));
    } catch (e) {
      setErrors({ form: errorText(e) });
      setBusy(null);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      const f = parsed.error.flatten().fieldErrors;
      setErrors({ email: f.email?.[0], password: f.password?.[0] });
      return;
    }
    void signIn(parsed.data.email, parsed.data.password, "form");
  }

  const byEmail = new Map(demo.data?.accounts.map((a) => [a.email, a]) ?? []);

  return (
    <>
      <form className={s.form} onSubmit={onSubmit} noValidate>
        <div className={s.field}>
          <label className={s.label} htmlFor="email">
            Email
          </label>
          <div className={s.control} data-invalid={!!errors.email}>
            <input
              id="email"
              type="email"
              autoComplete="username"
              inputMode="email"
              placeholder="nama@perusahaan.co.id"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={!!errors.email}
              aria-describedby={errors.email ? "email-error" : undefined}
            />
          </div>
          {errors.email && (
            <span id="email-error" className={s.error}>
              {errors.email}
            </span>
          )}
        </div>
        <div className={s.field}>
          <label className={s.label} htmlFor="password">
            Password
          </label>
          <div className={s.control} data-invalid={!!errors.password}>
            <input
              id="password"
              type={show ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Password akun Anda"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={!!errors.password}
              aria-describedby={errors.password ? "password-error" : undefined}
            />
            <button type="button" className={s.reveal} aria-label={show ? "Sembunyikan password" : "Tampilkan password"} aria-pressed={show} onClick={() => setShow((v) => !v)}>
              <Icon name="eye-off" size={20} />
            </button>
          </div>
          {errors.password && (
            <span id="password-error" className={s.error}>
              {errors.password}
            </span>
          )}
        </div>
        {errors.form && (
          <p className={s.formError} role="alert">
            {errors.form}
          </p>
        )}
        <button type="submit" className={s.submit} disabled={!!busy}>
          {busy === "form" ? "Memeriksa..." : "Masuk"}
        </button>
        <p className={s.help}>Akun dibuat oleh PIC klien atau Super Admin. Lupa password? Hubungi mereka untuk reset.</p>
      </form>

      {demo.data && (
        <section className={s.demo} aria-labelledby="demo-title">
          <h2 id="demo-title" className={s.demoTitle}>
            Masuk cepat dengan akun demo
          </h2>
          <p className={s.demoNote}>Lingkungan prototype. Semua nama, perusahaan, dan unit di data demo adalah fiktif.</p>
          {GROUPS.map((g) => (
            <div key={g.title} className={s.demoGroup}>
              <h3>{g.title}</h3>
              <div className={s.demoList}>
                {g.emails
                  .map((m) => byEmail.get(m))
                  .filter((a): a is NonNullable<typeof a> => !!a)
                  .map((a) => (
                    <button key={a.email} type="button" className={s.demoButton} disabled={!!busy} onClick={() => void signIn(a.email, demo.data.password, a.email)}>
                      <strong>{busy === a.email ? "Masuk..." : a.name}</strong>
                      <span>{a.label}</span>
                    </button>
                  ))}
              </div>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

