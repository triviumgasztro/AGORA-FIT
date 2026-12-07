import type { Metadata, Viewport } from "next";
import { Inter, Manrope } from "next/font/google";
import { ServiceWorker } from "@/components/app/ServiceWorker";
import "./globals.css";

const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin", "latin-ext"],
  display: "swap",
});

const inter = Inter({
  variable: "--font-inter",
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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="hu" className={`${manrope.variable} ${inter.variable} antialiased`}>
      <body className="min-h-dvh">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
