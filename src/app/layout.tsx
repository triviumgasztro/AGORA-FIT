import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Manrope } from "next/font/google";
import "./globals.css";

const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin", "latin-ext"],
  display: "swap",
});

const cormorant = Cormorant_Garamond({
  variable: "--font-cormorant",
  subsets: ["latin", "latin-ext"],
  weight: ["500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "AGORA FIT – Edződ étrendje, a mi konyhánkból",
    template: "%s · AGORA FIT",
  },
  description:
    "Személyi edződ étrendjét pontosan követve főzünk: reggeli, tízórai, ebéd, uzsonna és vacsora, heti rendeléssel. Az AGORA Étterem és Kávézó szolgáltatása.",
};

export const viewport: Viewport = {
  themeColor: "#1A493F",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="hu" className={`${manrope.variable} ${cormorant.variable} antialiased`}>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
