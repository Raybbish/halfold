import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Hash routing means the page path never changes, so relative asset paths work at any URL.
// cssMinify is off on purpose: the minifier drops prefixed rules, and the stylesheet ships as it is written, so it can
// be compared with the designer's head.html. public/ holds files served as they are (hero.webp, the landing drawing).
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: { target: "es2022", sourcemap: false, cssMinify: false }
});
