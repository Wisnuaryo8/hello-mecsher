"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

export type FieldSettings = {
  mustOnsite: { id: string; label: string }[];
  checklist: { version: number; items: { id: string; label: string }[] };
  certLevels: Record<string, string>;
  p1RepeatSoundSeconds: number;
  maxAttachments: number;
  reopenDays: number;
};

/** Daftar wajib on-site, template checklist keselamatan, dan nama level (dapat diubah di Pengaturan). */
export function useFieldSettings() {
  return useQuery({ queryKey: ["field-settings"], queryFn: () => api.get<FieldSettings>("/settings/field"), staleTime: 5 * 60_000 });
}
