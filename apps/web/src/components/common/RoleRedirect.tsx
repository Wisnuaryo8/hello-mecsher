"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import type { Role } from "@mecsher/domain";
import { ErrorBox, Loading } from "@/components/ui";
import { useMe } from "@/lib/session";

/** Halaman netral peran (tautan notifikasi, QR): arahkan ke portal yang sesuai, atau ke login. */
export function RoleRedirect({ to }: { to: (role: Role) => string }) {
  const me = useMe();
  const router = useRouter();
  useEffect(() => {
    if (me.isLoading) return;
    const here = window.location.pathname + window.location.search;
    if (me.data === null) router.replace(`/login?next=${encodeURIComponent(here)}`);
    else if (me.data) router.replace(to(me.data.role));
  }, [me.isLoading, me.data, router, to]);
  if (me.isError)
    return (
      <div style={{ padding: 24 }}>
        <ErrorBox error={me.error} onRetry={() => void me.refetch()} />
      </div>
    );
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
      <Loading label="Membuka halaman" />
    </div>
  );
}
