import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "AGORA FIT",
    short_name: "AGORA FIT",
    description: "Edződ étrendje, az AGORA konyhájából. Napi étkezések, heti étrend és rendelés.",
    lang: "hu",
    dir: "ltr",
    start_url: "/vezerlopult",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#F4F2EE",
    theme_color: "#F4F2EE",
    categories: ["food", "health", "lifestyle"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Ma", url: "/vezerlopult", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Új rendelés", url: "/rendeles", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
