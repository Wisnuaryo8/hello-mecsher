"use client";

import { useParams } from "next/navigation";
import { useCallback } from "react";
import type { Role } from "@mecsher/domain";
import { RoleRedirect } from "@/components/common/RoleRedirect";
import { areaFor } from "@/lib/session";

export default function KbLink() {
  const { id } = useParams<{ id: string }>();
  const to = useCallback((role: Role) => `/${areaFor(role)}/kb/${id}`, [id]);
  return <RoleRedirect to={to} />;
}
