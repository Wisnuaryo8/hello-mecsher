"use client";

import { useParams } from "next/navigation";
import { KbArticleView } from "@/components/kb/Kb";

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <KbArticleView key={id} id={id} area="mekanik" />;
}
