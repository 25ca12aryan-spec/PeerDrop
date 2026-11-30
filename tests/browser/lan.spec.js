import { test, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { get } from 'node:https';
import { createApp } from '../../server.js';
import { networkAddresses } from '../../server/network.js';

test('HTTPS LAN link and real transfer from laptop to mobile-sized browser', async ({ browser }) => {
  test.skip(!existsSync('.certs/lan/server-cert.pem'), 'Run npm run setup:lan to generate local test certificates.');
  const address = networkAddresses()[0]?.address; test.skip(!address, 'No LAN interface.');
  const { http, io } = createApp({ HOST: '0.0.0.0', TLS_KEY_FILE: '.certs/lan/server-key.pem', TLS_CERT_FILE: '.certs/lan/server-cert.pem', ICE_SERVERS: '[]' });
  http.listen(0, '0.0.0.0'); await once(http, 'listening');
  const port = http.address().port, network = `https://${address}:${port}`;
  let desktop, mobile;
  try {
    // Verify actual TLS chain and IP SAN, without disabling Node certificate checks.
    const status = await new Promise((resolve, reject) => get(`${network}/health`, { ca: readFileSync('.certs/lan/root-ca.crt') }, res => { res.resume(); resolve(res.statusCode); }).on('error', reject));
    expect(status).toBe(200);
    // Browser trust stores are not modified by automation. This exception is
    // isolated to this test context, and is not a supported user setup method.
    desktop = await browser.newContext({ ignoreHTTPSErrors: true, permissions: ['clipboard-read', 'clipboard-write'] });
    mobile = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const a = await desktop.newPage(), b = await mobile.newPage();
    await a.goto(`https://localhost:${port}`); await expect(a.locator('#copy-link')).toBeEnabled();
    await expect(a.locator('#room-code')).toHaveText(/^\d{6}$/);
    await expect(a.locator('#join')).toBeEnabled();
    await a.locator('#copy-link').click(); const link = await a.evaluate(() => navigator.clipboard.readText());
    expect(link.startsWith(`${network}/#code=`)).toBe(true);
    expect(await a.evaluate(async url => {
      const expected = document.createElement('canvas');
      await QRCode.toCanvas(expected, url, { width: 108, margin: 1, color: { dark: '#141824', light: '#ffffff' } });
      return expected.toDataURL() === document.getElementById('qr').toDataURL();
    }, link)).toBe(true);
    await b.goto(link); await expect(b.locator('#device-name')).toHaveText('Paired browser');
    expect(await b.evaluate(() => window.isSecureContext)).toBe(true);
    const bytes = Buffer.alloc(1024 * 1024 + 47, 23);
    await a.locator('#files').setInputFiles({ name: 'lan-test.bin', mimeType: 'application/octet-stream', buffer: bytes });
    await a.locator('#send').click(); await expect(b.locator('#incoming')).toBeVisible(); await b.locator('#accept').click();
    await expect(b.locator('#history-list li')).toHaveCount(1);
    const downloading = b.waitForEvent('download'); await b.getByText('Download', { exact: true }).click();
    expect(await readFile(await (await downloading).path())).toEqual(bytes);
    await expect(a.locator('#transfer-status')).toHaveText('Transfer complete. Integrity verified.');
  } finally { await desktop?.close(); await mobile?.close(); await new Promise(resolve => io.close(resolve)); }
});

test('plain HTTP network page explains HTTPS requirement without pairing', async ({ browser }) => {
  const { http, io } = createApp({ HOST: '0.0.0.0' });
  http.listen(0, '0.0.0.0'); await once(http, 'listening');
  const address = networkAddresses()[0]?.address;
  const context = await browser.newContext();
  try {
    test.skip(!address, 'No LAN interface.'); const page = await context.newPage();
    await page.goto(`http://${address}:${http.address().port}`);
    await expect(page.locator('#connection')).toHaveText('HTTPS required');
    await expect(page.locator('#notice')).toContainText('This device reached PeerDrop');
    await expect(page.locator('#join')).toBeDisabled();
  } finally { await context.close(); await new Promise(resolve => io.close(resolve)); }
});
