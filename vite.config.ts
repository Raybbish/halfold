import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Hash routing means the page path never changes, so relative asset paths work at any URL.
// cssMinify is off on purpose: the minifier drops prefixed rules such as -webkit-backface-visibility
// (the flashcard flip on older iPhones). The stylesheet ships exactly as it was in sidenote.html.
// chunkSizeWarningLimit: the app is one script on purpose (every page and both Chinese tables, which t() reads at once),
// with React beside it in a file of its own. As one script with React, it passed Vite's 500 kB warning with the billing pages of 2026-11-26 (about 540 kB, 175 kB gzipped); the limit is
// raised to 640 kB so the build stays free of warnings (CI fails on one) and a much larger script still shows.
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: { target: "es2022", sourcemap: false, cssMinify: false, chunkSizeWarningLimit: 640,
    /* React in a file of its own: it changes far less often than the app, so browsers keep it across releases. */
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ }] } } } }
});
