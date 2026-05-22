import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "bandi",
    short_name: "bandi",
    description: "Upload audio and create sheet music",
    start_url: "/attendance/launch",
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
