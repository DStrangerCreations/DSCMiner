import { defineConfig } from "vite";

export default defineConfig({
  build: {
    // the service worker reads this list to store every file for offline play
    manifest: "asset-manifest.json",
  },
});
