import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// PWA: installs to the iPhone home screen, app shell cached for instant load.
export default defineConfig({
  define: { __PC_BUILD__: JSON.stringify(process.env.VERCEL_GIT_COMMIT_SHA?.slice(0,8) || "local-" + Date.now()) },
  plugins: [
    react(),
    VitePWA({
      workbox: { importScripts: ["/notifications-sw.js"] },
      registerType: "autoUpdate",
      includeAssets: ["icon.svg", "apple-touch-icon.png", "icon-192.png", "icon-512.png"],
      manifest: {
        name: "ProCount",
        short_name: "ProCount",
        lang: "he",
        dir: "rtl",
        start_url: "/",
        display: "standalone",
        background_color: "#0a0a0c",
        theme_color: "#0a0a0c",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          { src: "icon.svg", sizes: "any", type: "image/svg+xml" },
        ],
      },
    }),
  ],
});
