import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: "0.0.0.0",
    port: 3010,
    strictPort: true,
    proxy: {
      "/api": "http://127.0.0.1:3011",
    },
  },
  preview: {
    host: "0.0.0.0",
    port: 3010,
    strictPort: true,
  },
});
