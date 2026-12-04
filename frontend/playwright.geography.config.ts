import { defineConfig, devices } from '@playwright/test'
export default defineConfig({ testDir: './tests/geographic-enhancement', workers: 1, fullyParallel: false, timeout: 65000,
  expect: { timeout: 12000 }, reporter: [['list'], ['json', { outputFile: 'test-results/geographic-enhancement/results.json' }]],
  outputDir: './test-results/geographic-enhancement', use: { baseURL: 'http://localhost:5173', ...devices['Desktop Chrome'], screenshot: 'off', trace: 'retain-on-failure' } })
