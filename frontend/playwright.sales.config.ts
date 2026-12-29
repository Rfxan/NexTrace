import { defineConfig, devices } from '@playwright/test'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
const own = path.resolve(root, '../.venv/Scripts/python.exe')
const python = existsSync(own) ? own : path.resolve(root, '../.venv/bin/python')
const serve = (port: number, extra = '') => ({ command: `"${python}" tests/workspace_server.py ${port} ${extra}`, cwd: root, url: `http://127.0.0.1:${port}/api/health`, timeout: 120_000, reuseExistingServer: false })

/** The sales workspace, run on a throwaway copy of the sample data. */
export default defineConfig({
  testDir: './tests/sales', workers: 1, timeout: 40_000, expect: { timeout: 10_000 }, reporter: 'list',
  use: { ...devices['Desktop Chrome'], baseURL: 'http://127.0.0.1:8123', screenshot: 'only-on-failure' },
  webServer: [serve(8123), serve(8124, 'sign-in'), serve(8125, 'practice')],
})
