import type { Metadata } from "next";
import { AppShell } from "@/components/shell/AppShell";

export const metadata: Metadata = { title: { default: "Dashboard Admin", template: "%s · Hello MecSher" } };

export default function Layout({ children }: LayoutProps<"/admin">) {
  return <AppShell area="admin">{children}</AppShell>;
}
