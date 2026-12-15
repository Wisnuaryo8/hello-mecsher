"use client";

import { useQuery } from "@tanstack/react-query";
import type { Role } from "@mecsher/domain";
import { api, ApiError } from "./api";
import type { Me } from "./types";

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return await api.get<Me>("/auth/me");
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
  });
}

export type Area = "klien" | "mekanik" | "admin";

export function areaFor(role: Role): Area {
  if (role === "CLIENT_MECHANIC" || role === "CLIENT_PIC") return "klien";
  if (role === "SPECIALIST" || role === "TECH_LEAD") return "mekanik";
  return "admin";
}

export function homeFor(role: Role) {
  return `/${areaFor(role)}`;
}

/** Technical Lead memakai Portal Mekanik dan Dashboard Admin (DRD 6.2). */
export function canUseArea(role: Role, area: Area) {
  if (role === "TECH_LEAD") return area === "mekanik" || area === "admin";
  return areaFor(role) === area;
}

export function casePath(role: Role, id: string) {
  const area = areaFor(role);
  return area === "klien" ? `/klien/kasus/${id}` : area === "mekanik" ? `/mekanik/kasus/${id}` : `/admin/kasus/${id}`;
}
