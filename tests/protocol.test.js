import test from 'node:test';
import assert from 'node:assert/strict';
import { createSHA256 } from 'hash-wasm';
import { FileTransfer, MEMORY_LIMIT } from '../public/js/file-transfer.js';
globalThis.hashwasm = { createSHA256 };
const id = '12345678-1234-1234-1234-123456789abc';
function receiver() {
  const sent = [], completed = [], channel = { readyState: 'open', send: raw => sent.push(JSON.parse(raw)) };
  const transfer = new FileTransfer(channel, { offer() {}, status() {}, idle() {}, progress() {}, complete: file => completed.push(file) });
  return { transfer, sent, completed };
}
const offer = size => JSON.stringify({ type: 'offer', id, files: [{ name: 'test.bin', size, type: '' }] });
const control = (type, extra = {}) => JSON.stringify({ type, id, ...extra });
test('receiver rejects data before consent and oversized memory batches', async () => {
  const { transfer } = receiver(); await transfer.message(offer(1));
  await assert.rejects(transfer.message(new Uint8Array([1]).buffer), /Unexpected/);
  transfer.cancel(); await transfer.message(offer(MEMORY_LIMIT + 1));
  await assert.rejects(transfer.accept(), /memory limit/);
});
test('corrupt data is never offered for download', async () => {
  const { transfer, completed } = receiver(); await transfer.message(offer(1)); await transfer.accept();
  await transfer.message(control('start', { index: 0 })); await transfer.message(new Uint8Array([42]).buffer);
  await assert.rejects(transfer.message(control('end', { index: 0, hash: '0'.repeat(64) })), /Integrity check failed/);
  transfer.fail('corrupt'); assert.equal(completed.length, 0); assert.equal(transfer.state, null);
});
test('cancellation aborts the open disk writer', async () => {
  const { transfer } = receiver(); let aborted = false;
  await transfer.message(offer(1));
  await transfer.accept({ getFileHandle: async () => ({ createWritable: async () => ({ write: async () => {}, abort: async () => { aborted = true; } }) }) });
  await transfer.message(control('start', { index: 0 })); transfer.cancel();
  assert.equal(aborted, true); assert.equal(transfer.state, null);
});
