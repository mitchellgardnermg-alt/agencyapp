import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ShiftPilot",
    short_name: "ShiftPilot",
    description: "Shifts, offers and timesheets for hospitality agencies.",
    start_url: "/app",
    display: "standalone",
    background_color: "#f5f7fb",
    theme_color: "#2865e8",
    lang: "en-GB",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
