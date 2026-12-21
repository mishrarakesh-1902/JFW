import { defineConfig } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const id = randomUUID().replaceAll('-', '')
const database = process.env.JFW_BROWSER_DB ?? 'jfw_browser_' + id
process.env.JFW_BROWSER_DB = database
process.env.JFW_BROWSER_SECRET ??= 'browser-test-secret-isolated-' + id
if (!/^jfw_browser_[a-f0-9]{32}$/.test(database)) {
  throw new Error('Browser tests require an isolated test database.')
}
const apiPort = process.env.JFW_TEST_API_PORT ?? '4100'
const webPort = process.env.JFW_TEST_WEB_PORT ?? '4173'
const baseURL = 'http://localhost:' + webPort
export default defineConfig({
  testDir: './browser-tests',
  workers: 1,
  use: {
    baseURL,
    channel: process.env.PLAYWRIGHT_CHANNEL ?? 'msedge',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  },
  webServer: [
    {
      command: 'npx --no-install tsx server/index.ts',
      cwd: './backend',
      url: 'http://127.0.0.1:' + apiPort + '/api/v1/health',
      env: {
        NODE_ENV: 'test',
        PORT: apiPort,
        APP_ORIGIN: baseURL,
        AUTH_SECRET: process.env.JFW_BROWSER_SECRET,
        MONGODB_URI: 'mongodb://127.0.0.1:27017/' + database,
        LOCAL_UPLOAD_DIR: join(tmpdir(), database),
      },
    },
    {
      command: 'npm run dev -- --port ' + webPort + ' --strictPort',
      cwd: './frontend',
      url: baseURL,
      env: { JFW_PROXY_TARGET: 'http://127.0.0.1:' + apiPort },
    },
  ],
})
