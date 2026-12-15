import type { Metadata } from "next";
import { AppShell } from "@/components/shell/AppShell";

export const metadata: Metadata = { title: { default: "Portal Klien", template: "%s · Hello MecSher" } };

export default function Layout({ children }: LayoutProps<"/klien">) {
  return <AppShell area="klien">{children}</AppShell>;
}
