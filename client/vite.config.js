import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:5000",
        changeOrigin: true,
        // Disable keep-alive pooling so stale connections from a server
        // restart (node --watch) don't cause ECONNRESET on the first request.
        agent: false,
      },
    },
  },
});
