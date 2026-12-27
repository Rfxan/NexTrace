import { defineConfig } from '@playwright/test'
import sales from './playwright.sales.config'

/** The Advanced tools, on throwaway copies of the demo data each group of tests was written for. */
const first = 'http://127.0.0.1:8125', demo = 'http://127.0.0.1:8126'
process.env.API_ORIGIN = first
process.env.DEMO_ORIGIN = demo
const [server] = [sales.webServer!].flat()
const serve = (origin: string, data: string) => ({ ...server, command: server.command.replace('8123', `${origin.slice(-4)} ${data}`), url: `${origin}/api/health` })
export default defineConfig({
  ...sales, timeout: 40_000,
  use: { ...sales.use, locale: 'en-US' },
  projects: [
    { name: 'accounts', testDir: './tests/browser', use: { baseURL: first } },
    ...['geographic-enhancement', 'leads', 'next-needs', 'pathfinder', 'territory'].map((name) => ({ name, testDir: `./tests/${name}`, use: { baseURL: name.startsWith('geo') ? first : demo } })),
  ],
  webServer: [serve(first, 'nextrace.sqlite'), serve(demo, 'nextrace_pin_demo.sqlite')],
})
