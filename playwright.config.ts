// Browser tests: they run the real app in Chromium, on a phone-sized screen.
// Run with `npm run e2e`. Screenshot baselines live next to each test in *-snapshots/.
import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  // Separate from vitest's src/**/*.test.ts, so neither runner picks up the other's files.
  testMatch: '**/*.spec.ts',
  reporter: 'list',
  use: {
    ...devices['iPhone 13'],
    // iPhone 13 defaults to WebKit; these tests use Chromium, the one browser installed here.
    browserName: 'chromium',
    baseURL: 'http://localhost:5174',
    colorScheme: 'dark',
  },
  webServer: {
    command: 'npm run dev -- --port 5174 --strictPort',
    url: 'http://localhost:5174',
    reuseExistingServer: true,
  },
})
