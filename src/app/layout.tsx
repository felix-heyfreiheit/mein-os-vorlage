import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { PROFIL } from "@/profil";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: { default: `${PROFIL.os}`, template: `%s · ${PROFIL.os}` },
  description: `${PROFIL.genitiv} persönliches OS: Tag, Aufgaben, Claude-Sessions, Ziele.`,
  applicationName: `${PROFIL.os}`,
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: `${PROFIL.os}`, statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#e8e8e6" },
    { media: "(prefers-color-scheme: dark)", color: "#0c0c0d" },
  ],
  viewportFit: "cover",
};

// Setzt das gespeicherte Farbschema vor dem ersten Zeichnen, damit nichts flackert.
const themeScript = `try{var t=localStorage.getItem("fos-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="de" className={inter.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
