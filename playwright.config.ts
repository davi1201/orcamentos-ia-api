import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './test/playwright',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    baseURL: 'http://localhost:3333',
    trace: 'on-first-retry',
    extraHTTPHeaders: {
      'Accept': 'application/json',
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  // Tenta subir o servidor automaticamente se não estiver rodando
  webServer: {
    command: 'NODE_ENV=test npm run start:dev',
    url: 'http://localhost:3333/docs',
    reuseExistingServer: !process.env.CI,
    timeout: 120 * 1000,
  },
});
