import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('SDP failure releases both rooms, retries connect, transfers work both ways and reconnect works', async ({ browser }) => {
  const desktop = await browser.newContext(), mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const a = await desktop.newPage(), b = await mobile.newPage();
  await a.addInitScript(() => {
    const real = RTCPeerConnection.prototype.createOffer;
    let failOnce = true;
    RTCPeerConnection.prototype.createOffer = function (...args) {
      if (failOnce) { failOnce = false; return Promise.reject(new Error('Injected SDP negotiation failure')); }
      return real.apply(this, args);
    };
  });
  try {
    await a.goto('/'); await b.goto('/');
    await expect(a.locator('#room-code')).toHaveText(/^\d{6}$/); await expect(b.locator('#room-code')).toHaveText(/^\d{6}$/);
    await b.locator('#join-code').fill(await a.locator('#room-code').textContent()); await b.locator('#join').click();
    await expect(a.locator('#toasts')).toContainText('Injected SDP negotiation failure');
    await expect(a.locator('#device-name')).toHaveText('No device connected');
    await expect(b.locator('#device-name')).toHaveText('No device connected');
    const pairAgain = async () => {
      await a.locator('#new-code').click(); await expect(a.locator('#room-code')).toHaveText(/^\d{6}$/);
      await b.locator('#join-code').fill(await a.locator('#room-code').textContent()); await b.locator('#join').click();
      await expect(a.locator('#device-name')).toHaveText('Paired browser'); await expect(b.locator('#device-name')).toHaveText('Paired browser');
    };
    await pairAgain();
    let count = 0;
    for (const [sender, receiver] of [[b, a], [a, b]]) {
      const bytes = Buffer.alloc(100000, ++count);
      const name = `direction-${count}.bin`;
      await sender.locator('#files').setInputFiles({ name, mimeType: 'application/octet-stream', buffer: bytes });
      await sender.locator('#send').click(); await expect(receiver.locator('#incoming')).toBeVisible();
      await receiver.locator('#accept').click();
      const row = receiver.locator('#history-list li').filter({ hasText: name });
      await expect(row.getByText('Download')).toBeVisible();
      const downloading = receiver.waitForEvent('download'); await row.getByText('Download').click();
      expect(await readFile(await (await downloading).path())).toEqual(bytes);
      await expect(sender.locator('#send')).toBeEnabled();
    }
    await b.locator('#disconnect').click(); await expect(a.locator('#device-name')).toHaveText('No device connected');
    await pairAgain();
  } finally { await desktop.close(); await mobile.close(); }
});
