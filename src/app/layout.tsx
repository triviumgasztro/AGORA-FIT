import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { Fraunces, Geist } from "next/font/google";
import { InteractionLayer } from "@/components/app/InteractionLayer";
import { ServiceWorker } from "@/components/app/ServiceWorker";
import "./globals.css";

/** Titles, dish names and totals: a warm, characterful serif with optical sizes. */
const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin", "latin-ext"],
  axes: ["opsz"],
  display: "swap",
});

/** Text and numbers: a modern, compact grotesque with tabular figures. */
const geist = Geist({
  variable: "--font-geist",
  subsets: ["latin", "latin-ext"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "AGORA FIT – Edződ étrendje, a mi konyhánkból",
    template: "%s · AGORA FIT",
  },
  description:
    "Személyi edződ étrendjét pontosan követve főzünk: reggeli, tízórai, ebéd, uzsonna és vacsora, napi vagy heti rendeléssel. Az AGORA Étterem és Kávézó szolgáltatása.",
  applicationName: "AGORA FIT",
  appleWebApp: { capable: true, title: "AGORA FIT", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#F4F2EE",
  viewportFit: "cover",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Every page is rendered per request: the script policy's nonce is new each time (src/proxy.ts, src/lib/csp.ts),
  // and a page built in advance would carry scripts without it.
  await connection();
  return (
    <html lang="hu" className={`${fraunces.variable} ${geist.variable} antialiased`}>
      <body className="min-h-dvh">
        {children}
        <ServiceWorker />
        <InteractionLayer />
      </body>
    </html>
  );
}
