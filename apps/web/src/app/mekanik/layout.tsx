import type { Metadata } from "next";
import { AppShell } from "@/components/shell/AppShell";

export const metadata: Metadata = { title: { default: "Portal Mekanik", template: "%s · Hello MecSher" } };

export default function Layout({ children }: LayoutProps<"/mekanik">) {
  return <AppShell area="mekanik">{children}</AppShell>;
}
