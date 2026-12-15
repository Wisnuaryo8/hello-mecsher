"use client";

import { useCallback } from "react";
import type { Role } from "@mecsher/domain";
import { RoleRedirect } from "@/components/common/RoleRedirect";
import { areaFor, homeFor } from "@/lib/session";

/** Tujuan stiker QR unit: /lapor?qr=TOKEN membuka form lapor yang terisi otomatis (FR-K-03). */
export default function QrEntry() {
  const to = useCallback((role: Role) => (areaFor(role) === "klien" ? `/klien/lapor${window.location.search}` : homeFor(role)), []);
  return <RoleRedirect to={to} />;
}
