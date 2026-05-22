import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    /** 예전 id="/" 설치본과 구분 — 홈 화면 앱 재추가 권장 */
    id: "bandi-pwa-attendance",
    name: "bandi",
    short_name: "bandi",
    description: "Upload audio and create sheet music",
    start_url: "/attendance/launch?source=homescreen",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#0f0f10",
    theme_color: "#0a84ff",
    icons: [
      {
        src: "/icons/favicon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/favicon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
