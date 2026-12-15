import type { Metadata, Viewport } from "next";
import { Inter, Poppins } from "next/font/google";
import { Providers } from "@/lib/providers";
import "./globals.css";

// Poppins is the UT ACE typeface; Hello MecSher keeps it so both tools read as one family.
const poppins = Poppins({ variable: "--font-poppins-raw", subsets: ["latin"], weight: ["400", "500", "600", "700"] });
// Body copy and numbers: stand-in for SF Pro, as in UT ACE.
const inter = Inter({ variable: "--font-inter-raw", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Hello MecSher", template: "%s · Hello MecSher" },
  description: "Prototype dukungan breakdown alat berat Komatsu: Portal Klien, Portal Mekanik Spesialis, dan Dashboard Admin.",
};

export const viewport: Viewport = {
  themeColor: "#ffd501",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="id" className={`${poppins.variable} ${inter.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
