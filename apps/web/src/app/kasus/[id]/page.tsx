"use client";

import { useParams } from "next/navigation";
import { useCallback } from "react";
import type { Role } from "@mecsher/domain";
import { RoleRedirect } from "@/components/common/RoleRedirect";
import { casePath } from "@/lib/session";

export default function CaseLink() {
  const { id } = useParams<{ id: string }>();
  const to = useCallback((role: Role) => casePath(role, id) + window.location.search, [id]);
  return <RoleRedirect to={to} />;
}
