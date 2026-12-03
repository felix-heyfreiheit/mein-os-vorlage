import type { MetadataRoute } from "next";
import { PROFIL } from "@/profil";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: `${PROFIL.os}`,
    short_name: `${PROFIL.os}`,
    description: "Tag, Aufgaben, Claude-Sessions und Ziele an einem Ort.",
    lang: "de",
    start_url: "/",
    scope: "/",
    display: "standalone",
    categories: ["productivity"],
    shortcuts: [
      { name: "Braindump", short_name: "Braindump", url: "/?braindump=1" },
      { name: "Morgen-Check-in", short_name: "Check-in", url: "/journal/checkin" },
      { name: "Fokus starten", short_name: "Fokus", url: "/fokus" },
      { name: "Entscheidungen", short_name: "Inbox", url: "/inbox" },
      { name: "Kalender", short_name: "Kalender", url: "/kalender" },
    ],
    background_color: "#e8e8e6",
    theme_color: "#e8e8e6",
    icons: [
      { src: "/pwa-icon/192.png", sizes: "192x192", type: "image/png" },
      { src: "/pwa-icon/512.png", sizes: "512x512", type: "image/png" },
      { src: "/pwa-icon/512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
