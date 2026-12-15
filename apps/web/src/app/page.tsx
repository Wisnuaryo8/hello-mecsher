"use client";

import { RoleRedirect } from "@/components/common/RoleRedirect";
import { homeFor } from "@/lib/session";

export default function Home() {
  return <RoleRedirect to={homeFor} />;
}
