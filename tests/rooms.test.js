import test from 'node:test';
import assert from 'node:assert/strict';
import { Rooms } from '../server/rooms.js';
import { validOffer, safeName } from '../public/js/file-transfer.js';
test('codes are unique, two participants only, token validation', () => {
  const rooms = new Rooms(); const a = rooms.create('a'), b = rooms.create('b');
  assert.match(a.code, /^\d{6}$/); assert.notEqual(a.code, b.code); assert.equal(a.token.length, 64);
  assert.throws(() => rooms.join(a.code, '0'.repeat(64), 'c'));
  assert.throws(() => rooms.join(a.code, undefined, 'a'));
  rooms.join(a.code, a.token, 'c'); assert.throws(() => rooms.join(a.code, a.token, 'd'));
});
test('expired rooms cannot pair and can be cleaned', () => {
  const rooms = new Rooms(-1), r = rooms.create('a');
  assert.throws(() => rooms.join(r.code, undefined, 'b')); assert.equal(rooms.expired().length, 1);
  rooms.remove(r.code); assert.equal(rooms.rooms.size, 0);
});
test('protocol metadata and filenames reject unsafe structures', () => {
  const m = { id: '12345678-1234-1234-1234-123456789abc', files: [{ name: 'test', size: 0, type: '' }] };
  assert.ok(validOffer(m)); m.files[0].size = -1; assert.equal(validOffer(m), false);
  assert.equal(safeName('../../hello\u0000.txt'), '__.._hello_.txt');
});
