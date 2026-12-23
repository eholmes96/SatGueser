import { defineConfig } from '@playwright/test'

// Browser tests: full games in every mode against the Vite dev server. The
// map's network traffic is stubbed in the tests (see e2e/harness.ts), so no
// Mapbox token or network is needed. Supabase is switched off on the default
// server so every run is a guest run with nothing sent anywhere. A second
// server on the next port has it on, pointing at a made-up project, for the
// account tests, which stub its requests and set their own baseURL.
// E2E_PORT moves both servers, so two runs can share a machine.
const PORT = Number(process.env.E2E_PORT ?? 5179)

// A dev server with its own Vite cache: the two run side by side with
// different env, and sharing node_modules/.vite would have them rewriting each
// other's pre-bundled dependencies.
const devServer = (port: number, supabaseUrl: string, supabaseKey: string) => ({
  command: `npx vite --port ${port} --strictPort`,
  url: `http://localhost:${port}`,
  reuseExistingServer: false,
  env: {
    VITE_MAPBOX_TOKEN: 'pk.e2e-test',
    VITE_SUPABASE_URL: supabaseUrl,
    VITE_SUPABASE_PUBLISHABLE_KEY: supabaseKey,
    E2E_VITE_CACHE_DIR: `node_modules/.vite-e2e-${port}`,
  },
})

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1280, height: 800 },
    // Cloud sessions ship Chromium outside Playwright's cache; point at it
    // with PW_CHROMIUM_PATH. Locally, `npx playwright install chromium`.
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  webServer: [
    devServer(PORT, '', ''),
    devServer(PORT + 1, 'https://fakeproj.supabase.co', 'sb_publishable_e2e_fake'),
  ],
})
