"use client";

import { useParams } from "next/navigation";
import { Loading } from "@/components/ui";
import type { Area } from "@/lib/session";
import { useMe } from "@/lib/session";
import { CaseView } from "./CaseView";

export function CasePage({ area }: { area: Area }) {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  if (!me.data) return <Loading />;
  return <CaseView key={id} id={id} area={area} me={me.data} />;
}
