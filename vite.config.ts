import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { localFsPlugin } from "./server/localFsPlugin";

export default defineConfig({
  base: "./",
  define: {
    "process.env.IS_PREACT": JSON.stringify("false"),
  },
  plugins: [
    react(),
    localFsPlugin(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg"],
      workbox: {
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globPatterns: ["**/*.{html,svg,png,woff2}", "assets/index-*.{js,css}", "assets/*-vendor-*.{js,css}", "assets/*Module-*.js"],
        navigateFallbackDenylist: [/lighting\//, /api\//],
        runtimeCaching: [
          {
            urlPattern: ({ request }) =>
              request.destination === "script" ||
              request.destination === "style" ||
              request.destination === "document" ||
              request.destination === "font",
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "cinestage-runtime-assets",
            },
          },
        ],
      },
      manifest: {
        name: "CineStage",
        short_name: "CineStage",
        description: "All-in-one photo & video workbench",
        theme_color: "#14151a",
        background_color: "#14151a",
        display: "standalone",
        icons: [{ src: "icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
      },
    }),
  ],
  build: {
    target: "es2022",
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (id.includes("/react-dom/") || id.includes("/react/")) return "react-vendor";
          if (id.includes("/dexie") || id.includes("/zustand/")) return "data-vendor";
          if (id.includes("/leaflet/") || id.includes("/suncalc/")) return "geo-vendor";
          if (id.includes("/lucide-react/")) return "icons-vendor";
        },
      },
    },
  },
  server: { port: 5173 },
});
