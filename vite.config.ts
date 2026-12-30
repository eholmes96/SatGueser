import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { seoPlugin } from './scripts/seo.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), seoPlugin()],
  // Set only by the browser tests (playwright.config.ts), one folder per dev
  // server. Undefined keeps Vite's default.
  cacheDir: process.env.E2E_VITE_CACHE_DIR,
})
