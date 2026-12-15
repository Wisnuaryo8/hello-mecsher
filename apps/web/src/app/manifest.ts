import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Hello MecSher",
    short_name: "MecSher",
    description: "Dukungan breakdown unit Komatsu bergaransi Plus: lapor, chat, video call, dan dispatch mekanik.",
    lang: "id",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffd501",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
