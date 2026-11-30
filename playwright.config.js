import { defineConfig } from '@playwright/test';
const port = Number(process.env.TEST_PORT) || 3100;
const baseURL = `http://localhost:${port}`;
export default defineConfig({ testDir: './tests/browser', timeout: 60000, workers: 1, use: { baseURL, browserName: 'chromium', channel: 'msedge', headless: true }, webServer: { command: 'node server.js', env: { PORT: String(port), HOST: '127.0.0.1', PUBLIC_ORIGIN: '', TLS_KEY_FILE: '', TLS_CERT_FILE: '', NODE_ENV: 'development' }, url: `${baseURL}/health`, reuseExistingServer: false }, reporter: 'list' });
