import type { Metadata } from "next";
import Image from "next/image";
import { Suspense } from "react";
import { Wordmark } from "@/components/ui";
import { LoginForm } from "./LoginForm";
import s from "./login.module.css";

export const metadata: Metadata = { title: "Masuk" };

export default function LoginPage() {
  return (
    <div className={s.page}>
      <Image src="/images/login-art.webp" alt="" fill priority sizes="(max-width: 720px) 1px, 100vw" className={s.art} />
      <header className={s.header}>
        <Image src="/images/ut-logo.webp" alt="United Tractors, member of Astra" width={250} height={50} priority className={s.utLogo} />
        <Image src="/images/moving-as-one.webp" alt="Moving as one" width={169} height={51} className={s.tagline} />
      </header>
      <main className={s.main}>
        <div className={s.card}>
          <div className={s.cardHead}>
            <h1>
              <Wordmark size="lg" />
            </h1>
            <p className={s.headLine}>
              Dukungan breakdown alat berat Komatsu untuk unit Garansi Plus. Lapor kerusakan, chat atau video call dengan mekanik spesialis, dan pantau penanganan sampai unit siap
              operasi.
            </p>
          </div>
          <div className={s.body}>
            <Suspense>
              <LoginForm />
            </Suspense>
          </div>
        </div>
      </main>
    </div>
  );
}
