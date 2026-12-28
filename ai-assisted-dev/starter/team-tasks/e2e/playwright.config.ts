import { defineConfig } from '@playwright/test';
import { defineBddConfig } from 'playwright-bdd';

const bddTestDir = defineBddConfig({
  features: 'features/**/*.feature',
  steps: 'steps/**/*.ts',
});

export default defineConfig({
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'specs', testDir: 'tests' },
    { name: 'bdd', testDir: bddTestDir },
  ],
  webServer: [
    {
      command: 'npm run start -w api',
      cwd: '..',
      url: 'http://127.0.0.1:3000/api/health',
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'npm run dev -w web',
      cwd: '..',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: !process.env.CI,
    },
  ],
});
