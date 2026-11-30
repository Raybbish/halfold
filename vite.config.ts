import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Hash routing means the page path never changes, so relative asset paths work at any URL.
// cssMinify is off on purpose: the minifier drops prefixed rules, and the stylesheet ships as it is written, so it can
// be compared with the designer's head.html.
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: { target: "es2022", sourcemap: false, cssMinify: false,
    /* React in a file of its own: it changes far less often than the app, so browsers keep it across releases, and neither
       file is over the 500 kB Vite warns about. */
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ }] } } } }
});
