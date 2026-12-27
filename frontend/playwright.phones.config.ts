import { defineConfig, devices } from '@playwright/test'
import sales from './playwright.sales.config'

/** The daily work on phones: the iPhone engine (WebKit) and Android Chrome, with touch and real screen sizes. */
const [server] = [sales.webServer!].flat()
const phone = (name: keyof typeof devices) => ({ name: String(name), testMatch: 'phones.spec.ts', use: { ...devices[name], baseURL: 'http://127.0.0.1:8127' } })
export default defineConfig({
  testDir: './tests/phones', workers: 1, timeout: 60_000, expect: { timeout: 10_000 }, reporter: 'list',
  projects: [phone('iPhone SE (3rd gen)'), phone('iPhone 14'), phone('Pixel 7'),
    { name: 'Pixel 7 over Wi-Fi', testMatch: 'wifi.spec.ts', use: { ...devices['Pixel 7'], launchOptions: { args: ['--host-resolver-rules=MAP phone.test 127.0.0.1'] } } }],
  webServer: ['8127', '8128 sign-in'].map((port) => ({ ...server, command: server.command.replace('8123', port), url: `http://127.0.0.1:${port.slice(0, 4)}/api/health` })),
})
