import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('real WebRTC: consent, binary integrity, multiple files, rejection and disconnect', async ({ browser }) => {
  const c1 = await browser.newContext(), c2 = await browser.newContext();
  const a = await c1.newPage(), b = await c2.newPage(), errors = [];
  for (const p of [a, b]) p.on('pageerror', e => errors.push(e.message));
  await a.goto('/'); await b.goto('/');
  await a.screenshot({ path: 'test-results/desktop.png', fullPage: true, animations: 'disabled' });
  await expect(a.locator('#room-code')).toHaveText(/^\d{6}$/);
  await expect(b.locator('#room-code')).toHaveText(/^\d{6}$/);
  await b.locator('#join-code').fill(await a.locator('#room-code').textContent()); await b.locator('#join').click();
  await expect(a.locator('#device-name')).toHaveText('Paired browser'); await expect(b.locator('#device-name')).toHaveText('Paired browser');
  const bytes = Buffer.alloc(3 * 1024 * 1024 + 79); for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
  await a.locator('#files').setInputFiles([{ name: 'binary.zip', mimeType: 'application/zip', buffer: bytes }, { name: 'empty.txt', mimeType: 'text/plain', buffer: Buffer.alloc(0) }]);
  await a.locator('#send').click(); await expect(b.locator('#incoming')).toBeVisible();
  await expect(b.locator('#history-list li')).toHaveCount(0);
  await b.locator('#accept').click(); await expect(b.locator('#history-list li')).toHaveCount(2, { timeout: 30000 });
  const download = b.waitForEvent('download'); await b.locator('#history-list li').filter({ hasText: 'binary.zip' }).getByText('Download').click();
  const downloaded = await download; expect(await readFile(await downloaded.path())).toEqual(bytes);
  await expect(a.locator('#transfer-status')).toHaveText('Transfer complete. Integrity verified.');
  await a.locator('#send').click(); await expect(b.locator('#incoming')).toBeVisible(); await b.locator('#reject').click();
  await expect(a.locator('#transfer-status')).toHaveText('Receiver declined the transfer.');
  await a.locator('#send').click(); await expect(b.locator('#incoming')).toBeVisible(); await a.locator('#cancel').click();
  await expect(b.locator('#incoming')).not.toBeVisible();
  // Cancel after approval and actual data starts flowing.
  await a.locator('#files').setInputFiles({ name: 'cancel.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(32 * 1024 * 1024, 7) });
  await a.locator('#send').click(); await expect(b.locator('#incoming')).toBeVisible(); await b.locator('#accept').click();
  await expect(b.locator('#transfer-title')).toHaveText('cancel.bin'); await b.locator('#cancel').click();
  await expect(a.locator('#transfer-status')).toHaveText('Other device cancelled the transfer.');
  await expect(b.locator('#history-list li')).toHaveCount(2);
  await a.locator('#disconnect').click(); await expect(b.locator('#device-name')).toHaveText('No device connected');
  expect(errors).toEqual([]); await c1.close(); await c2.close();
});
test('copyable private link pairs browsers and clears token from URL', async ({ browser }) => {
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  const a = await context.newPage(); await a.goto('/');
  await expect(a.locator('#copy-link')).toBeEnabled();
  await a.locator('#copy-code').click(); expect(await a.evaluate(() => navigator.clipboard.readText())).toMatch(/^\d{6}$/);
  await a.locator('#copy-link').click(); const link = await a.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/#code=\d{6}&token=[a-f0-9]{64}$/);
  const b = await context.newPage(); await b.goto(link);
  await expect(a.locator('#device-name')).toHaveText('Paired browser'); await expect(b.locator('#device-name')).toHaveText('Paired browser');
  await expect(b).toHaveURL(`${new URL(link).origin}/`);
  await b.locator('#files').setInputFiles({ name: 'reverse.txt', mimeType: 'text/plain', buffer: Buffer.from('Reverse-direction transfer') });
  await b.locator('#send').click(); await expect(a.locator('#incoming')).toBeVisible(); await a.locator('#accept').click();
  await expect(a.locator('#history-list li')).toHaveCount(1); await expect(b.locator('#transfer-status')).toHaveText('Transfer complete. Integrity verified.');
  await context.close();
});
test('responsive layout, theme, and literal filenames', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/');
  await expect(page.locator('#room-code')).toHaveText(/^\d{6}$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('#theme').click(); await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.locator('#files').setInputFiles({ name: '<img src=x onerror=alert(1)>.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
  await expect(page.locator('#selection strong')).toHaveText('<img src=x onerror=alert(1)>.txt');
  await expect(page.locator('#selection img')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/mobile.png', fullPage: true, animations: 'disabled' });
});
